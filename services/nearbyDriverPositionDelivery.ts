import type { LocationObject } from 'expo-location';
import { getTokens } from './tokenStorage';
import { getTokenSessionVersion } from './tokenSession';
import { decodeJWT } from '@/utils/jwt';
import { isMovingNearbyDriver, NEARBY_DRIVER_INTERVAL_MS, STATIONARY_DRIVER_INTERVAL_MS, shouldSendNearbyDriverPosition } from './nearbyDriverLocationPolicy';
import { recordNearbyDriverHealth } from './nearbyDriverLocationHealth';
import { getRtkErrorStatus } from './background/driverTrackingErrors';
import { getActiveDriverBackgroundTripSession } from './driverBackgroundLocationSession';
import { getActiveTrackingSession } from './background/passengerTaskLifecycle';
import { readLocationNative } from './locationNativeDeadline';

let scope = '';
let previous: LocationObject | null = null;
let sentAt = -Infinity;
let retryAt = -Infinity;
let failures = 0;
let busy = false;

/** Activation already uploaded a fix. Share its timestamp with both location producers. */
export function acknowledgeDiscoveryPosition(userId: string, position: LocationObject) {
  const version = getTokenSessionVersion();
  const key = `${version}:${userId}`;
  if (scope === key && previous && previous.timestamp > position.timestamp) return;
  const speed = position.coords.speed;
  const stationary = scope === key && !!previous && previous.timestamp < position.timestamp &&
    position.timestamp - previous.timestamp <= 2 * STATIONARY_DRIVER_INTERVAL_MS &&
    typeof speed === 'number' && speed >= 0 && speed < 1.5 &&
    (position.coords.accuracy ?? Infinity) <= 50 && !isMovingNearbyDriver(previous, position);
  scope = key; previous = position; sentAt = Date.now(); failures = 0; retryAt = -Infinity;
  recordNearbyDriverHealth(userId, { lastSentAt: sentAt, lastSentFixAt: position.timestamp, stationary }, version);
}

/** Foreground watchdog: a registration alone does not prove successful delivery. */
export function needsNearbyDriverPosition(userId: string, now = Date.now()) {
  if (busy) return false;
  if (scope !== `${getTokenSessionVersion()}:${userId}`) return true;
  const interval = (previous?.coords.speed ?? 0) >= 1.5 ? NEARBY_DRIVER_INTERVAL_MS : STATIONARY_DRIVER_INTERVAL_MS;
  return now >= retryAt && (!previous || Math.max(now - sentAt, now - previous.timestamp) >= interval);
}

/** Shared by foreground and native callbacks. No disk queue or location history. */
export async function sendNearbyDriverPosition(userId: string, position: LocationObject,
  isCurrent: () => boolean = () => true): Promise<'sent' | 'skipped' | 'stop'> {
  if (busy || !isCurrent()) return 'skipped';
  const version = getTokenSessionVersion();
  const key = `${version}:${userId}`;
  if (scope !== key) {
    scope = key; previous = null; sentAt = retryAt = -Infinity; failures = 0;
  }
  if (Date.now() < retryAt || !shouldSendNearbyDriverPosition(previous, position, sentAt)) return 'skipped';
  busy = true;
  const current = () => isCurrent() && version === getTokenSessionVersion();
  try {
    const { accessToken } = await readLocationNative(getTokens({ throwOnError: true }));
    if (!current()) return 'skipped';
    const claims = accessToken ? decodeJWT(accessToken) : null;
    if ((claims?.sub ?? claims?.userId) !== userId) return 'stop';
    // Existing authenticated transport refreshes tokens, enforces timeouts and ownership.
    const [{ store }, { driverDispatchApi }] = await Promise.all([import('@/store'), import('@/store/api/driverDispatchApi')]);
    // A ride may have started while credentials or transport were loading.
    // Last-known discovery fixes must never be submitted as live ride tracking.
    const [driverRide, passengerRide] = await Promise.all([
      readLocationNative(getActiveDriverBackgroundTripSession()), readLocationNative(getActiveTrackingSession()),
    ]);
    if (driverRide || passengerRide) return 'skipped';
    // Shared guard for foreground and native sends, including disable while a fix was pending.
    const { isNearbyDriverLocationEnabled } = await import('./nearbyDriverLocation');
    if (!await isNearbyDriverLocationEnabled(userId)) return 'stop';
    if (!current() || !shouldSendNearbyDriverPosition(previous, position, sentAt)) return 'skipped';
    const request = store.dispatch(driverDispatchApi.endpoints.recordDriverPosition.initiate({
      latitude: position.coords.latitude, longitude: position.coords.longitude,
      accuracy: position.coords.accuracy!, recordedAt: new Date(position.timestamp).toISOString(),
    }));
    try {
      const data = await request.unwrap();
      if (!current()) return 'skipped';
      if (!data.enabled || !data.automatic || data.driverOnline === false) return 'stop';
      acknowledgeDiscoveryPosition(userId, position);
      return 'sent';
    } finally { request.reset(); }
  } catch (error) {
    if (!current()) return 'skipped';
    const status = getRtkErrorStatus(error);
    if (status === 401 || status === 403 || status === 404) return 'stop';
    // Network outage/429: no queue; retry only on a later callback, with bounded backoff.
    retryAt = Date.now() + Math.min(300_000, 30_000 * 2 ** Math.min(failures++, 4));
    return 'skipped';
  } finally { busy = false; }
}
