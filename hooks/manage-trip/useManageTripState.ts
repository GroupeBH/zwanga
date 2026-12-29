import { FeedbackState } from '../../features/manage-trip/manageTripModel';
import { useScreenIsActive } from '@/hooks/useAppIsActive';
import { usePendingPassengerRatings } from '@/hooks/rating/useTripRatingStatus';
import { displayReadOptions, useDisplayReadsEnabled, useDisplayRefetch, useDisplayReadData } from '@/hooks/useDisplayReads';
import { useDialog } from '@/components/ui/DialogProvider';
import { ownsTrip } from '@/features/activity/tripParticipation';
import { useUserLocation } from '@/hooks/useUserLocation';
import {
  bookingApi,
  useAcceptBookingMutation,
  useCancelBookingMutation,
  useGetTripBookingsQuery,
  useRejectBookingMutation,
} from '@/store/api/bookingApi';
import { useGeocodeMutation } from '@/store/api/googleMapsApi';
import {
  useGetTripByIdQuery,
  usePauseTripMutation,
  useRequestDriverTripInterruptionMutation,
  useStartTripMutation,
  useUpdateTripMutation,
} from '@/store/api/tripApi';
import { useAppSelector } from '@/store/hooks';
import { selectUser } from '@/store/selectors';
import type { Booking } from '@/types';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { manageBookingPreview } from '@/features/manage-trip/manageBookingPreview';
import { ENTRY_CACHE_MAX_AGE_MS } from '@/features/navigation/entryFreshness';



export function useManageTripState() {
  const isScreenActive = useScreenIsActive();
  const readsEnabled = useDisplayReadsEnabled(isScreenActive);
  const router = useRouter();
  const goHome = useCallback(() => {
    router.replace('/(tabs)');
  }, [router]);
  const { id, bookingId, section } = useLocalSearchParams();
  const insets = useSafeAreaInsets();
  const tripId = typeof id === 'string' ? id : '';
  const focusBookingId = typeof bookingId === 'string' ? bookingId : undefined;
  const user = useAppSelector(selectUser);
  const online = useAppSelector(state => state.zwangaApi.config.online);
  const selectFocus = useMemo(() => focusBookingId
    ? bookingApi.endpoints.getBookingById.select(focusBookingId) : () => undefined, [focusBookingId]);
  const focusedBooking = useAppSelector(selectFocus);

  // Polling intelligent basé sur le statut du trajet
  const [pollingInterval, setPollingInterval] = useState<number>(0);

  const {
    currentData: liveTrip,
    isLoading: tripLoading,
    isFetching: tripFetching,
    refetch: rawRefetchTrip,
  } = useGetTripByIdQuery(tripId, { 
    ...displayReadOptions(readsEnabled && Boolean(tripId), pollingInterval),
    // Entry/ownership guard may have just verified this detail. Keep the normal
    // subscription and polling, without an immediate duplicate read.
    refetchOnMountOrArgChange: ENTRY_CACHE_MAX_AGE_MS / 1000,
  });
  const trip = useDisplayReadData(tripId, liveTrip);
  const tripStatus = trip?.status;
  const refetchTrip = useDisplayRefetch(readsEnabled && Boolean(tripId), tripId, rawRefetchTrip);

  // Mettre à jour l'intervalle de polling en fonction du statut du trajet
  // Note: polling réduit car la navigation gère le temps réel via WebSocket
  useEffect(() => {
    // Polling léger - la navigation gère le temps réel pour les trajets en cours
    if (tripStatus === 'ongoing' || tripStatus === 'upcoming') {
      setPollingInterval(60000); // 60 secondes pour les trajets à venir
    } else {
      setPollingInterval(0); // Pas de polling pour les trajets terminés/annulés
    }
  }, [tripStatus]);

  const isOwner = trip?.id === tripId && ownsTrip(trip, user?.id);
  const { lastKnownLocation } = useUserLocation({
    autoRequest: Boolean(isScreenActive && isOwner && trip?.status === 'ongoing'),
    trackingProfile: 'navigation',
    rideLocationKey: isOwner && trip?.status === 'ongoing' ? `driver:${tripId}` : null,
  });
  const {
    currentData: liveBookings,
    isFetching: bookingsFetching,
    isError: bookingsError,
    fulfilledTimeStamp: bookingsTime,
    refetch: rawRefetchBookings,
  } = useGetTripBookingsQuery(tripId, { 
    ...displayReadOptions(readsEnabled && Boolean(tripId && isOwner), trip?.status === 'upcoming' ? 60000 : 0),
  });
  const snapshot = useMemo(() => liveBookings === undefined ? undefined
    : { data: liveBookings, fulfilledTimeStamp: bookingsTime }, [liveBookings, bookingsTime]);
  const list = useDisplayReadData(`${user?.id}:${tripId}`, snapshot);
  const { bookings, partial: bookingsPartial } = useMemo(() =>
    manageBookingPreview(trip, user?.id, focusBookingId, focusedBooking, list),
  [trip, user?.id, focusBookingId, focusedBooking, list]);
  const refetchBookings = useDisplayRefetch(readsEnabled && Boolean(tripId && isOwner), tripId, rawRefetchBookings);
  const pendingRatingIds = usePendingPassengerRatings(trip, bookings, user?.id,
    readsEnabled && isOwner && online && !bookingsError);
  const [acceptBooking, { isLoading: isAccepting }] = useAcceptBookingMutation();
  const [rejectBooking, { isLoading: isRejecting }] = useRejectBookingMutation();
  const [cancelBooking, { isLoading: isCancellingBooking }] = useCancelBookingMutation();
  const [updateTripStatus, { isLoading: isUpdatingTripStatus }] = useUpdateTripMutation();
  const [updateTripRoute, { isLoading: isUpdatingRoute }] = useUpdateTripMutation();
  const [geocodeManualAddress] = useGeocodeMutation();
  const [startTrip, { isLoading: isStartingTrip }] = useStartTripMutation();
  const [pauseTrip, { isLoading: isPausingTrip }] = usePauseTripMutation();
  const [requestDriverTripInterruption, { isLoading: isRequestingDriverInterruption }] =
    useRequestDriverTripInterruptionMutation();

  // console.log("this bookings", bookings);

  const { showDialog } = useDialog();
  const [feedback, setFeedback] = useState<FeedbackState>(null);
  const [processingBookingId, setProcessingBookingId] = useState<string | null>(null);
  const [locallyAcceptedBookingIds, setLocallyAcceptedBookingIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [contactBookingId, setContactBookingId] = useState<string | null>(null);
  useEffect(() => { setContactBookingId(null); }, [isScreenActive, tripId, user?.id]);
  const [refreshing, setRefreshing] = useState(false);
  const [securityModalVisible, setSecurityModalVisible] = useState(false);
  const [editRouteModalVisible, setEditRouteModalVisible] = useState(false);
  const [editDepartureAddress, setEditDepartureAddress] = useState('');
  const [editArrivalAddress, setEditArrivalAddress] = useState('');
  const [editRouteError, setEditRouteError] = useState('');
  const [isResolvingRoute, setIsResolvingRoute] = useState(false);
  const presentedManageAutoProgressKeysRef = useRef<Set<string>>(new Set());
  const highestManageAutoProgressPriorityRef = useRef<Map<string, number>>(new Map());
  const lastManageDriverLocationSentAtRef = useRef(0);
  const bookingsRef = useRef<Booking[] | undefined>(undefined);
  const showDialogRef = useRef(showDialog);
  const refetchTripRef = useRef<(() => unknown) | null>(null);
  const refetchBookingsRef = useRef<(() => unknown) | null>(null);
  const isSavingRoute = isUpdatingRoute || isResolvingRoute;

  return {
    setRefreshing,
    refetchTrip,
    refetchBookings,
    pendingRatingIds,
    setLocallyAcceptedBookingIds,
    bookings,
    locallyAcceptedBookingIds,
    bookingsRef,
    showDialogRef,
    showDialog,
    refetchTripRef,
    refetchBookingsRef,
    presentedManageAutoProgressKeysRef,
    highestManageAutoProgressPriorityRef,
    lastManageDriverLocationSentAtRef,
    tripId,
    focusBookingId,
    passengersFirst: section === 'passengers',
    isOwner,
    trip,
    lastKnownLocation,
    setSecurityModalVisible,
    setFeedback,
    isRejecting,
    setProcessingBookingId,
    acceptBooking,
    rejectBooking,
    cancelBooking,
    setEditDepartureAddress,
    setEditArrivalAddress,
    setEditRouteError,
    setEditRouteModalVisible,
    isSavingRoute,
    geocodeManualAddress,
    editDepartureAddress,
    editArrivalAddress,
    setIsResolvingRoute,
    updateTripRoute,
    startTrip,
    pauseTrip,
    requestDriverTripInterruption,
    router,
    updateTripStatus,
    goHome,
    tripLoading,
    tripFetching,
    bookingsFetching,
    bookingsLoading: !bookings && readsEnabled && !bookingsError,
    bookingsError,
    bookingsPartial,
    bookingsOffline: !online,
    canRetryBookings: readsEnabled && Boolean(isOwner) && !bookingsFetching,
    feedback,
    refreshing,
    isAccepting,
    processingBookingId,
    contactBookingId,
    setContactBookingId,
    userId: user?.id,
    isScreenActive,
    isCancellingBooking,
    insets,
    isStartingTrip,
    isUpdatingTripStatus,
    isPausingTrip,
    isRequestingDriverInterruption,
    securityModalVisible,
    editRouteModalVisible,
    editRouteError,
  };
}
