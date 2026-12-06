import { useCallback, useEffect, useRef, useState } from 'react';
import { displayReadOptions } from '@/hooks/useDisplayReads';
import { getTokenSessionVersion } from '@/services/tokenSession';
import { useGetDriverDemandZonesQuery } from '@/store/api/driverDispatchApi';
import { useAppSelector } from '@/store/hooks';
import {
  canRefreshDemandZones, DEMAND_ZONES_POLL_MS, DEMAND_ZONES_POSITION_WAIT_MS, isDriverPositionRequired, sameZonePosition,
} from '@/features/demand-zones/demandZonesModel';
import { readDemandZonesPosition, type DemandZonesPosition } from '@/features/demand-zones/demandZonesPosition';

/**
 * One read when the screen opens or regains focus, one per minute while it stays visible, and explicit refreshes.
 * The position is refreshed once per opening/refresh through the existing guarded delivery: no GPS watcher, no loop.
 */
export function useDemandZones(active: boolean) {
  const online = useAppSelector(state => state.zwangaApi.config.online);
  const userId = useAppSelector(state => state.auth.logoutRequestId ? undefined : state.auth.user?.id);
  const version = getTokenSessionVersion();
  const enabled = active && online && Boolean(userId);
  const [position, setPosition] = useState<DemandZonesPosition | null>(null);
  // The first read of each visit waits briefly for the device position instead of reading twice.
  const [waiting, setWaiting] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const lastRefresh = useRef(-Infinity);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const locate = useCallback(async () => {
    if (!userId) return null;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const current = () => mounted.current && pending.current === controller && !controller.signal.aborted &&
      version === getTokenSessionVersion();
    try {
      const next = await readDemandZonesPosition(userId, controller.signal, current);
      if (!current()) return null;
      // A failed later attempt keeps the coordinates already used: distances must not jump back to an older position.
      setPosition(previous => next.coordinates || !previous ? next : { coordinates: previous.coordinates, delivery: next.delivery });
      return next;
    } catch {
      return null;
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }, [userId, version]);

  useEffect(() => {
    if (!enabled) { setWaiting(true); return; }
    let released = false;
    const release = () => { if (!released) { released = true; setWaiting(false); } };
    const timer = setTimeout(release, DEMAND_ZONES_POSITION_WAIT_MS);
    void locate().finally(() => { if (mounted.current) release(); });
    return () => { released = true; clearTimeout(timer); pending.current?.abort(); pending.current = null; };
  }, [enabled, locate]);

  const coordinates = position?.coordinates ?? null;
  const reading = enabled && !waiting;
  const query = useGetDriverDemandZonesQuery(coordinates ?? undefined, displayReadOptions(reading, DEMAND_ZONES_POLL_MS));
  const { refetch } = query;

  const refresh = useCallback(async () => {
    if (!reading || refreshing || !canRefreshDemandZones(lastRefresh.current, Date.now())) return;
    lastRefresh.current = Date.now();
    setRefreshing(true);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // A slow GPS never blocks the list: after the wait, the zones are read with the position already known.
      const next = await Promise.race([locate(), new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 2 * DEMAND_ZONES_POSITION_WAIT_MS); })]);
      // New coordinates change the query argument and trigger their own read.
      if (mounted.current && (!next?.coordinates || sameZonePosition(next.coordinates, coordinates))) await refetch();
    } catch { /* The error state of the query is displayed. */ }
    finally { if (timer) clearTimeout(timer); if (mounted.current) setRefreshing(false); }
  }, [coordinates, locate, reading, refetch, refreshing]);

  // Keep the previous list visible while new coordinates are being read.
  const data = reading ? query.currentData ?? (query.isFetching ? query.data : undefined) ?? null : null;
  // A payload that cannot be read safely is an error, not an empty list.
  const failed = reading && !query.isFetching && (query.isError || query.currentData === null);
  return {
    online, data, refresh, refreshing: refreshing || (reading && query.isFetching && Boolean(data)),
    loading: active && online && !data && !failed, failed,
    positionRequired: failed && isDriverPositionRequired(query.error),
    error: failed ? query.error : null,
    coordinates, delivery: position?.delivery ?? null,
    // Without device coordinates the server measures from the position it already uses for dispatch.
    positionTransmitted: !coordinates || position?.delivery === 'sent',
  };
}
