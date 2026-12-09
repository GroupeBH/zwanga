import { useEffect } from 'react';
import { usePathname } from 'expo-router';
import { useAppIsActive } from '@/hooks/useAppIsActive';
import { useAppDispatch, useAppSelector } from '@/store/hooks';
import { selectIsAuthenticated } from '@/store/selectors';
import { useGetTripRequestByIdQuery } from '@/store/api/tripRequestApi';
import { useGetTripByIdQuery } from '@/store/api/tripApi';
import { dismissAcceptedRequestContact, type AcceptedRequestContactIntent } from '@/store/slices/rideEntrySlice';
import { ContactModalContent } from '@/features/navigation/NavigationContactModal';
import { RequestPickupSummaryCard } from '@/features/request-detail/RequestPickupSummaryCard';
import { getAcceptedRequestContact } from '@/features/request-detail/acceptedRequestContact';
import { ownsTrip } from '@/features/activity/tripParticipation';
import { canResumeRideFromPath, isRideNavigationPath } from '@/features/navigation/activeRideResume';

/** Offer contact before guidance; never interrupt the navigation with an automatic prompt. */
export function AcceptedRequestContactCoordinator() {
  const authenticated = useAppSelector(selectIsAuthenticated);
  const userId = useAppSelector(state => state.auth.user?.id);
  const intent = useAppSelector(state => state.rideEntry.pending.find(item => item.userId === userId));
  const active = useAppIsActive();
  const pathname = usePathname();
  const dispatch = useAppDispatch();
  const navigating = isRideNavigationPath(pathname);
  useEffect(() => {
    if (authenticated && active && navigating && intent) dispatch(dismissAcceptedRequestContact(intent));
  }, [authenticated, active, navigating, intent, dispatch]);
  // Preserve external/payment flows and allow the incoming native route to close first.
  const allowed = !navigating && canResumeRideFromPath(pathname);
  return authenticated && active && allowed && intent
    ? <AcceptedContactPrompt key={`${intent.userId}:${intent.requestId}`} intent={intent} /> : null;
}

function AcceptedContactPrompt({ intent }: { intent: AcceptedRequestContactIntent }) {
  const dispatch = useAppDispatch();
  const request = useGetTripRequestByIdQuery(intent.requestId, { refetchOnMountOrArgChange: true, refetchOnReconnect: true });
  const fresh = !request.isFetching && !request.isError && (request.fulfilledTimeStamp ?? 0) >= intent.createdAt;
  const person = fresh ? getAcceptedRequestContact(request.currentData, intent.userId) : null;
  const tripId = person ? request.currentData?.tripId : null;
  const trip = useGetTripByIdQuery(tripId ?? '', { skip: !tripId, refetchOnMountOrArgChange: true });
  const tripReady = !tripId || (!trip.isFetching && !trip.isError && (trip.fulfilledTimeStamp ?? 0) >= intent.createdAt);
  const tripAllowed = !tripId || (ownsTrip(trip.currentData, intent.userId) &&
    ['upcoming', 'ongoing'].includes(trip.currentData?.status ?? ''));
  const close = () => dispatch(dismissAcceptedRequestContact(intent));
  useEffect(() => {
    if ((fresh && request.currentData && !person) || (tripReady && !tripAllowed)) {
      dispatch(dismissAcceptedRequestContact(intent));
    }
  }, [dispatch, fresh, intent, person, request.currentData, tripAllowed, tripReady]);
  const error = request.isError || Boolean(tripId && trip.isError);
  if ((fresh && request.currentData && !person) || (tripReady && !tripAllowed)) return null;
  return <ContactModalContent active contacts={person && tripReady && tripAllowed ? [person] : []}
    summary={person && tripReady && tripAllowed ? <RequestPickupSummaryCard requestId={intent.requestId} active contactPreview /> : undefined}
    role="driver" onClose={close} title="Joindre le passager" compact
    hint="À l’arrêt uniquement."
    closeLabel="Plus tard" loading={!error && (!fresh || !tripReady)}
    loadError={error ? 'Contact indisponible pour le moment. Vérifiez votre connexion.' : undefined}
    onRetry={() => { void request.refetch(); if (tripId) void trip.refetch(); }} />;
}
