import { useRideNotice } from '@/hooks/navigation/useRideNotice';
import { usePassengerRouteContext } from './usePassengerRouteContext';
import { usePassengerDriverLocationSync } from './usePassengerDriverLocationSync';
import { usePassengerNavigationTracking } from './usePassengerNavigationTracking';
import { usePassengerLocationSharing } from './usePassengerLocationSharing';
import { usePassengerArrivalDetection } from './usePassengerArrivalDetection';
import { usePassengerDriverCameraTracking } from './usePassengerDriverCameraTracking';
import { usePassengerNavigationData } from './usePassengerNavigationData';
import { usePassengerNavigationState } from './usePassengerNavigationState';
import { usePassengerTripDestinationNotice } from './usePassengerTripDestinationNotice';
import { usePassengerNavigationPresentation } from './usePassengerNavigationPresentation';
import { usePassengerNavigationRoute } from './usePassengerNavigationRoute';
import { usePassengerPickupEstimate } from './usePassengerPickupEstimate';
import { usePassengerNavigationCamera } from './usePassengerNavigationCamera';
import { usePassengerNavigationNotices } from './usePassengerNavigationNotices';
import { usePassengerNavigationCoordinates } from './usePassengerNavigationCoordinates';
import { usePassengerNavigationInterruption } from './usePassengerNavigationInterruption';
import { usePassengerNavigationTripActions } from './usePassengerNavigationTripActions';
import React, { useCallback } from 'react';
import type { MapMarker } from 'react-native-maps';
import { usePassengerEntryAnnouncement } from '@/hooks/notifications/useNavigationEntryAnnouncement';
import { usePassengerApproachAnnouncement } from '@/hooks/notifications/usePassengerApproachAnnouncement';



export function usePassengerNavigationController() {
  const data = usePassengerNavigationData();
  const remote = !!data.booking?.isGuestRide;
  const passengerActive = data.isScreenActive && !remote;
  const showNotice = useRideNotice(`passenger:${data.bookingId}`, passengerActive);

  const state = usePassengerNavigationState({
    bookingId: data.bookingId,
    isScreenActive: data.isScreenActive,
    isTripOngoing: data.isTripOngoing,
    insets: data.insets,
    router: data.router,
    isFocused: data.isFocused,
  });

  // Coordonnées importantes
  // Le point de récupération peut être personnalisé par le passager
  const coordinates = usePassengerNavigationCoordinates({
    trip: data.trip,
    booking: data.booking,
    bookingId: data.bookingId,
  });

  const context = usePassengerRouteContext({
    booking: data.booking,
    trip: data.trip,
    bookingId: data.bookingId,
    tripId: data.tripId,
    tripDepartureCoordinate: coordinates.tripDepartureCoordinate,
    tripArrivalCoordinate: coordinates.tripArrivalCoordinate,
    pickupCoordinate: coordinates.pickupCoordinate,
    dropoffCoordinate: coordinates.dropoffCoordinate,
    isTripOngoing: data.isTripOngoing,
    driverLocation: state.driverLocation,
    passengerLocation: state.passengerLocation,
  });

  const notices = usePassengerNavigationNotices({
    approachAnnouncements: !remote,
    isScreenActive: passengerActive,
    trip: data.trip,
    showNotice,
    isMountedRef: state.isMountedRef,
    hasPresentedArrivalModalRef: state.hasPresentedArrivalModalRef,
    refetchBooking: data.refetchBooking,
    hasPresentedNoShowNoticeRef: state.hasPresentedNoShowNoticeRef,
    setPickupNotice: state.setPickupNotice,
    setPickupNoticeCountdown: state.setPickupNoticeCountdown,
    showDialog: data.showDialog,
    hasPresentedBoardingUncertainNoticeRef: state.hasPresentedBoardingUncertainNoticeRef,
    passengerLocationSubscriptionRef: state.passengerLocationSubscriptionRef,
    bookingId: data.bookingId,
    navigateBackSafely: state.navigateBackSafely,
    booking: data.booking,
    presentedPickupNoticeKeysRef: state.presentedPickupNoticeKeysRef,
    highestPickupNoticePriorityRef: state.highestPickupNoticePriorityRef,
    hasDisplayedDriverNearNotificationRef: state.hasDisplayedDriverNearNotificationRef,
    hasPresentedBoardedNoticeRef: state.hasPresentedBoardedNoticeRef,
    hasPresentedDestinationApproachNoticeRef: state.hasPresentedDestinationApproachNoticeRef,
  });

  const destinationNotice = usePassengerTripDestinationNotice({
    isScreenActive: passengerActive,
    isMountedRef: state.isMountedRef,
    hasPresentedTripCompletedNoticeRef: state.hasPresentedTripCompletedNoticeRef,
    hasPresentedTripDestinationApproachNoticeRef: state.hasPresentedTripDestinationApproachNoticeRef,
    showDialog: showNotice,
    pickupNotice: state.pickupNotice,
    setPickupNoticeCountdown: state.setPickupNoticeCountdown,
    hasPresentedArrivalModalRef: state.hasPresentedArrivalModalRef,
    hasDisplayedDriverNearNotificationRef: state.hasDisplayedDriverNearNotificationRef,
    hasPresentedBoardedNoticeRef: state.hasPresentedBoardedNoticeRef,
    hasPresentedDestinationApproachNoticeRef: state.hasPresentedDestinationApproachNoticeRef,
    hasPresentedNoShowNoticeRef: state.hasPresentedNoShowNoticeRef,
    hasPresentedBoardingUncertainNoticeRef: state.hasPresentedBoardingUncertainNoticeRef,
    hasObservedPickupStateRef: state.hasObservedPickupStateRef,
    previousPickupStateRef: state.previousPickupStateRef,
    lastAcceptedDriverCoordinateRef: state.lastAcceptedDriverCoordinateRef,
    lastAcceptedDriverTimestampRef: state.lastAcceptedDriverTimestampRef,
    lastAcceptedPassengerCoordinateRef: state.lastAcceptedPassengerCoordinateRef,
    lastAcceptedPassengerTimestampRef: state.lastAcceptedPassengerTimestampRef,
    routeSignatureRef: state.routeSignatureRef,
    routeFetchedRef: state.routeFetchedRef,
    lastRouteFetchRef: state.lastRouteFetchRef,
    presentedPickupNoticeKeysRef: state.presentedPickupNoticeKeysRef,
    highestPickupNoticePriorityRef: state.highestPickupNoticePriorityRef,
    setPickupNotice: state.setPickupNotice,
    bookingId: data.bookingId,
    booking: data.booking,
    presentBoardedNotice: notices.presentBoardedNotice,
  });

  const { refreshTrackingMarker } = state;
  const handleTrackingMarkerReady = useCallback(
    (markerKey: string, markerRef: React.MutableRefObject<MapMarker | null>) => {
      refreshTrackingMarker(markerKey, () => markerRef.current);
    },
    [refreshTrackingMarker],
  );

  usePassengerDriverLocationSync({
    remote,
    trip: remote && !data.isTripOngoing ? undefined : data.trip,
    lastUpdate: state.lastUpdate,
    driverLocation: state.driverLocation,
    lastAcceptedDriverCoordinateRef: state.lastAcceptedDriverCoordinateRef,
    lastAcceptedDriverTimestampRef: state.lastAcceptedDriverTimestampRef,
    setDriverLocation: state.setDriverLocation,
    setLastUpdate: state.setLastUpdate,
    driverLocationSnapshot: remote && !data.isTripOngoing ? undefined : data.driverLocationSnapshot,
  });

  // Fonction pour récupérer la route
  const route = usePassengerNavigationRoute({
    isOnline: data.isOnline,
    isScreenActive: data.isScreenActive,
    routeOriginCoordinate: context.routeOriginCoordinate,
    activePassengerDestination: context.activePassengerDestination,
    isMountedRef: state.isMountedRef,
    isTripOngoing: data.isTripOngoing,
    driverLocation: state.driverLocation,
    hasPassengerPickedUp: context.hasPassengerPickedUp,
    setRouteCoordinates: state.setRouteCoordinates,
    setRouteInfo: state.setRouteInfo,
    routeFetchedRef: state.routeFetchedRef,
    lastRouteFetchRef: state.lastRouteFetchRef,
    beginRouteRequest: state.beginRouteRequest,
    passengerRouteSignature: context.passengerRouteSignature,
    setIsLoadingRoute: state.setIsLoadingRoute,
    getDirections: state.getDirections,
    routeCoordinates: state.routeCoordinates,
  });

  // Récupérer la route au chargement
  usePassengerNavigationTracking({
    remote,
    isScreenActive: data.isScreenActive,
    routeFetchedRef: state.routeFetchedRef,
    setIsLoadingRoute: state.setIsLoadingRoute,
    routeSignatureRef: state.routeSignatureRef,
    passengerRouteSignature: context.passengerRouteSignature,
    lastRouteFetchRef: state.lastRouteFetchRef,
    trip: data.trip,
    fetchRoute: route.fetchRoute,
    tripId: data.tripId,
    isTripOngoing: data.isTripOngoing,
    setIsSocketConnected: state.setIsSocketConnected,
    isMountedRef: state.isMountedRef,
    lastAcceptedDriverCoordinateRef: state.lastAcceptedDriverCoordinateRef,
    lastAcceptedDriverTimestampRef: state.lastAcceptedDriverTimestampRef,
    setDriverLocation: state.setDriverLocation,
    setLastUpdate: state.setLastUpdate,
    bookingId: data.bookingId,
    presentPickupNotice: notices.presentPickupNotice,
    presentBoardedNotice: notices.presentBoardedNotice,
    presentNoShowNotice: notices.presentNoShowNotice,
    presentBoardingUncertainNotice: notices.presentBoardingUncertainNotice,
    presentDestinationApproachNotice: notices.presentDestinationApproachNotice,
    presentArrivalModal: notices.presentArrivalModal,
    presentTripDestinationNotice: destinationNotice.presentTripDestinationNotice,
    refetchBooking: data.refetchBooking,
    refetchTrip: data.refetchTrip,
  });

  const locationSharing = usePassengerLocationSharing({
    booking: data.booking,
    isTripOngoing: data.isTripOngoing,
    passengerLocationSubscriptionRef: state.passengerLocationSubscriptionRef,
    isFocused: data.isFocused,
    isMountedRef: state.isMountedRef,
    isExitingRef: state.isExitingRef,
    isKinshasaTrip: coordinates.isKinshasaTrip,
    tripId: data.tripId,
    lastAcceptedPassengerCoordinateRef: state.lastAcceptedPassengerCoordinateRef,
    lastAcceptedPassengerTimestampRef: state.lastAcceptedPassengerTimestampRef,
    setPassengerLocation: state.setPassengerLocation,
    setRecoveryFix: state.setRecoveryFix,
    beginLocationRequest: state.beginLocationRequest,
    updatePassengerLocation: data.updatePassengerLocation,
    presentPickupNotice: notices.presentPickupNotice,
    presentBoardedNotice: notices.presentBoardedNotice,
    presentNoShowNotice: notices.presentNoShowNotice,
    presentBoardingUncertainNotice: notices.presentBoardingUncertainNotice,
    presentDestinationApproachNotice: notices.presentDestinationApproachNotice,
    presentArrivalModal: notices.presentArrivalModal,
    presentTripDestinationNotice: destinationNotice.presentTripDestinationNotice,
    refetchBooking: data.refetchBooking,
    refetchTrip: data.refetchTrip,
    showDialog: data.showDialog,
  });

  usePassengerArrivalDetection({
    passengerLocation: state.passengerLocation,
    dropoffCoordinate: coordinates.dropoffCoordinate,
    booking: data.booking,
    isTripOngoing: !remote && data.isTripOngoing,
    presentArrivalModal: notices.presentArrivalModal,
    presentNoShowNotice: notices.presentNoShowNotice,
    presentBoardingUncertainNotice: notices.presentBoardingUncertainNotice,
  });

  const driverCamera = usePassengerDriverCameraTracking({
    isScreenActive: passengerActive,
    driverLocation: state.driverLocation,
    routeCoordinates: state.routeCoordinates,
    booking: data.booking,
    tripId: data.tripId,
    isTripOngoing: data.isTripOngoing,
    passengerLocation: state.passengerLocation,
    pickupCoordinate: coordinates.pickupCoordinate,
    presentPickupNotice: notices.presentPickupNotice,
  });

  // Calculer la region de la carte
  const camera = usePassengerNavigationCamera({
    isScreenActive: data.isScreenActive,
    passengerLocation: state.passengerLocation,
    displayedDriverLocation: driverCamera.displayedDriverLocation,
    pickupCoordinate: coordinates.pickupCoordinate,
    dropoffCoordinate: coordinates.dropoffCoordinate,
    runMapCommand: state.runMapCommand,
    mapLayoutRef: state.mapLayoutRef,
    booking: data.booking,
    routeCoordinates: state.routeCoordinates,
    isMapExpanded: state.isMapExpanded,
    isNativeMapReady: state.isNativeMapReady,
    hasFitInitialMapRef: state.hasFitInitialMapRef,
  });

  const tripActions = usePassengerNavigationTripActions({
    tripId: data.tripId,
    createTripShareLink: data.createTripShareLink,
    booking: data.booking,
    trip: data.trip,
    showDialog: data.showDialog,
    cancelBooking: data.cancelBooking,
    passengerLocationSubscriptionRef: state.passengerLocationSubscriptionRef,
    setPickupNotice: state.setPickupNotice,
    setPickupNoticeCountdown: state.setPickupNoticeCountdown,
    refetchBooking: data.refetchBooking,
    refetchTrip: data.refetchTrip,
    navigateBackSafely: state.navigateBackSafely,
    isCancellingBooking: data.isCancellingBooking,
  });

  const interruption = usePassengerNavigationInterruption({
    cancellation: { passengerId: data.passengerId,
      enabled: data.isOnline && !data.offlineBooking && !data.offlineTrip && !data.isRequestingPassengerInterruption,
      cancel: data.cancelPassengerTripInterruption, commit: data.commitPassengerInterruptionCancellation },
    isScreenActive: passengerActive,
    booking: data.booking,
    trip: data.trip,
    requestPassengerTripInterruption: data.requestPassengerTripInterruption,
    passengerLocation: state.passengerLocation,
    refetchBooking: data.refetchBooking,
    refetchTrip: data.refetchTrip,
    showDialog: data.showDialog,
    isRequestingPassengerInterruption: data.isRequestingPassengerInterruption,
    tripId: data.tripId,
    confirmDriverTripInterruption: data.confirmDriverTripInterruption,
    commitDriverInterruptionResponse: data.commitDriverInterruptionResponse,
    rejectDriverTripInterruption: data.rejectDriverTripInterruption,
  });

  usePassengerApproachAnnouncement({
    userId: data.passengerId, trip: data.trip, booking: data.booking,
    isScreenActive: passengerActive && data.isOnline && !data.offlineBooking && !data.offlineTrip &&
      !interruption.canRespondToDriverInterruption && !interruption.pendingPassengerInterruptionRequest,
    locationSnapshot: data.driverLocationSnapshot,
  });
  usePassengerEntryAnnouncement(remote ? { ...data, isScreenActive: false } : data, interruption);
  // État du trajet pour le passager
  const presentation = usePassengerNavigationPresentation({
    routeAnalysis: driverCamera.routeAnalysis,
    booking: data.booking,
    trip: data.trip,
    pickupNotice: state.pickupNotice,
    displayedDriverLocation: driverCamera.displayedDriverLocation,
    routeCoordinates: state.routeCoordinates,
    passengerLocation: state.passengerLocation,
    pickupCoordinate: coordinates.pickupCoordinate,
    isPassengerOnboard: context.isPassengerOnboard,
    routeOriginCoordinate: context.routeOriginCoordinate,
    activePassengerDestination: context.activePassengerDestination,
    routeInfo: state.routeInfo,
    activeRouteSegment: state.activeRouteSegment,
    setActiveRouteSegment: state.setActiveRouteSegment,
  });

  const pickupEstimate = usePassengerPickupEstimate({
    booking: data.booking, trip: data.trip, isScreenActive: passengerActive,
    online: data.isOnline && !data.offlineBooking && !data.offlineTrip,
    hasDriverLocation: Boolean(state.driverLocation), locationTimestamp: state.lastUpdate?.getTime(),
    routeInfo: state.routeInfo, routeSignature: context.passengerRouteSignature,
    remainingDistanceMeters: presentation.remainingDistanceMeters,
    isRouteUsable: presentation.isRemainingRouteUsable,
    loading: state.isLoadingRoute, fetchRoute: route.fetchRoute,
  });

  return {
    locationSharing,
    pickupEstimate,
    data,
    state,
    camera,
    context,
    handleTrackingMarkerReady,
    driverCamera,
    coordinates,
    presentation,
    route,
    tripActions,
    interruption,
  };
}
