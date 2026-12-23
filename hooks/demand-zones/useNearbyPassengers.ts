import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { demandPassengers } from '@/features/demand-zones/demandPassengers';
import { displayReadOptions } from '@/hooks/useDisplayReads';
import { reportNearbyRequestRefusal } from '@/services/nearbyRequestRefusal';
import { acknowledgeRideAlerts } from '@/services/rideAlertSession';
import { useGetHomeTripRequestsQuery } from '@/store/api/tripRequestApi';
import { useAppSelector } from '@/store/hooks';
import type { MapCoordinate } from '@/utils/tripCoordinates';
import { getApiErrorMessage } from '@/utils/errorHelpers';

const POLL_MS = 60_000;

/** The nearby orders already loaded by Home (same cache), with the same deliberate refusal as the order screen. */
export function useNearbyPassengers(active: boolean, position: MapCoordinate | null) {
  const online = useAppSelector(state => state.zwangaApi.config.online);
  const userId = useAppSelector(state => state.auth.logoutRequestId ? undefined : state.auth.user?.id);
  const enabled = active && online && Boolean(userId);
  const query = useGetHomeTripRequestsQuery(undefined, displayReadOptions(enabled, POLL_MS));
  const { currentData, refetch, isUninitialized } = query;
  const passengers = useMemo(() => enabled ? demandPassengers(currentData ?? [], userId, position) : [],
    [enabled, currentData, userId, position]);

  const refresh = useCallback(() => { if (enabled && !isUninitialized) void refetch(); }, [enabled, isUninitialized, refetch]);
  // The server list follows the driver's position: read it again once a new position has been used.
  const positionKey = position ? `${position.latitude},${position.longitude}` : '';
  const previousPosition = useRef(positionKey);
  useEffect(() => {
    if (previousPosition.current === positionKey) return;
    previousPosition.current = positionKey;
    refresh();
  }, [positionKey, refresh]);

  const [refusingId, setRefusingId] = useState<string | null>(null);
  const [refusalError, setRefusalError] = useState<string | null>(null);
  const pending = useRef(false);
  const refuse = useCallback(async (requestId: string) => {
    if (!userId || pending.current) return;
    pending.current = true;
    setRefusingId(requestId);
    setRefusalError(null);
    try {
      // A confirmed refusal removes the order from the shared caches; a failed one stays visible.
      await reportNearbyRequestRefusal(userId, requestId);
      acknowledgeRideAlerts(alert => alert.recipientId === userId &&
        ((alert.kind === 'nearby' && alert.id === requestId) || (alert.kind === 'dispatch' && alert.data.tripRequestId === requestId)));
      void import('@/services/driverNotifications').then(service => service.dismissDriverDecision(userId, 'nearby', requestId)).catch(() => {});
    } catch (error) {
      setRefusalError(getApiErrorMessage(error, 'Refus non enregistré. Vérifiez votre connexion puis réessayez.'));
    } finally {
      pending.current = false;
      setRefusingId(null);
    }
  }, [userId]);
  const clearRefusalError = useCallback(() => setRefusalError(null), []);

  return { passengers, userId, failed: enabled && query.isError, refresh, refuse, refusingId, refusalError, clearRefusalError };
}
