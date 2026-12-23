import { acceptedRequestVehicleTypes } from '@/features/trip-request/vehicleSelection';
import { normalizeTripRequestVehicleType } from '../../features/request-detail/requestDetailModel';
import { isDriverAccount as hasDriverRole } from '@/utils/accountRole';
import { useScreenIsActive } from '@/hooks/useAppIsActive';
import { displayReadOptions, useDisplayReadsEnabled, useDisplayRefetch, useDisplayReadData } from '@/hooks/useDisplayReads';
import { useDialog } from '@/components/ui/DialogProvider';
import { useIdentityCheck } from '@/hooks/useIdentityCheck';
import { useAssignedTripNavigation } from '@/hooks/useAssignedTripNavigation';
import { useGetTripByIdQuery, useStartTripMutation } from '@/store/api/tripApi';
import {
  useAcceptTripRequestMutation,
  useCancelTripRequestMutation,
  useGetTripRequestByIdQuery,
  useStartTripFromRequestMutation,
  useUpdateTripRequestMutation,
} from '@/store/api/tripRequestApi';
import { useGetCurrentUserQuery } from '@/store/api/userApi';
import { useGetVehiclesQuery } from '@/store/api/vehicleApi';
import { useGetMyBookingsForTripQuery } from '@/store/api/bookingApi';
import { useRequestDetailExit } from './useRequestDetailExit';
import { getTripRequestCreateHref } from '@/utils/requestNavigation';
import { reportEntryFailure } from '@/services/entryRecovery';
import { useRideSocketConnected } from '@/hooks/notifications/useRideSocketConnected';
import { requestDetailPollInterval } from '@/features/request-detail/requestPollingPolicy';
import { requestReadIssue } from '@/features/trip-request/requestReadIssue';
import { usePassengerOfferNotice } from './usePassengerOfferNotice';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';

export function useRequestDetailData() {
  const isScreenActive = useScreenIsActive();
  const readsEnabled = useDisplayReadsEnabled(isScreenActive);
  const socketConnected = useRideSocketConnected(readsEnabled);
  const router = useRouter();
  const openDriverOnboarding = useCallback(() => {
    router.push({
      pathname: '/profile',
      params: { openDriverOnboarding: '1' },
    } as any);
  }, [router]);
  const params = useLocalSearchParams<{ id?: string | string[]; editSchedule?: string | string[] }>();
  const { showDialog } = useDialog();

  // Extraire l'ID correctement (peut être un tableau avec Expo Router)
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const editScheduleParam = Array.isArray(params.editSchedule)
    ? params.editSchedule[0]
    : params.editSchedule;
  const shouldOpenScheduleEditor = editScheduleParam === '1';
  const isCreateRouteAlias = id === 'index';

  const { data: currentUser } = useGetCurrentUserQuery(undefined, displayReadOptions(readsEnabled));
  const isDriverAccount = hasDriverRole(currentUser);
  const exit = useRequestDetailExit(router, isScreenActive, `${currentUser?.id}:${id}`);
  const goHome = exit.goHome;
  const { isIdentityVerified, checkIdentity } = useIdentityCheck();

  // État pour le polling interval dynamique
  const [pollingInterval, setPollingInterval] = useState(45_000);

  const { currentData: liveRequest, isLoading, isFetching: isFetchingRequest, error, startedTimeStamp, fulfilledTimeStamp, refetch: rawRefetch, isError } = useGetTripRequestByIdQuery(id || '', {
    ...displayReadOptions(readsEnabled && Boolean(id) && !isCreateRouteAlias, pollingInterval),
  });
  // RTK Query retains currentData after a rejected read, even while revalidating.
  const scope = `${currentUser?.id}:${id}`;
  const deniedScope = React.useRef<string | undefined>(undefined);
  if (requestReadIssue(error)) deniedScope.current = scope;
  else if (!isFetchingRequest && !error && !isError && liveRequest && liveRequest.id === id) deniedScope.current = undefined;
  const denied = deniedScope.current === scope;
  const cachedRequest = useDisplayReadData(denied ? '' : scope, denied ? undefined : liveRequest);
  const tripRequest = currentUser?.id && (isDriverAccount || cachedRequest?.passengerId === currentUser.id)
    ? cachedRequest : undefined;
  usePassengerOfferNotice(denied ? undefined : liveRequest, currentUser?.id,
    readsEnabled && !isFetchingRequest && !isError && !error, startedTimeStamp);
  const refetch = useDisplayRefetch(readsEnabled && Boolean(id) && !isCreateRouteAlias, id ?? '', rawRefetch);
  const { currentData: liveAssignedTrip, error: assignedTripError } = useGetTripByIdQuery(tripRequest?.tripId || '', {
    ...displayReadOptions(readsEnabled && Boolean(tripRequest?.tripId), tripRequest?.status === 'driver_selected' ? 30_000 : 0),
  });
  const assignedTrip = useDisplayReadData(tripRequest?.tripId ?? '', liveAssignedTrip);
  const ownerTripId = tripRequest?.passengerId === currentUser?.id ? tripRequest?.tripId : null;
  const { currentData: bookings, error: bookingError, isFetching: bookingFetching } = useGetMyBookingsForTripQuery(ownerTripId ?? '',
    displayReadOptions(readsEnabled && !!ownerTripId, 5_000));
  const { passengerTripId, isOpeningAssignedTrip } = useAssignedTripNavigation({
    requestId: id,
    tripRequest,
    assignedTrip,
    bookings,
    bookingError,
    isResolvingBooking: !!ownerTripId && !bookings && (!bookingError || bookingFetching),
    userId: currentUser?.id,
    requestError: error,
    tripError: assignedTripError,
    isScreenActive,
    router,
  });

  useEffect(() => {
    if (isCreateRouteAlias) {
      router.replace(getTripRequestCreateHref());
    }
  }, [isCreateRouteAlias, router]);

  // Mettre à jour le polling interval en fonction du statut de la commande
  React.useEffect(() => {
    setPollingInterval(requestDetailPollInterval(tripRequest, currentUser?.id, socketConnected));
  }, [tripRequest, currentUser?.id, socketConnected]);

  useEffect(() => {
    if (readsEnabled && error && !isFetchingRequest) {
      reportEntryFailure('request-detail', 'read', startedTimeStamp ?? Date.now(), error);
    }
  }, [readsEnabled, error, isFetchingRequest, startedTimeStamp]);
  const { data: vehicles = [] } = useGetVehiclesQuery(undefined, {
    ...displayReadOptions(readsEnabled && isDriverAccount),
  });

  // Filtrer pour n'afficher que les véhicules actifs
  const activeVehicles = useMemo(() => {
    return vehicles.filter((vehicle) => vehicle.isActive !== false);
  }, [vehicles]);
  const requestedVehicleType = normalizeTripRequestVehicleType(
    tripRequest?.vehicleType,
  );
  const requestedVehicleTypes = useMemo(() => acceptedRequestVehicleTypes(tripRequest ?? {}), [tripRequest]);
  const compatibleActiveVehicles = useMemo(
    () =>
      activeVehicles.filter(
        (vehicle) =>
          requestedVehicleTypes.includes(normalizeTripRequestVehicleType(vehicle.type)),
      ),
    [activeVehicles, requestedVehicleTypes],
  );

  const [acceptTripRequest, { isLoading: isAcceptingTripRequest }] = useAcceptTripRequestMutation();
  const [cancelRequest, { isLoading: isCancelling }] = useCancelTripRequestMutation();
  const [updateTripRequest, { isLoading: isUpdating }] = useUpdateTripRequestMutation();
  const [startTripFromRequest, { isLoading: isStartingTripFromRequest }] = useStartTripFromRequestMutation();
  const [startTrip, { isLoading: isStartingTrip }] = useStartTripMutation();

  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refetch();
    } catch (error) {
      console.warn('Error refreshing trip request data:', error);
    } finally {
      setRefreshing(false);
    }
  }, [refetch]);

  return {
    // A background refresh must not freeze a valid decision. Mutations remain server-authoritative.
    canRespondToRequest: readsEnabled && Boolean(tripRequest) && !isLoading && !isError && !error,
    responseWindowStartedAt: fulfilledTimeStamp === undefined ? undefined : Math.min(startedTimeStamp ?? fulfilledTimeStamp, fulfilledTimeStamp),
    isScreenActive,
    tripRequest,
    compatibleActiveVehicles,
    currentUser,
    assignedTrip,
    isDriverAccount,
    passengerBooking: bookings?.find(booking => booking.tripId === ownerTripId && booking.passengerId === currentUser?.id && booking.status === 'accepted')
      ?? bookings?.find(booking => booking.tripId === ownerTripId && booking.passengerId === currentUser?.id),
    isIdentityVerified,
    isAcceptingTripRequest,
    id,
    showDialog,
    startTripFromRequest,
    refetch,
    router,
    requestedVehicleType,
    acceptTripRequest,
    startTrip,
    shouldOpenScheduleEditor,
    isUpdating,
    updateTripRequest,
    cancelRequest,
    goHome,
    isLoading,
    isFetchingRequest,
    isOpeningAssignedTrip: isOpeningAssignedTrip || exit.leaving,
    isError,
    error,
    passengerTripId,
    refreshing,
    onRefresh,
    isCancelling,
    isStartingTripFromRequest,
    isStartingTrip,
    openDriverOnboarding,
    checkIdentity,
  };
}
