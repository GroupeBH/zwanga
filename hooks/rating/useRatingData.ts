import { TabType, RateTargetType } from '../../features/rating/ratingTypes';
import { useDialog } from '@/components/ui/DialogProvider';
import { useGetMyBookingsForTripQuery, useGetTripBookingsQuery } from '@/store/api/bookingApi';
import { useScreenIsActive } from '@/hooks/useAppIsActive';
import { useCreateReviewMutation } from '@/store/api/reviewApi';
import { useGetTripByIdQuery } from '@/store/api/tripApi';
import { useAppSelector } from '@/store/hooks';
import { selectUser } from '@/store/selectors';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRatingLifecycle } from './useRatingLifecycle';
import { useTripRatingStatus } from './useTripRatingStatus';



export function useRatingData() {
  const active = useScreenIsActive();
  const router = useRouter();
  const params = useLocalSearchParams();
  const user = useAppSelector(selectUser);
  const tripId = typeof params.id === 'string' ? params.id : '';
  const passengerIdParam = typeof params.passengerId === 'string' ? params.passengerId : null;
  const ratingScopeKey = `rating:${user?.id ?? ''}:${tripId}`;
  const { captureRatingSession, beginLeaving } = useRatingLifecycle(ratingScopeKey, active);
  const submitInFlightRef = useRef(false);
  const hasInitializedTargetRef = useRef(false);
  const { data: loadedTrip } = useGetTripByIdQuery(tripId, { skip: !tripId || !active });
  const trip = loadedTrip?.id === tripId ? loadedTrip : undefined;
  const isTripDriver = Boolean(user?.id && trip?.driverId === user.id);
  const [activeTab, setActiveTab] = useState<TabType>('rate');
  const ratingPassengers = isTripDriver && activeTab === 'rate';
  const reviews = useTripRatingStatus(user?.id ?? '', tripId, active && isTripDriver);
  const driverBookings = useGetTripBookingsQuery(tripId, {
    skip: !tripId || !isTripDriver || !active,
  });
  const passengerBookings = useGetMyBookingsForTripQuery(tripId, { skip: !active || !tripId || !trip || !user?.id || isTripDriver });
  const tripBookings = useMemo(() => isTripDriver ? driverBookings.data
    : passengerBookings.data?.filter(booking => booking.tripId === tripId),
  [driverBookings.data, isTripDriver, passengerBookings.data, tripId]);
  const bookingsLoading = isTripDriver ? driverBookings.isLoading || (ratingPassengers && reviews.loading) : passengerBookings.isLoading;
  const bookingsError = isTripDriver ? driverBookings.error || (ratingPassengers ? reviews.error : undefined) : passengerBookings.error;
  const refetchBookings = () => {
    if (ratingPassengers && reviews.error) return reviews.retry();
    if (isTripDriver) return driverBookings.refetch();
    if (tripId && trip && user?.id) return passengerBookings.refetch();
  };

  // Déterminer si l'utilisateur est un passager du trajet
  const isTripPassenger = useMemo(() => {
    if (!tripBookings || !user?.id) return false;
    return tripBookings.some(
      (booking) => booking.passengerId === user.id && (booking.status === 'accepted' || booking.status === 'completed')
    );
  }, [tripBookings, user?.id]);

  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [reportReason, setReportReason] = useState('');
  const [submitSuccessMessage, setSubmitSuccessMessage] = useState<string | null>(null);
  const [selectedPassenger, setSelectedPassenger] = useState<string | null>(passengerIdParam);
  const [rateTargetType, setRateTargetType] = useState<RateTargetType>(
    isTripDriver ? 'passenger' : passengerIdParam ? 'passenger' : 'driver'
  );
  const { showDialog } = useDialog();
  const [createReview, { isLoading: isSubmittingReview }] = useCreateReviewMutation();

  const goHomeAfterRating = useCallback(() => {
    if (!beginLeaving()) return;
    // Never return to a completed ride panel, regardless of how rating was opened.
    router.replace('/(tabs)');
  }, [beginLeaving, router]);

  const goBackSafely = useCallback(() => {
    // A review saved while inactive is retained; closing it later also goes Home.
    if (submitSuccessMessage) {
      goHomeAfterRating();
      return;
    }
    if (!beginLeaving()) return;
    if (router.canGoBack()) {
      router.back();
      return;
    }

    router.replace('/(tabs)');
  }, [beginLeaving, goHomeAfterRating, router, submitSuccessMessage]);

  useEffect(() => {
    submitInFlightRef.current = false;
    hasInitializedTargetRef.current = false;
    setSubmitSuccessMessage(null);
    setSelectedPassenger(passengerIdParam);
    setActiveTab('rate');
  }, [ratingScopeKey, passengerIdParam]);

  // Liste des passagers (excluant l'utilisateur actuel si c'est un passager)
  const participants = useMemo(() => {
    const result: { id: string; name: string; seats: number }[] = [];
    
    // Pour le conducteur, utiliser les bookings en priorité (source la plus fiable)
    // Si on a des bookings, les utiliser
    if (tripBookings && tripBookings.length > 0) {
      tripBookings
        .filter((booking) => {
          if (booking.tripId !== tripId) return false;
          const isAccepted = booking.status === 'completed' || booking.status === 'accepted';
          // Si l'utilisateur est un passager, exclure son propre booking
          if (isTripPassenger && booking.passengerId === user?.id) return false;
          // S'assurer que l'ID du passager est présent
          if (!booking.passengerId) return false;
          return isAccepted;
        })
        .forEach((booking) => {
          // Éviter les doublons
          if (!result.find(p => p.id === booking.passengerId)) {
            result.push({
              id: booking.passengerId,
              name: booking.passengerName ?? 'Passager',
              seats: booking.numberOfSeats,
            });
          }
        });
    }
    
    // Fallback : utiliser les passagers du trip si disponibles
    // Pour le conducteur, utiliser ce fallback si les bookings ne sont pas encore chargés ou sont vides
    if (trip?.passengers && trip.passengers.length > 0) {
      trip.passengers
        .filter((passenger) => {
          // Si l'utilisateur est un passager, exclure son propre profil
          if (isTripPassenger && passenger.id === user?.id) return false;
          // S'assurer que l'ID est présent
          if (!passenger.id) return false;
          // Éviter les doublons avec les bookings déjà ajoutés
          if (result.find(p => p.id === passenger.id)) return false;
          return true;
        })
        .forEach((passenger) => {
          result.push({
            id: passenger.id,
            name: passenger.name,
            seats: 1, // On ne connaît pas le nombre de places depuis trip.passengers
          });
        });
    }
    
    return result;
  }, [tripBookings, trip?.passengers, isTripPassenger, user?.id, tripId]);

  // Reporting must remain available even after a review. Only completed
  // bookings qualify for rating, never a fallback passenger from the trip.
  const completed = new Set(tripBookings?.filter(booking => booking.tripId === tripId && booking.status === 'completed')
    .map(booking => booking.passengerId));
  const passengers = ratingPassengers
    ? participants.filter(person => completed.has(person.id) && reviews.canRate(person.id))
    : participants;
  const allRated = ratingPassengers && reviews.ready && !bookingsLoading && !bookingsError &&
    completed.size > 0 && passengers.length === 0;

  useEffect(() => {
    if (hasInitializedTargetRef.current || !trip || !user?.id) {
      return;
    }

    hasInitializedTargetRef.current = true;
    if (passengerIdParam) {
      setRateTargetType('passenger');
      setSelectedPassenger(passengerIdParam);
      return;
    }

    if (trip.driverId === user.id) {
      setRateTargetType('passenger');
      setSelectedPassenger(null);
      return;
    }

    setRateTargetType('driver');
    setSelectedPassenger(null);
  }, [passengerIdParam, trip, user?.id]);

  // A sole passenger needs no extra selection. Never replace an explicit URL target,
  // and never force that URL target again after a deliberate selection by the user.
  useEffect(() => {
    if (isTripDriver && rateTargetType === 'passenger' && !passengerIdParam &&
      !selectedPassenger && !bookingsLoading && passengers.length === 1) {
      setSelectedPassenger(passengers[0].id);
    }
  }, [isTripDriver, rateTargetType, passengerIdParam, passengers, selectedPassenger, bookingsLoading]);

  // A note/comment belongs to one person, never silently carry it to another.
  const previousTargetRef = useRef(`${ratingScopeKey}:${rateTargetType}:${selectedPassenger ?? ''}`);
  useEffect(() => {
    const target = `${ratingScopeKey}:${rateTargetType}:${selectedPassenger ?? ''}`;
    if (previousTargetRef.current === target) return;
    previousTargetRef.current = target;
    setRating(0); setSelectedTags([]); setComment(''); setReportReason('');
  }, [ratingScopeKey, rateTargetType, selectedPassenger]);

  // Debug: Afficher les passagers récupérés (uniquement en développement)
  useEffect(() => {
    if (__DEV__ && isTripDriver) {
      console.log('Passagers récupérés pour notation:', passengers.map(p => ({ id: p.id, name: p.name })));
      console.log('Bookings disponibles:', tripBookings?.length ?? 0);
      console.log('Trip passengers disponibles:', trip?.passengers?.length ?? 0);
    }
  }, [passengers, tripBookings, trip?.passengers, isTripDriver]);

  // Tags différents selon si on évalue un conducteur ou un passager
  const rateTags = useMemo(() => {
    const isRatingDriver = rateTargetType === 'driver';
    return isRatingDriver
      ? [
          // Tags pour évaluer un conducteur
          { id: 'punctual', label: 'Ponctuel', icon: 'time' },
          { id: 'friendly', label: 'Sympathique', icon: 'happy' },
          { id: 'clean', label: 'Véhicule propre', icon: 'sparkles' },
          { id: 'safe', label: 'Conduite sûre', icon: 'shield-checkmark' },
          { id: 'respectful', label: 'Respectueux', icon: 'heart' },
          { id: 'professional', label: 'Professionnel', icon: 'briefcase' },
        ]
      : [
          // Tags pour évaluer un passager
          { id: 'punctual', label: 'Ponctuel', icon: 'time' },
          { id: 'friendly', label: 'Sympathique', icon: 'happy' },
          { id: 'respectful', label: 'Respectueux', icon: 'heart' },
          { id: 'communicative', label: 'Bon communicant', icon: 'chatbubbles' },
          { id: 'clean', label: 'Propre', icon: 'sparkles' },
          { id: 'cooperative', label: 'Coopératif', icon: 'people' },
        ];
  }, [rateTargetType]);

  const reportReasons = [
    { id: 'dangerous', label: 'Conduite dangereuse', icon: 'warning' },
    { id: 'rude', label: 'Comportement inapproprié', icon: 'alert-circle' },
    { id: 'dirty', label: 'Véhicule sale', icon: 'close-circle' },
    { id: 'late', label: 'Retard important', icon: 'time' },
    { id: 'no-show', label: 'Ne s\'est pas présenté', icon: 'ban' },
    { id: 'overcharge', label: 'Surfacturation', icon: 'cash' },
  ];

  return {
    active,
    ratingScopeKey,
    allRated,
    selectedTags,
    setSelectedTags,
    submitInFlightRef,
    isSubmittingReview,
    setSubmitSuccessMessage,
    rating,
    showDialog,
    trip,
    tripId,
    rateTargetType,
    selectedPassenger,
    passengers,
    comment,
    createReview,
    captureRatingSession,
    goHomeAfterRating,
    goBackSafely,
    reportReason,
    isTripDriver,
    isTripPassenger,
    activeTab,
    setActiveTab,
    setRateTargetType,
    setSelectedPassenger,
    bookingsLoading,
    bookingsError,
    refetchBookings,
    setRating,
    rateTags,
    setComment,
    submitSuccessMessage,
    reportReasons,
    setReportReason,
  };
}
