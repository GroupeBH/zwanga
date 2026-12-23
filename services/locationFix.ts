type LocationFix = { timestamp: number; coords: { latitude: number; longitude: number; accuracy?: number | null } };

/** Never mistake a stale cache entry, invalid coordinate or clock jump for a current fix. */
export function isUsableLocationFix<T extends LocationFix>(location: T | null | undefined, maxAge: number, requiredAccuracy: number): location is T {
  if (!location?.coords) return false;
  const { latitude, longitude, accuracy } = location.coords;
  const age = Date.now() - location.timestamp;
  return Number.isFinite(latitude) && Math.abs(latitude) <= 90 &&
    Number.isFinite(longitude) && Math.abs(longitude) <= 180 && (latitude !== 0 || longitude !== 0) &&
    Number.isFinite(age) && age >= -5000 && age <= maxAge &&
    typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy >= 0 && accuracy <= requiredAccuracy;
}
