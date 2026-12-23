import type { LocationObject } from 'expo-location';
import { isFreshLocationTimestamp } from '@/utils/navigation/coordinateModel';

export function isUsableRideFix(
  fix: LocationObject | null | undefined, maxAgeMs: number, now = Date.now(),
): fix is LocationObject {
  if (!fix?.coords || !isFreshLocationTimestamp(fix.timestamp, now, maxAgeMs)) return false;
  const { latitude, longitude } = fix.coords;
  return Number.isFinite(latitude) && Math.abs(latitude) <= 90 &&
    Number.isFinite(longitude) && Math.abs(longitude) <= 180;
}
