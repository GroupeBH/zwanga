import { useNavigationDialog } from '@/hooks/navigation/useNavigationDialog';
import { useOfflineRideData } from '@/hooks/navigation/useOfflineRideData';
import { useAppIsActive } from '@/hooks/useAppIsActive';
import { displayReadOptions, useDisplayRefetch } from '@/hooks/useDisplayReads';
import { useNavigationReadData } from '@/hooks/navigation/useNavigationReadData';
import {
  useCancelBookingMutation,
  useCancelPassengerTripInterruptionMutation,
  useGetBookingByIdQuery,
  useRequestPassengerTripInterruptionMutation,
  useUpdatePassengerLocationMutation,
} from '@/store/api/bookingApi';
import { useCreateTripShareLinkMutation } from '@/store/api/trackingApi';
import {
  useConfirmDriverTripInterruptionMutation,
  useGetTripByIdQuery,
  useRejectDriverTripInterruptionMutation,
} from '@/store/api/tripApi';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { remoteRideState } from '@/features/passenger-navigation/remoteRideState';
import { useDriverLocationFallback } from './useDriverLocationFallback';
import { useSyncArrivedPaymentBooking } from '@/hooks/arrival-payment/useSyncArrivedPaymentBooking';
import { useAppDispatch, useAppSelector } from '@/store/hooks';
import { applyDriverInterruptionResponse } from '@/store/api/trip/interruptionResponseCache';
import type { Booking, Trip } from '@/types';
import { applyPassengerInterruptionCancellation } from '@/store/api/booking/passengerInterruptionCancellationCache';
import { useCallback } from 'react';
import { passengerNavigationAvailability } from '@/features/passenger-navigation/passengerNavigationAvailability';



export function usePassengerNavigationData() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const { showDialog } = useNavigationDialog();
  const dispatch = useAppDispatch();
  const passengerId = useAppSelector(state => state.auth.user?.id);
  const isOnline = useAppSelector(state => state.zwangaApi.config.online);
  const insets = useSafeAreaInsets();
  const bookingId = typeof id === 'string' ? id : '';
  const isFocused = useIsFocused();
  const isAppActive = useAppIsActive();
  const isScreenActive = isFocused && isAppActive;
  const readsEnabled = isScreenActive && isOnline && !!passengerId;

  // Récupérer la réservation et le trajet
  const bookingRead = useGetBookingByIdQuery(bookingId, displayReadOptions(readsEnabled && !!bookingId, 60_000));
  const { isLoading: bookingLoading, isFetching: bookingFetching } = bookingRead;
  const { data: liveBooking, error: bookingError } = useNavigationReadData(`${passengerId}:booking:${bookingId}`, bookingRead, isOnline);
  const refetchBooking = useDisplayRefetch(readsEnabled && !!bookingId, `${passengerId}:${bookingId}`, bookingRead.refetch);
  const { data: booking, offline: offlineBooking } = useOfflineRideData(`booking:${bookingId}`, liveBooking, bookingError, liveBooking?.status === 'accepted');
  useSyncArrivedPaymentBooking(liveBooking, isScreenActive);
  const tripId = booking?.tripId || '';
  const tripRead = useGetTripByIdQuery(tripId, displayReadOptions(readsEnabled && !!tripId, 30_000));
  const { isLoading: tripLoading, isFetching: tripFetching } = tripRead;
  const { data: liveTrip, error: tripError } = useNavigationReadData(`${passengerId}:trip:${tripId}`, tripRead, isOnline);
  const refetchTrip = useDisplayRefetch(readsEnabled && !!tripId, `${passengerId}:${tripId}`, tripRead.refetch);
  const { data: trip, offline: offlineTrip } = useOfflineRideData(`trip:${tripId}`, liveTrip, tripError, liveTrip?.status === 'ongoing');
  const availability = passengerNavigationAvailability({ bookingId, booking, trip, bookingError, tripError,
    online: isOnline, loading: Boolean(readsEnabled && ((!booking && (bookingLoading || bookingFetching || bookingRead.isUninitialized)) ||
      (booking && !trip && (tripLoading || tripFetching || tripRead.isUninitialized)))) });
  const remote = booking?.isGuestRide && trip ? remoteRideState(booking, trip, passengerId) : null;
  const isTripOngoing = !availability.feedback && trip?.status === 'ongoing' &&
    (!remote || (remote.live && bookingId === booking?.id && isOnline && !offlineBooking && !offlineTrip));
  const driverLocationSnapshot = useDriverLocationFallback(tripId, isScreenActive && isOnline && isTripOngoing);
  const commitDriverInterruptionResponse = useCallback((response: Trip, requestId: string) => {
    if (passengerId) dispatch(applyDriverInterruptionResponse(response, { tripId, bookingId, passengerId, requestId }));
  }, [bookingId, dispatch, passengerId, tripId]);

  const [updatePassengerLocation] = useUpdatePassengerLocationMutation();
  const [cancelPassengerTripInterruption] = useCancelPassengerTripInterruptionMutation();
  const commitPassengerInterruptionCancellation = useCallback((response: Booking, source: Booking) => {
    if (passengerId) dispatch(applyPassengerInterruptionCancellation(response, source, passengerId));
  }, [dispatch, passengerId]);
  const [cancelBooking, { isLoading: isCancellingBooking }] = useCancelBookingMutation();
  const [requestPassengerTripInterruption, { isLoading: isRequestingPassengerInterruption }] =
    useRequestPassengerTripInterruptionMutation();
  const [confirmDriverTripInterruption, { isLoading: isConfirmingDriverInterruption }] =
    useConfirmDriverTripInterruptionMutation();
  const [rejectDriverTripInterruption, { isLoading: isRejectingDriverInterruption }] =
    useRejectDriverTripInterruptionMutation();
  const [createTripShareLink, { isLoading: isCreatingTripShareLink }] =
    useCreateTripShareLinkMutation();

  return {
    availability,
    passengerId,
    bookingFetching,
    tripFetching,
    bookingId,
    isScreenActive,
    isOnline,
    isTripOngoing,
    insets,
    router,
    isFocused,
    trip,
    booking,
    tripId,
    refetchBooking,
    showDialog,
    driverLocationSnapshot,
    refetchTrip,
    updatePassengerLocation,
    createTripShareLink,
    cancelBooking,
    isCancellingBooking,
    requestPassengerTripInterruption,
    cancelPassengerTripInterruption,
    commitPassengerInterruptionCancellation,
    isRequestingPassengerInterruption,
    confirmDriverTripInterruption,
    commitDriverInterruptionResponse,
    rejectDriverTripInterruption,
    bookingLoading,
    tripLoading,
    offlineBooking,
    offlineTrip,
    isCreatingTripShareLink,
    isConfirmingDriverInterruption,
    isRejectingDriverInterruption,
  };
}
