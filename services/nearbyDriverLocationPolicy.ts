import type { LocationObject } from 'expo-location';

// Discovery only. In-ride GPS keeps its own, more frequent tracking profile.
export const NEARBY_DRIVER_INTERVAL_MS = 15_000;
export const STATIONARY_DRIVER_INTERVAL_MS = 45_000;

/** Ignore small stationary GPS drift, without computing routes or retaining a trail. */
export function isMovingNearbyDriver(previous: LocationObject, next: LocationObject) {
  if ((next.coords.speed ?? 0) >= 1.5) return true;
  const lat = (next.coords.latitude - previous.coords.latitude) * 111_195;
  const lng = (next.coords.longitude - previous.coords.longitude) * 111_195 * Math.cos(previous.coords.latitude * Math.PI / 180);
  return Math.hypot(lat, lng) >= Math.max(20, next.coords.accuracy ?? 0);
}

/** Discovery accepts last-known positions without an age limit, preserving their timestamp. */
export function isUsableNearbyDriverPosition(value: LocationObject, now = Date.now()) {
  const { latitude, longitude, accuracy } = value.coords;
  return Number.isFinite(latitude) && Math.abs(latitude) <= 90 &&
    Number.isFinite(longitude) && Math.abs(longitude) <= 180 &&
    typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy >= 0 && accuracy <= 250 &&
    Number.isFinite(value.timestamp) && Number.isFinite(new Date(value.timestamp).getTime()) && value.timestamp <= now + 5_000 &&
    value.mocked !== true;
}

export function shouldSendNearbyDriverPosition(previous: LocationObject | null, next: LocationObject,
  sentAt: number, now = Date.now()) {
  if (!isUsableNearbyDriverPosition(next, now) || now - next.timestamp > 30_000 ||
      next.coords.accuracy == null || next.coords.accuracy > 100) return false;
  if (!previous) return true;
  if (next.timestamp <= previous.timestamp) return false;
  // A slow HTTP response must not push the next native sample into a second
  // interval. A newer fix updates discovery even without movement.
  const elapsed = Math.max(now - sentAt, next.timestamp - previous.timestamp);
  return elapsed >= STATIONARY_DRIVER_INTERVAL_MS ||
    (elapsed >= NEARBY_DRIVER_INTERVAL_MS && isMovingNearbyDriver(previous, next));
}
