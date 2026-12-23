import { pointToLatLng } from '../../features/trip-detail/tripDetailModel';
import { isTripExpired, resolveTripDetailAvailability } from '@/features/trip-detail/tripDetailAvailability';
import { useDialog } from '@/components/ui/DialogProvider';
import { useIdentityCheck } from '@/hooks/useIdentityCheck';
import { useUserLocation } from '@/hooks/useUserLocation';
import { useGetMyActivityBookingsQuery, useGetMyBookingsForTripQuery, useGetTripBookingsQuery } from '@/store/api/bookingApi';
import { tripApi, useGetTripByIdQuery } from '@/store/api/tripApi';
import { useTripDetailCapacityRefresh } from './useTripDetailCapacityRefresh';
import { useAppSelector } from '@/store/hooks';
import { selectTripById, selectUser } from '@/store/selectors';
import { useIsFocused } from '@react-navigation/native';
import { useAppIsActive } from '@/hooks/useAppIsActive';
import { useRequestDetailExit } from '@/hooks/request-detail/useRequestDetailExit';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';



export function useTripDetailData() {
  const router = useRouter();
  const isFocused = useIsFocused();
  const isAppActive = useAppIsActive();
  const isScreenActive = isFocused && isAppActive;
  const goHome = useCallback(() => {
    router.replace('/(tabs)');
  }, [router]);
  const params = useLocalSearchParams();
  const insets = useSafeAreaInsets();
  const { height: viewportHeight } = useWindowDimensions();
  const tripId = typeof params.id === 'string' ? (params.id as string) : '';
  const openEditParamValue = Array.isArray(params.openEdit) ? params.openEdit[0] : params.openEdit;
  const shouldOpenEditFromParams = openEditParamValue === '1' || openEditParamValue === 'true';
  const openEditParamKey = `${tripId}:${openEditParamValue ?? ''}`;
  const trackParam = Array.isArray(params.track) ? params.track.includes('true') : params.track === 'true'; // Permet le suivi via lien partagé
  const focusBookingId = typeof params.bookingId === 'string' ? params.bookingId : undefined;
  const passengersFirst = params.section === 'passengers' || Boolean(focusBookingId);
  const selectStoredTrip = useMemo(() => selectTripById(tripId), [tripId]);
  const tripFromStore = useAppSelector(selectStoredTrip);
  // Read the current endpoint cache without creating another network subscription.
  // Direct/notification entries need not exist in the secondary trips list.
  const selectTripQuery = useMemo(() => tripApi.endpoints.getTripById.select(tripId), [tripId]);
  const cachedQuery = useAppSelector(selectTripQuery);
  const user = useAppSelector(selectUser);
  const pollingAvailability = resolveTripDetailAvailability({
    trip: cachedQuery.data?.id === tripId ? cachedQuery.data : tripFromStore?.id === tripId ? tripFromStore : undefined,
    userId: user?.id, error: cachedQuery.error, loading: false,
  });
  const pollingTrip = pollingAvailability.trip;
  const requestReturn = useRequestDetailExit(router, isScreenActive, `${user?.id}:${tripId}`);
  const navigateToRequest = requestReturn.navigate;
  const returnToRequest = useCallback((id: string) => {
    navigateToRequest({ pathname: '/request/[id]', params: { id } });
  }, [navigateToRequest]);

  // Récupérer le trajet depuis l'API si pas dans le store
  // Polling intelligent basé sur le statut du trajet
  const {
    data: tripFromApi,
    isLoading,
    isFetching: tripFetching,
    error: tripError,
    refetch: refetchTrip,
  } = useGetTripByIdQuery(tripId, {
    skip: !tripId || !isScreenActive,
    // Polling automatique basé sur le statut du trajet
    pollingInterval: !isScreenActive || isTripExpired(pollingTrip) ? 0 : pollingTrip?.status === 'ongoing'
      ? 15000 // 15 secondes pour les trajets en cours
      : pollingTrip?.status === 'upcoming'
        ? 60000 // 60 secondes pour les trajets à venir
        : 0, // Pas de polling pour les trajets terminés/annulés
    skipPollingIfUnfocused: true,
    refetchOnFocus: false, // Le retour à l'écran recrée l'abonnement et relit le trajet.
    refetchOnMountOrArgChange: true, // Une notification peut annoncer un démarrage ou une interruption.
    refetchOnReconnect: false,
  });

  // Utiliser le trajet de l'API en priorité, sinon celui du store
  const candidate = tripFromApi?.id === tripId ? tripFromApi : tripFromStore?.id === tripId ? tripFromStore : undefined;
  const availability = resolveTripDetailAvailability({
    trip: candidate, userId: user?.id, error: tripError,
    loading: Boolean(tripId && (isLoading || tripFetching)),
  });
  const trip = availability.trip;
  const { showDialog } = useDialog();
  const { isIdentityVerified, checkIdentity } = useIdentityCheck();
  const driverPhone = trip?.driver?.phone ?? null;
  // console.log('driverPhone', driverPhone);
  const isTripDriver = Boolean(trip && user && trip.driverId === user.id);
  const isLiveTrip = trip?.status === 'ongoing' || trip?.status === 'upcoming';
  const needsPassengerBookings = Boolean(isScreenActive && trip && user?.id && !isTripDriver);
  const passengerBookingsOptions = {
    // Le coordinateur global rafraîchit scope=activity sur changement de révision.
    pollingInterval: 0,
    refetchOnMountOrArgChange: true,
    refetchOnFocus: false,
    refetchOnReconnect: false,
  };
  const {
    data: activityBookings,
    refetch: refetchActivityBookings,
  } = useGetMyActivityBookingsQuery(undefined, {
    ...passengerBookingsOptions,
    skip: !needsPassengerBookings || !isLiveTrip,
  });
  const {
    data: historicalBookings,
    refetch: refetchHistoricalBookings,
  } = useGetMyBookingsForTripQuery(tripId, {
    ...passengerBookingsOptions,
    skip: !needsPassengerBookings || isLiveTrip,
  });
  const myBookings = isLiveTrip ? activityBookings : historicalBookings;
  const refetchMyBookings = useCallback(() => {
    if (!needsPassengerBookings) return Promise.resolve();
    return isLiveTrip ? refetchActivityBookings() : refetchHistoricalBookings();
  }, [isLiveTrip, needsPassengerBookings, refetchActivityBookings, refetchHistoricalBookings]);
  const {
    currentData: driverTripBookings,
    isFetching: bookingsFetching,
    isError: bookingsError,
    refetch: refetchDriverTripBookings,
  } = useGetTripBookingsQuery(tripId, {
    skip: !tripId || !isTripDriver || !isScreenActive,
    // Polling pour les réservations du trajet
    pollingInterval: !isScreenActive || availability.expired ? 0 : trip?.status === 'ongoing' ? 30_000 : trip?.status === 'upcoming' ? 60_000 : 0,
    skipPollingIfUnfocused: true,
    refetchOnMountOrArgChange: true,
    refetchOnFocus: false,
    refetchOnReconnect: false,
  });
  // This endpoint is driver-only. Passenger details use their own reservations.
  const tripBookings = useMemo(() => isTripDriver ? driverTripBookings : myBookings?.filter(booking => booking.tripId === tripId),
    [driverTripBookings, isTripDriver, myBookings, tripId]);
  const refetchTripBookings = useCallback(() => {
    if (isScreenActive && isTripDriver && tripId) return refetchDriverTripBookings();
  }, [isScreenActive, isTripDriver, refetchDriverTripBookings, tripId]);
  useTripDetailCapacityRefresh({
    scope: `${user?.id}:${tripId}`,
    tripId,
    enabled: isScreenActive && isTripDriver && isLiveTrip && !availability.expired,
    bookings: driverTripBookings,
    refetchTrip,
  });
  const {
    lastKnownLocation,
    requestPermission: requestDriverLocationPermission,
    stopWatching: stopDriverLocationWatching,
  } = useUserLocation({ autoRequest: false });
  const requestLocationRef = useRef(requestDriverLocationPermission);
  const stopWatchingRef = useRef(stopDriverLocationWatching);
  useEffect(() => {
    requestLocationRef.current = requestDriverLocationPermission;
    stopWatchingRef.current = stopDriverLocationWatching;
  }, [requestDriverLocationPermission, stopDriverLocationWatching]);
  const initialLiveCoordinate = useMemo(() => pointToLatLng(trip?.currentLocation ?? null), [trip?.currentLocation]);
  const [liveDriverCoordinate, setLiveDriverCoordinate] = useState(initialLiveCoordinate);
  const [liveDriverUpdatedAt, setLiveDriverUpdatedAt] = useState<string | null>(trip?.lastLocationUpdateAt ?? null);
  const [trackingError, setTrackingError] = useState<string | null>(null);
  const presentedTripDetailAutoProgressKeysRef = useRef<Set<string>>(new Set());
  const highestTripDetailAutoProgressPriorityRef = useRef<Map<string, number>>(new Map());
  const tripDetailBookingStateRef = useRef<
    Map<
      string,
      {
        pickupConfirmed: boolean;
        dropoffConfirmed: boolean;
      }
    >
  >(new Map());
  useEffect(() => {
    setLiveDriverCoordinate(initialLiveCoordinate);
  }, [initialLiveCoordinate]);
  useEffect(() => {
    setLiveDriverUpdatedAt(trip?.lastLocationUpdateAt ?? null);
  }, [trip?.lastLocationUpdateAt]);

  return {
    returnToRequest,
    isReturningToRequest: requestReturn.leaving,
    trip,
    isTripDriver,
    shouldOpenEditFromParams,
    isFocused,
    isScreenActive,
    openEditParamKey,
    showDialog,
    refetchTrip,
    insets,
    tripId,
    refetchMyBookings,
    refetchTripBookings,
    presentedTripDetailAutoProgressKeysRef,
    highestTripDetailAutoProgressPriorityRef,
    tripDetailBookingStateRef,
    stopWatchingRef,
    requestLocationRef,
    myBookings,
    user,
    trackParam,
    tripBookings,
    focusBookingId,
    passengersFirst,
    reviewCancellation: params.section === 'cancel',
    bookingsFetching: Boolean(bookingsFetching),
    bookingsError: Boolean(bookingsError),
    setTrackingError,
    setLiveDriverUpdatedAt,
    setLiveDriverCoordinate,
    lastKnownLocation,
    liveDriverCoordinate,
    trackingError,
    liveDriverUpdatedAt,
    isIdentityVerified,
    checkIdentity,
    requestDriverLocationPermission,
    router,
    tripLoading: availability.loading,
    tripFetching: Boolean(tripFetching),
    tripFeedback: availability.feedback,
    tripExpired: availability.expired,
    goHome,
    viewportHeight,
    driverPhone,
  };
}
