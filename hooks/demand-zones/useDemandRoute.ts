import { useCallback, useEffect, useRef, useState } from 'react';
import type { DemandZone } from '@/features/demand-zones/demandZonesModel';
import { requestCurrentLocation } from '@/services/currentLocationRequest';
import { isUsableNearbyDriverPosition } from '@/services/nearbyDriverLocationPolicy';
import { getRouteInfo } from '@/utils/routeApi';
import type { MapCoordinate } from '@/utils/tripCoordinates';

export type DemandRoute = { zoneId: string; coordinates: MapCoordinate[]; distanceMeters: number; durationSeconds: number };

/**
 * One road route, only on an explicit tap: no watcher and no automatic recalculation.
 * A failed calculation shows a message, never a straight line that looks like a road.
 */
export function useDemandRoute(active: boolean, position: MapCoordinate | null) {
  const [route, setRoute] = useState<DemandRoute | null>(null);
  const [loadingZoneId, setLoadingZoneId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef<AbortController | null>(null);
  const cancel = useCallback(() => { pending.current?.abort(); pending.current = null; setLoadingZoneId(null); }, []);
  const clear = useCallback(() => { cancel(); setRoute(null); setError(null); }, [cancel]);
  useEffect(() => { if (!active) cancel(); }, [active, cancel]);
  useEffect(() => () => pending.current?.abort(), []);

  const start = useCallback(async (zone: DemandZone) => {
    if (!active) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const current = () => pending.current === controller && !controller.signal.aborted;
    setRoute(null);
    setError(null);
    setLoadingZoneId(zone.id);
    try {
      // Never prompts: without a granted permission the read returns nothing and the known position is used.
      const fix = await requestCurrentLocation(true, controller.signal,
        { maxAge: 30_000, requiredAccuracy: 250, fallback: false }).catch(() => null);
      if (!current()) return;
      const origin = fix && isUsableNearbyDriverPosition(fix)
        ? { latitude: fix.coords.latitude, longitude: fix.coords.longitude } : position;
      if (!origin) { setError('Position introuvable. Activez la localisation puis réessayez.'); return; }
      const info = await getRouteInfo(origin, { latitude: zone.latitude, longitude: zone.longitude }, { requireDetailedRoute: true });
      if (!current()) return;
      if (info.coordinates.length < 2) { setError('Itinéraire indisponible pour le moment. Réessayez.'); return; }
      setRoute({ zoneId: zone.id, coordinates: info.coordinates, distanceMeters: info.distance, durationSeconds: info.duration });
    } catch {
      if (current()) setError('Itinéraire indisponible pour le moment. Réessayez.');
    } finally {
      if (current()) { pending.current = null; setLoadingZoneId(null); }
    }
  }, [active, position]);

  return { route, loadingZoneId, error, start, clear };
}
