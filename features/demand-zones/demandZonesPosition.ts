import { refreshDriverPosition } from '@/features/home/refreshDriverPosition';
import { requestCurrentLocation } from '@/services/currentLocationRequest';
import { isUsableNearbyDriverPosition } from '@/services/nearbyDriverLocationPolicy';
import { demandZonesQueryPosition, type PositionDelivery, type ZoneCoordinate } from './demandZonesModel';

export type DemandZonesPosition = { coordinates: ZoneCoordinate | null; delivery: PositionDelivery };

/**
 * Explicit, one-shot: reuses the Home position refresh (opt-in, permission and ride guards, shared send lock,
 * three-minute delivery interval). It never prompts for a permission, starts no watcher of its own and never loops.
 * The device position is only read when that refresh found location usable.
 */
export async function readDemandZonesPosition(userId: string, signal: AbortSignal,
  isCurrent: () => boolean): Promise<DemandZonesPosition> {
  const delivery = await refreshDriverPosition(userId, signal, isCurrent);
  if ((delivery !== 'sent' && delivery !== 'retry') || signal.aborted || !isCurrent()) return { coordinates: null, delivery };
  try {
    const fix = await requestCurrentLocation(true, signal, { maxAge: 60_000, requiredAccuracy: 250, fallback: false });
    if (!fix || signal.aborted || !isCurrent() || !isUsableNearbyDriverPosition(fix)) return { coordinates: null, delivery };
    return { coordinates: demandZonesQueryPosition(fix.coords), delivery };
  } catch {
    return { coordinates: null, delivery };
  }
}
