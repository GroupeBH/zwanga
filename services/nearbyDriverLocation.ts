import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { AppState, Platform } from 'react-native';
import { getActiveDriverBackgroundTripSession } from './driverBackgroundLocationSession';
import { getActiveTrackingSession } from './background/passengerTaskLifecycle';
import { getTokens } from './tokenStorage';
import { getTokenSessionVersion } from './tokenSession';
import { decodeJWT } from '@/utils/jwt';
import { isUsableNearbyDriverPosition, NEARBY_DRIVER_INTERVAL_MS } from './nearbyDriverLocationPolicy';
import { sendNearbyDriverPosition } from './nearbyDriverPositionDelivery';
import { invalidateNativeRideLocation, publishNativeRideLocation } from './rideLocationStream';
import { getNearbyDriverLocationHealth, needsNearbyDriverNativeRecovery, recordNearbyDriverHealth } from './nearbyDriverLocationHealth';
import { readLocationNative, mutateLocationNative } from './locationNativeDeadline';

export const NEARBY_DRIVER_LOCATION_TASK = 'zwanga-nearby-driver-location-v1';
const discoveryDistance = Platform.OS === 'ios' ? 50 : 0;
// Keep the former key for native callbacks from an already registered installation.
const OWNER_KEY = 'zwanga.nearbyDriverLocationConsent.v1';
const disabledKey = (userId: string) => `zwanga.nearbyDriverLocationDisabled.v1:${userId}`;
let work: Promise<unknown> = Promise.resolve();
let revision = 0;
let stoppedSessionVersion: number | null = null;
let owner: string | null | undefined;
let preference: { userId: string; disabled: boolean } | undefined;
let permissionCheck: { revision: number; version: number; until: number; promise: Promise<boolean> } | undefined;
const listeners = new Set<() => void>();
// iOS delivers foreground fixes without applying deferredUpdatesInterval.
// Limit discovery processing only; ride tracking has its own unthrottled pipeline.
let lastProcessed: { revision: number; version: number; at: number } | undefined;
const serial = <T>(operation: () => Promise<T>): Promise<T> => {
  const next = work.then(operation); work = next.catch(() => undefined); return next;
};
const changed = () => { for (const listener of listeners) listener(); };

export function subscribeNearbyDriverLocation(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

async function readOwner() {
  if (owner === undefined) owner = await readLocationNative(AsyncStorage.getItem(OWNER_KEY));
  return owner;
}
async function readEnabled(userId: string) {
  if (preference?.userId !== userId) {
    const generation = revision;
    const disabled = await readLocationNative(AsyncStorage.getItem(disabledKey(userId))) === '1';
    if (generation !== revision) return readEnabled(userId);
    // A queued opt-out may update memory while this disk read is in flight,
    // without another revision bump. Never replace that newer choice.
    if (preference?.userId !== userId) preference = { userId, disabled };
  }
  return !preference.disabled;
}
export function isNearbyDriverLocationEnabled(userId: string) {
  return readEnabled(userId);
}
export async function hasActiveRideLocationSession() {
  return Boolean(await readLocationNative(getActiveDriverBackgroundTripSession()) || await readLocationNative(getActiveTrackingSession()));
}
async function stopNative() {
  lastProcessed = undefined;
  permissionCheck = undefined;
  if (owner) recordNearbyDriverHealth(owner, { nativeStartedAt: null });
  if (owner) invalidateNativeRideLocation(`nearby:${owner}`);
  if (Platform.OS !== 'web' && await readLocationNative(TaskManager.isAvailableAsync())) {
    await mutateLocationNative(NEARBY_DRIVER_LOCATION_TASK, async () => {
      if (await readLocationNative(Location.hasStartedLocationUpdatesAsync(NEARBY_DRIVER_LOCATION_TASK))) {
        await Location.stopLocationUpdatesAsync(NEARBY_DRIVER_LOCATION_TASK);
      }
    });
  }
}

/** Called after a trip session is persisted, before starting its precise GPS. */
export function pauseNearbyDriverLocation() {
  revision++;
  return serial(stopNative);
}

/** Logout stops collection, but keeps each account's explicit opt-out. */
export function clearNearbyDriverLocation({ endSession = true }: { endSession?: boolean } = {}) {
  if (owner) invalidateNativeRideLocation(`nearby:${owner}`);
  revision++; owner = null;
  if (endSession) stoppedSessionVersion = getTokenSessionVersion();
  return serial(async () => {
    owner = null;
    try { await mutateLocationNative('nearby-storage', () => AsyncStorage.removeItem(OWNER_KEY)); }
    finally { await stopNative(); changed(); }
  });
}

export function setNearbyDriverLocationEnabled(userId: string, enabled: boolean, version = getTokenSessionVersion(),
  allowed: () => boolean = () => true) {
  if (version !== getTokenSessionVersion() || !allowed()) return Promise.resolve();
  const generation = ++revision;
  return serial(async () => {
    if (generation !== revision || version !== getTokenSessionVersion() || !allowed()) return;
    const { accessToken } = await readLocationNative(getTokens({ throwOnError: true }));
    const claims = accessToken ? decodeJWT(accessToken) : null;
    if (generation !== revision || version !== getTokenSessionVersion() || !allowed() ||
      (claims?.sub ?? claims?.userId) !== userId) return;
    if (!enabled) {
      if (owner) invalidateNativeRideLocation(`nearby:${owner}`);
      preference = { userId, disabled: true }; owner = null;
      try { await mutateLocationNative('nearby-storage', () => AsyncStorage.setItem(disabledKey(userId), '1')); }
      finally {
        try { await mutateLocationNative('nearby-storage', () => AsyncStorage.removeItem(OWNER_KEY)); }
        finally { await stopNative(); changed(); }
      }
    } else {
      const wasEnabled = await readEnabled(userId);
      if (generation !== revision || version !== getTokenSessionVersion() || !allowed()) return;
      await mutateLocationNative('nearby-storage', () => AsyncStorage.removeItem(disabledKey(userId)),
        () => wasEnabled ? Promise.resolve() : AsyncStorage.setItem(disabledKey(userId), '1'));
      // A native storage call cannot be aborted. Restore an earlier opt-out if
      // the UI cancelled while the write was in flight, before queued work runs.
      if (!allowed() && !wasEnabled) await mutateLocationNative('nearby-storage', () => AsyncStorage.setItem(disabledKey(userId), '1'));
      if (!allowed()) return;
      if (generation !== revision || version !== getTokenSessionVersion()) return;
      preference = { userId, disabled: false }; changed();
    }
  });
}

// iOS does not defer foreground callbacks. Share the native permission read rather
// than crossing the bridge for every sample; explicit resume/start still rechecks.
function callbackPermission(version: number, generation: number) {
  if (permissionCheck?.revision === generation && permissionCheck.version === version && Date.now() < permissionCheck.until) {
    return permissionCheck.promise;
  }
  const entry = { revision: generation, version, until: Date.now() + 30_000,
    promise: readLocationNative(Location.getBackgroundPermissionsAsync()).then(result => result.granted) };
  permissionCheck = entry;
  void entry.promise.catch(() => { if (permissionCheck === entry) permissionCheck = undefined; });
  return entry.promise;
}

/** Automatic for authorized drivers unless explicitly disabled; never requests OS permission. */
export function ensureNearbyDriverLocation(userId: string, allowed: () => boolean = () => true) {
  const generation = revision, version = getTokenSessionVersion();
  return serial(async () => {
    const current = () => allowed() && generation === revision && version === getTokenSessionVersion() && version !== stoppedSessionVersion;
    if (!current() || Platform.OS === 'web' || AppState.currentState !== 'active') return false;
    if (!(await readEnabled(userId)) || await hasActiveRideLocationSession()) {
      await stopNative(); return false;
    }
    const { accessToken } = await readLocationNative(getTokens({ throwOnError: true }));
    const claims = accessToken ? decodeJWT(accessToken) : null;
    if (!current()) return false;
    if ((claims?.sub ?? claims?.userId) !== userId) { await stopNative(); return false; }
    const permission = await readLocationNative(Location.getBackgroundPermissionsAsync());
    if (!permission.granted || !(await readLocationNative(Location.hasServicesEnabledAsync()))) {
      await stopNative(); return false;
    }
    if (!current() || AppState.currentState !== 'active' || !(await readLocationNative(TaskManager.isAvailableAsync()))) return false;
    if (await readOwner() !== userId) {
      await stopNative();
      if (!current()) return false;
      await mutateLocationNative('nearby-storage', () => AsyncStorage.setItem(OWNER_KEY, userId), () => AsyncStorage.removeItem(OWNER_KEY));
      if (!current()) { await mutateLocationNative('nearby-storage', () => AsyncStorage.removeItem(OWNER_KEY)); return false; }
      owner = userId;
    }
    let running = await readLocationNative(Location.hasStartedLocationUpdatesAsync(NEARBY_DRIVER_LOCATION_TASK));
    if (running) {
      // Native registrations survive JS/OTA updates. Apply the new cadence once,
      // without registering another GPS task or restarting from the background.
      const options = await readLocationNative(TaskManager.getTaskOptionsAsync<Location.LocationTaskOptions | null>(NEARBY_DRIVER_LOCATION_TASK));
      if (options?.timeInterval !== NEARBY_DRIVER_INTERVAL_MS ||
          options?.deferredUpdatesInterval !== NEARBY_DRIVER_INTERVAL_MS ||
          (Platform.OS === 'ios' && options?.distanceInterval !== discoveryDistance) ||
          (Platform.OS === 'android' && options?.foregroundService?.killServiceOnDestroy !== false) ||
          needsNearbyDriverNativeRecovery(userId, Date.now(), Platform.OS === 'ios' && discoveryDistance > 0)) {
        if (!current() || AppState.currentState !== 'active') return false;
        await stopNative(); running = false;
      }
    }
    if (!running) {
      if (!current() || AppState.currentState !== 'active') return false;
      await mutateLocationNative(NEARBY_DRIVER_LOCATION_TASK, () => Location.startLocationUpdatesAsync(NEARBY_DRIVER_LOCATION_TASK, {
        accuracy: Location.Accuracy.Balanced,
        timeInterval: NEARBY_DRIVER_INTERVAL_MS,
        deferredUpdatesInterval: NEARBY_DRIVER_INTERVAL_MS,
        // The foreground coordinator also covers stationary drivers.
        // Do not use an iOS background auto-pause: availability must recover on movement.
        distanceInterval: discoveryDistance,
        pausesUpdatesAutomatically: false,
        activityType: Location.ActivityType.Other,
        showsBackgroundLocationIndicator: true,
        foregroundService: Platform.OS === 'android' ? {
          notificationTitle: 'Commandes proches de vous',
          notificationBody: 'Position actualisée pour recevoir les commandes. Réglages dans Profil → Alertes conducteur.',
          notificationColor: '#FF6B35', killServiceOnDestroy: false,
        } : undefined,
      }), () => Location.stopLocationUpdatesAsync(NEARBY_DRIVER_LOCATION_TASK));
    }
    if (!current()) { await stopNative(); return false; }
    if (!running || getNearbyDriverLocationHealth(userId).nativeStartedAt === null) {
      recordNearbyDriverHealth(userId, { nativeStartedAt: Date.now() }, version);
    }
    return true;
  });
}

export async function handleNearbyDriverLocations(locations: Location.LocationObject[]) {
  let latest: Location.LocationObject | undefined;
  for (const location of locations) {
    if (location?.coords && isUsableNearbyDriverPosition(location) &&
      (!latest || location.timestamp > latest.timestamp)) latest = location;
  }
  if (!latest || Date.now() - latest.timestamp > 30_000 || latest.coords.accuracy == null || latest.coords.accuracy > 100) return;
  const version = getTokenSessionVersion(), generation = revision;
  const now = Date.now();
  if (Platform.OS === 'ios' && lastProcessed?.revision === generation && lastProcessed.version === version &&
      now >= lastProcessed.at && now - lastProcessed.at < 15_000) return;
  const processing = { revision: generation, version, at: now };
  lastProcessed = processing;
  try {
    const userId = await serial(readOwner);
    const current = () => version === getTokenSessionVersion() && generation === revision && owner === userId;
    if (!current()) return;
    if (!userId || !(await serial(() => readEnabled(userId))) || await hasActiveRideLocationSession()) {
      if (current()) await pauseNearbyDriverLocation();
      return;
    }
    if (!(await callbackPermission(version, generation))) {
      if (current()) await pauseNearbyDriverLocation();
      return;
    }
    if (!current()) return;
    recordNearbyDriverHealth(userId, {
      lastFixAt: Math.max(latest.timestamp, getNearbyDriverLocationHealth(userId).lastFixAt ?? 0),
    }, version);
    // Feed the map before any network wait; its independent freshness check still
    // rejects old fixes. Discovery can send them without presenting them as live GPS.
    publishNativeRideLocation(`nearby:${userId}`, latest);
    if (await sendNearbyDriverPosition(userId, latest, current) === 'stop' && current()) {
      await pauseNearbyDriverLocation();
    }
  } catch (error) {
    // A failed read must not consume the next retry window.
    if (lastProcessed === processing) lastProcessed = undefined;
    throw error;
  }
}

// Registered at module scope for a native callback without mounted React screens.
try {
  if (Platform.OS !== 'web' && !TaskManager.isTaskDefined(NEARBY_DRIVER_LOCATION_TASK)) {
    TaskManager.defineTask<{ locations?: Location.LocationObject[] }>(NEARBY_DRIVER_LOCATION_TASK,
      async ({ data, error }) => {
        if (error) return;
        try { await handleNearbyDriverLocations(data?.locations ?? []); }
        catch { /* No raw coordinates/tokens in logs; retry on the next native fix. */ }
      });
  }
} catch { /* Unsupported native runtime: foreground discovery remains available. */ }
