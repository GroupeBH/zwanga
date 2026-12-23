import { isTripRequestWithinAcceptanceWindow } from '@/features/home/homeModel';
import { getRequestDepartureDistance, isRequestUnassigned } from '@/features/trip-request/requestPriority';
import { useAppIsActive } from '@/hooks/useAppIsActive';
import { useAppDispatch, useAppSelector } from '@/store/hooks';
import { startHomeRequestHighlight } from '@/store/slices/homeRequestHighlightsSlice';
import type { TripRequest } from '@/types';
import type { MapCoordinate } from '@/utils/tripCoordinates';
import { useEffect, useState } from 'react';
import { canHighlightRequest, EMPTY_HIDDEN_HOME_PRIORITIES, homePriorityKeys, homeRequestHighlightKey, type HiddenHomePriorities } from '@/features/home/homePriorityDismissal';

type Props = {
  enabled: boolean;
  userId?: string;
  requests: TripRequest[];
  driverCoordinate: MapCoordinate | null;
  hiddenHomePriorities?: HiddenHomePriorities;
};

export function useHomeRequestHighlight({ enabled, userId, requests, driverCoordinate, hiddenHomePriorities = EMPTY_HIDDEN_HOME_PRIORITIES }: Props) {
  const dispatch = useAppDispatch();
  const appActive = useAppIsActive();
  const authenticatedUserId = useAppSelector(state => state.auth.user?.id);
  const highlights = useAppSelector(state => state.homeRequestHighlights);
  const deadlines = highlights.userId === userId ? highlights.expiresAtById : undefined;
  const [, forceUpdate] = useState(0);
  const now = Date.now();
  const eligible = (request: TripRequest) => {
    const deadline = deadlines?.[homeRequestHighlightKey(request)];
    return request.passengerId !== userId && isRequestUnassigned(request)
      && isTripRequestWithinAcceptanceWindow(request, now)
      && !hiddenHomePriorities[homePriorityKeys.nearbyRequest(request)]
      && (deadline === undefined || deadline > now);
  };
  // The list remains browsable. Only a fresh invitation can bring an edited
  // request back into the decision modal, ahead of ordinary suggestions.
  const candidate = requests.find(request => request.renewedInvitation && canHighlightRequest(request, now) && eligible(request))
    ?? requests.find(request => request.renewedInvitation === undefined && eligible(request)) ?? null;
  const canShow = enabled && appActive && Boolean(userId && userId === authenticatedUserId)
    && candidate !== null && candidate.passengerId !== userId
    && isRequestUnassigned(candidate) && isTripRequestWithinAcceptanceWindow(candidate, now);
  const requestId = canShow && candidate ? homeRequestHighlightKey(candidate) : undefined;
  const highlightEnd = requestId ? deadlines?.[requestId] : undefined;
  const expiresAt = highlightEnd !== undefined && candidate?.renewedInvitation
    ? Math.min(highlightEnd, Date.parse(candidate.renewedInvitation.expiresAt)) : highlightEnd;

  useEffect(() => {
    if (requestId && userId && expiresAt === undefined) {
      dispatch(startHomeRequestHighlight({ requestId, userId, now: Date.now() }));
    }
  }, [dispatch, expiresAt, requestId, userId]);

  useEffect(() => {
    if (!requestId || expiresAt === undefined) return;
    const remaining = expiresAt - Date.now();
    if (remaining <= 0) return;
    // One timeout at expiry, not an interval that redraws Home every second.
    const timer = setTimeout(() => forceUpdate(value => value + 1), remaining);
    return () => clearTimeout(timer);
  }, [expiresAt, requestId]);

  const highlightedDriverRequest = canShow && expiresAt !== undefined && expiresAt > now ? candidate : null;
  return {
    highlightedDriverRequest,
    highlightedRequestDistance: highlightedDriverRequest
      ? getRequestDepartureDistance(highlightedDriverRequest, driverCoordinate)
      : null,
  };
}
