import * as Location from 'expo-location';
import { isUsableRideFix } from './rideLocationFix';
import { isAppActive, subscribeAppActivity } from './appActivity';
import { BOARDING_LOCATION_MAX_AGE_MS } from '@/constants/rideProgress';
import { warnThrottled } from '@/utils/throttledWarning';
import { mutateLocationNative, readLocationNative } from './locationNativeDeadline';

type Listener = (location: Location.LocationObject) => void;
type Channel = {
  listeners: Map<Listener, ((lost: boolean) => void) | undefined>;
  signalLost: boolean;
  options: Location.LocationOptions;
  lastNativeAt: number;
  lastSignalAt: number;
  silentRetries: number;
  streamFailures: number;
  generation: number;
  starting: boolean;
  retryAt: number;
  checkAccess?: boolean;
  fallback: Location.LocationSubscription | null;
  nativeSilenceMs: number;
};

// Native tasks remain the GPS source, including while the app is visible. Screens only
// open a shared foreground watcher if that source is silent or unavailable.
const channels = new Map<string, Channel>();
const SILENT_WATCH_RETRIES_MS = [20_000, 40_000];
const NATIVE_SILENCE_MS = BOARDING_LOCATION_MAX_AGE_MS - 2000;
let watchdog: ReturnType<typeof setInterval> | null = null;
let watchdogInterval = 0;
let unsubscribeActivity: (() => void) | null = null;
// One nearby source only, scoped to its account and cleared on native stop/logout.
let nearbySample: { key: string; location: Location.LocationObject } | null = null;

function checkChannels() { channels.forEach((channel, key) => reconcile(key, channel)); }
function syncActivity() {
  checkChannels();
  const interval = Math.min(...Array.from(channels.values(), channel => channel.nativeSilenceMs >= 60_000 ? 15_000 : 2000));
  if (watchdog && (!isAppActive() || interval !== watchdogInterval)) { clearInterval(watchdog); watchdog = null; }
  if (isAppActive() && channels.size && !watchdog) {
    watchdogInterval = interval; watchdog = setInterval(checkChannels, interval);
  }
}

function setSignalLost(channel: Channel, lost: boolean) {
  if (channel.signalLost === lost) return;
  channel.signalLost = lost;
  channel.listeners.forEach(notify => {
    try { notify?.(lost); }
    catch (error) { warnThrottled('[RideLocation] État GPS indisponible', error); }
  });
}

function deliver(channel: Channel, location: Location.LocationObject) {
  if (!isAppActive()) return;
  setSignalLost(channel, false);
  channel.listeners.forEach((_, listener) => {
    try { listener(location); }
    catch (error) { warnThrottled('[RideLocation] Réception GPS interrompue :', error); }
  });
}

function stopFallback(channel: Channel) {
  channel.generation += 1;
  channel.starting = false;
  const previous = channel.fallback;
  channel.fallback = null;
  previous?.remove();
}

function reconcile(key: string, channel: Channel) {
  const now = Date.now();
  if (channel.lastNativeAt > now) channel.lastNativeAt = -Infinity;
  if (channel.lastSignalAt > now) channel.lastSignalAt = now;
  if (!isAppActive() || now - channel.lastNativeAt < channel.nativeSilenceMs) {
    channel.silentRetries = 0;
    if (channel.checkAccess) channel.retryAt = 0;
    if (channel.fallback || channel.starting) stopFallback(channel);
    return;
  }
  if (channel.starting || now < channel.retryAt) return;
  if (channel.fallback) {
    // A successful registration does not guarantee a first fix. Limit restarts
    // to live rides, then keep listening even if the signal is still absent.
    const delay = SILENT_WATCH_RETRIES_MS[channel.silentRetries];
    if (delay == null || now - channel.lastSignalAt < delay ||
        !(key.startsWith('driver:') || key.startsWith('passenger:'))) return;
    setSignalLost(channel, true);
    channel.silentRetries++;
    stopFallback(channel);
  }
  channel.lastSignalAt = now;
  channel.starting = true;
  const generation = ++channel.generation;
  let lateSubscription: Location.LocationSubscription | undefined;
  void mutateLocationNative(`watch:${key}`, async () => {
    if (generation !== channel.generation || !isAppActive()) return;
    if (channel.checkAccess) {
      // No dialog on automatic recovery. Returning from Settings triggers a fresh check.
      const permission = await readLocationNative(Location.getForegroundPermissionsAsync());
      if (!permission.granted || !await readLocationNative(Location.hasServicesEnabledAsync())) {
        throw new Error('LOCATION_ACCESS_DISABLED');
      }
      if (generation !== channel.generation || !isAppActive()) return;
    }
    // This recovery path runs automatically: never reopen Android settings after
    // a refusal. Keep the requested accuracy/cadence and normal retry behavior.
    const subscription = await Location.watchPositionAsync({ ...channel.options, mayShowUserSettingsDialog: false }, (location) => {
      if (channels.get(key) !== channel || channel.generation !== generation ||
          !isAppActive() || !isUsableRideFix(location, channel.nativeSilenceMs)) return;
      channel.lastSignalAt = Date.now();
      channel.silentRetries = 0;
      channel.streamFailures = 0;
      deliver(channel, location);
    }, () => {
      // CoreLocation can terminate the stream AFTER watch registration. A silent
      // but live watch is different: only a terminal event gets this retry path.
      if (channels.get(key) !== channel || channel.generation !== generation) return;
      channel.checkAccess = true;
      channel.silentRetries = 0;
      channel.retryAt = Date.now() + Math.min(30_000, 2000 * 2 ** channel.streamFailures);
      channel.streamFailures = Math.min(4, channel.streamFailures + 1);
      // Also invalidates an unfinished registration. Its late handle is removed below.
      stopFallback(channel);
      setSignalLost(channel, true);
    });
    lateSubscription = subscription;
    return subscription;
  }, async () => { lateSubscription?.remove(); }).then((subscription) => {
    if (!subscription) return;
    if (channels.get(key) !== channel || generation !== channel.generation || !isAppActive()) {
      subscription.remove();
      return;
    }
    channel.starting = false;
    channel.checkAccess = false;
    channel.fallback = subscription;
  }).catch((error) => {
    if (channels.get(key) !== channel || generation !== channel.generation) return;
    channel.generation += 1; // Late native callbacks from a timed-out watcher are ignored.
    channel.starting = false;
    const code = (error as { code?: string } | null)?.code;
    if (code === 'ERR_LOCATION_UNAUTHORIZED' || code === 'ERR_DENIED_FOREGROUND_LOCATION_PERMISSION' ||
        code === 'ERR_LOCATION_SETTINGS_UNSATISFIED') channel.checkAccess = true;
    channel.retryAt = Date.now() + (channel.checkAccess ? 60_000 : 15_000);
    setSignalLost(channel, true);
    warnThrottled('[RideLocation] Suivi GPS de secours indisponible :', error);
  });
}

/** Publish before awaiting network I/O so a slow connection cannot freeze the map. */
export function publishNativeRideLocation(key: string, location: Location.LocationObject) {
  const channel = channels.get(key);
  const now = Date.now();
  const maxAge = Math.min(channel?.nativeSilenceMs ?? 30_000, 30_000);
  if (!isUsableRideFix(location, maxAge, now) || now - location.timestamp >= maxAge) return;
  if (key.startsWith('nearby:')) nearbySample = { key, location };
  if (!channel) return;
  channel.silentRetries = 0;
  channel.streamFailures = 0;
  channel.checkAccess = false;
  channel.retryAt = 0;
  channel.lastNativeAt = channel.lastNativeAt > now ? location.timestamp : Math.max(channel.lastNativeAt, location.timestamp);
  if (channel.fallback || channel.starting) stopFallback(channel);
  deliver(channel, location);
}

export function subscribeRideLocation(
  key: string,
  options: Location.LocationOptions,
  listener: Listener,
  nativeSilenceMs = NATIVE_SILENCE_MS,
  onSignalLost?: (lost: boolean) => void,
): Location.LocationSubscription {
  let channel = channels.get(key);
  if (!channel) {
    channel = { listeners: new Map(), signalLost: false, options, nativeSilenceMs, lastNativeAt: -Infinity,
      lastSignalAt: Date.now(), silentRetries: 0, streamFailures: 0, generation: 0, starting: false, retryAt: 0, fallback: null };
    if (nearbySample?.key === key && isUsableRideFix(nearbySample.location, nativeSilenceMs)) {
      channel.lastNativeAt = Math.min(Date.now(), nearbySample.location.timestamp);
    }
    channels.set(key, channel);
  }
  const current = channel;
  current.listeners.set(listener, onSignalLost);
  onSignalLost?.(current.signalLost);
  if (nearbySample?.key === key && isUsableRideFix(nearbySample.location, nativeSilenceMs) && isAppActive()) {
    listener(nearbySample.location);
  }
  if (!unsubscribeActivity) unsubscribeActivity = subscribeAppActivity(syncActivity);
  syncActivity();
  let removed = false;
  return { remove() {
    if (removed) return;
    removed = true;
    current.listeners.delete(listener);
    if (current.listeners.size === 0) {
      stopFallback(current);
      channels.delete(key);
    }
    if (channels.size === 0) {
      if (watchdog) clearInterval(watchdog);
      watchdog = null;
      unsubscribeActivity?.();
      unsubscribeActivity = null;
    } else syncActivity();
  } };
}

/** An explicit native stop releases its foreground consumers immediately. */
export function invalidateNativeRideLocation(key: string) {
  if (nearbySample?.key === key) nearbySample = null;
  const channel = channels.get(key);
  if (!channel) return;
  channel.lastNativeAt = -Infinity;
  reconcile(key, channel);
}
