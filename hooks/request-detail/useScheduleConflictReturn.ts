import { useLocalSearchParams, type Router } from 'expo-router';
import { useEffect, useMemo, useRef } from 'react';
import { isInvitationId } from '@/features/notifications/driverInvitation';
import { getTokenSessionVersion } from '@/services/tokenSession';

/** Navigation only: resolving a conflict never reserves or accepts the new request. */
export function useScheduleConflictReturn(userId: string | undefined, currentId: string | undefined,
  active: boolean, router: Router) {
  const { replyToRequestId, replyAsDriverId } = useLocalSearchParams();
  const requestId = userId && replyAsDriverId === userId && isInvitationId(replyToRequestId) && replyToRequestId !== currentId
    ? replyToRequestId : undefined;
  const scope = useMemo(() => ({ mounted: true, used: false, userId, currentId, requestId, version: getTokenSessionVersion() }),
    [userId, currentId, requestId]);
  const live = useRef(active);
  live.current = active;
  useEffect(() => {
    scope.mounted = true;
    return () => { scope.mounted = false; };
  }, [scope]);
  const returnToRequest = requestId ? () => {
    if (!scope.mounted || !live.current || scope.used || scope.version !== getTokenSessionVersion()) return;
    scope.used = true;
    try { router.replace({ pathname: '/request-details/[id]', params: { id: requestId } }); }
    catch (error) { scope.used = false; throw error; }
  } : undefined;
  return { returnToRequest, params: requestId ? { replyToRequestId: requestId, replyAsDriverId: userId! } : {} };
}
