import { useEffect, useMemo, useRef, useState } from 'react';
import type { LocationObject } from 'expo-location';
import { indexStopRoad, type RoadCursor } from '@/features/driver-navigation/driverStopGeometry';
import { loadRideSnapshot, removeRideSnapshot, saveRideSnapshot } from '@/features/ride-recovery/offlineRideSnapshots';
import { buildDriverStopRoute } from '@/features/driver-navigation/driverStopPlan';
import type { Waypoint } from '@/features/driver-navigation/navigationModel';
import type { NavigationCoordinate } from '@/utils/navigation/routeProgress';
import { getRouteInfo } from '@/utils/routeApi';
import type { useDriverNavigationData } from './useDriverNavigationData';

type Road = { key: string; coordinates: NavigationCoordinate[]; restored?: boolean; cursor?: RoadCursor };
type SavedRoad = { key: string; path: [number, number][]; cursor?: RoadCursor };

/** Reuse the booking route cache. Never issue a directions query per GPS fix or passenger. */
export function useDriverStopRoute(data: ReturnType<typeof useDriverNavigationData>, points: Waypoint[], enabled: boolean,
  fix?: LocationObject | null) {
  const { tripId, driverId, isScreenActive, isOnline, tripDepartureCoordinate: start, tripArrivalCoordinate: end } = data;
  const [road, setRoad] = useState<Road | null>(null);
  const finished = data.trip?.id === tripId && ['completed', 'cancelled'].includes(data.trip.status);
  const key = enabled && !finished && driverId && tripId && start && end
    ? `${driverId}:${tripId}:${start.latitude}:${start.longitude}:${end.latitude}:${end.longitude}` : null;
  const current = road?.key === key ? road : null;
  const scope = `driver-road:${tripId}`;
  const live = Boolean(current && !current.restored);
  const cursor = useRef<{ road: Road; progress: RoadCursor } | null>(null);
  const saved = useRef<{ road: Road; at: number } | null>(null);
  useEffect(() => {
    if (!driverId || !tripId) return;
    if (finished) {
      void removeRideSnapshot(driverId, scope).catch(() => undefined);
      return;
    }
    if (!key || !isScreenActive || current) return;
    let disposed = false;
    void loadRideSnapshot<SavedRoad>(driverId, scope).then(snapshot => {
      if (disposed || snapshot?.key !== key || !Array.isArray(snapshot.path) || snapshot.path.length < 2) return;
      const coordinates = snapshot.path.map(([latitude, longitude]) => ({ latitude, longitude }));
      setRoad(existing => existing?.key === key ? existing : { key, coordinates, restored: true, cursor: snapshot.cursor });
    }).catch(() => undefined);
    return () => { disposed = true; };
  }, [current, finished, driverId, isScreenActive, key, scope, tripId]);
  useEffect(() => {
    if (!key || !start || !end || !isScreenActive || !isOnline || live) return;
    let disposed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let delay = 30_000;
    const load = async () => {
      try {
        const info = await getRouteInfo(start, end, { requireDetailedRoute: true });
        if (disposed) return;
        if (info.geometry === 'detailed' && info.coordinates.length >= 2) {
          // A route refreshed after reconnect may have taken a different road between the same endpoints.
          setRoad(existing => existing?.key === key && existing.coordinates.length === info.coordinates.length &&
            existing.coordinates.every((p, i) => p.latitude === info.coordinates[i].latitude &&
              p.longitude === info.coordinates[i].longitude)
            ? { ...existing, restored: false } : { key, coordinates: info.coordinates });
          return;
        }
      } catch {
        // The driver can still use the manual passenger list during an outage.
      }
      if (!disposed) {
        retry = setTimeout(load, delay);
        delay = Math.min(delay * 2, 300_000);
      }
    };
    void load();
    return () => {
      disposed = true;
      if (retry) clearTimeout(retry);
    };
  }, [key, start, end, isScreenActive, isOnline, live]);
  const geometry = useMemo(() => current && indexStopRoad(current.coordinates), [current]);
  const route = useMemo(() => current && geometry && end ? buildDriverStopRoute(current.coordinates, points, end, geometry) : null,
    [current, geometry, points, end]);
  const tracked = useMemo(() => {
    const last = current && cursor.current?.road.key === current.key && cursor.current.road.coordinates === current.coordinates
      ? cursor.current.progress : current?.cursor;
    const prior = last && Number.isFinite(last.timestamp) && last.timestamp <= Date.now() &&
      last.distanceFromStartMeters >= 0 && geometry && last.distanceFromStartMeters <= geometry.length ? last : undefined;
    return route?.at(fix, prior) ?? null;
  }, [route, current, fix, geometry]);
  useEffect(() => {
    if (!key || !driverId || !current || !tracked) return;
    if (tracked.cursor) cursor.current = { road: current, progress: tracked.cursor };
    const now = Date.now();
    if (saved.current?.road === current && now - saved.current.at < 30_000) return;
    saved.current = { road: current, at: now };
    // One bounded checkpoint, no trail of live GPS fixes or passenger identities.
    const path = current.coordinates.map(p => [p.latitude, p.longitude]);
    void saveRideSnapshot(driverId, scope, { key, path, cursor: tracked.cursor }).catch(() => undefined);
  }, [current, driverId, key, scope, tracked]);
  return tracked;
}
