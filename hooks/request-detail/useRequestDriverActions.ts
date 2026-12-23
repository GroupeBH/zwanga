import { requestVehicleLabel } from '@/features/trip-request/vehicleSelection';
import { getLocationCoordinates } from '../../features/request-detail/requestLocation';
import { MapLocationSelection } from '@/components/LocationPickerModal';
import { useDialog } from '@/components/ui/DialogProvider';
import { hasTripRequestExpired, isRequestUnassigned } from '@/features/trip-request/requestExpiration';
import { useTripStartTransition } from '@/hooks/navigation/useTripStartTransition';
import { useStartTripMutation } from '@/store/api/tripApi';
import {
  useAcceptTripRequestMutation,
  useStartTripFromRequestMutation,
} from '@/store/api/tripRequestApi';
import type { Trip, TripRequest, TripRequestVehicleType, Vehicle } from '@/types';
import {
  createBecomeDriverAction,
  createSubscribeToZwangaProAction,
  getApiErrorMessage,
  isDailyPublicationLimitError,
  isDriverRequiredError,
  isPassengerKycRequiredError,
} from '@/utils/errorHelpers';
import React from 'react';
import type { Router } from 'expo-router';
import type { DisplayRefetch } from '@/hooks/useDisplayReads';
import { acknowledgeRideAlerts } from '@/services/rideAlertSession';
import { reportNearbyRequestRefusal } from '@/services/nearbyRequestRefusal';
import { driverScheduleConflictDialog, schedulePreview } from '@/features/request-detail/scheduleConflict';
import { pendingDriverOffer } from '@/features/request-detail/counterOfferPolicy';
import { useProposeCounterOfferMutation } from '@/store/api/counterOfferApi';
import { useScheduleConflictReturn } from './useScheduleConflictReturn';

interface Params {
  userId?: string;
  assignedTrip?: Trip;
  tripRequest: TripRequest | undefined;
  id: string | undefined;
  showDialog: ReturnType<typeof useDialog>['showDialog'];
  startTripFromRequest: ReturnType<typeof useStartTripFromRequestMutation>[0];
  refetch: DisplayRefetch<TripRequest>;
  router: Router;
  directAcceptDepartureDate: Date | null;
  canAcceptRequest: boolean;
  setShowDirectAcceptModal: React.Dispatch<React.SetStateAction<boolean>>;
  compatibleActiveVehicles: Vehicle[];
  requestedVehicleType: TripRequestVehicleType;
  directAcceptVehicle: Vehicle | null;
  directAcceptRequiresPassengerKyc: boolean;
  directAcceptDepartureLocation: MapLocationSelection | null;
  directAcceptArrivalLocation: MapLocationSelection | null;
  directAcceptDepartureReference: string;
  directAcceptArrivalReference: string;
  acceptTripRequest: ReturnType<typeof useAcceptTripRequestMutation>[0];
  startTrip: ReturnType<typeof useStartTripMutation>[0];
  setAreDirectOptionsExpanded: React.Dispatch<React.SetStateAction<boolean>>;
  isCurrentDriverAssigned: boolean;
  showDirectAcceptModal: boolean;
}

export function useRequestDriverActions({
  userId,
  assignedTrip,
  tripRequest,
  id,
  showDialog,
  startTripFromRequest,
  refetch,
  router,
  directAcceptDepartureDate,
  canAcceptRequest,
  setShowDirectAcceptModal,
  compatibleActiveVehicles,
  requestedVehicleType,
  directAcceptVehicle,
  directAcceptRequiresPassengerKyc,
  directAcceptDepartureLocation,
  directAcceptArrivalLocation,
  directAcceptDepartureReference,
  directAcceptArrivalReference,
  acceptTripRequest,
  startTrip,
  setAreDirectOptionsExpanded,
  isCurrentDriverAssigned,
  showDirectAcceptModal,
}: Params) {
  const [proposeConditionalOffer, conditionalOfferState] = useProposeCounterOfferMutation();
  const transition = useTripStartTransition(`${userId ?? ''}:${id ?? ''}`, router, showDirectAcceptModal);
  const conflictReturn = useScheduleConflictReturn(userId, id,
    transition.isCurrent() && tripRequest?.passengerId !== userId, router);
  const accepted = React.useRef(false);
  const [isDecliningTripRequest, setIsDecliningTripRequest] = React.useState(false);
  const actionScope = React.useMemo(() => ({ mounted: true, openingConflict: false, id, userId }), [id, userId]);
  const active = transition.isCurrent();
  React.useEffect(() => {
    if (!active) actionScope.openingConflict = false;
  }, [actionScope, active]);
  const latestRequest = React.useRef(tripRequest);
  latestRequest.current = tripRequest;
  React.useEffect(() => {
    actionScope.mounted = true; accepted.current = false; setIsDecliningTripRequest(false);
    return () => { actionScope.mounted = false; };
  }, [actionScope]);
  const handleDeclineTripRequest = async () => {
    if (accepted.current || !userId || !tripRequest || tripRequest.passengerId === userId ||
      latestRequest.current?.id !== tripRequest.id || !isRequestUnassigned(latestRequest.current) ||
      hasTripRequestExpired(latestRequest.current) || !transition.begin()) return;
    const withdrawing = Boolean(pendingDriverOffer(tripRequest, userId));
    setIsDecliningTripRequest(true);
    try {
      // The request stays available to other drivers. Do not pretend an offline refusal succeeded.
      await reportNearbyRequestRefusal(userId, tripRequest.id);
      if (!transition.isCurrent()) return;
      accepted.current = true;
      acknowledgeRideAlerts(alert => alert.recipientId === userId &&
        ((alert.kind === 'nearby' && alert.id === tripRequest.id) || (alert.kind === 'dispatch' && alert.data.tripRequestId === tripRequest.id)));
      void import('@/services/driverNotifications').then(service => service.dismissDriverDecision(userId, 'nearby', tripRequest.id)).catch(() => {});
      if (conflictReturn.returnToRequest) conflictReturn.returnToRequest();
      else router.replace('/(tabs)');
    } catch (error) {
      if (transition.isCurrent()) showDialog({ title: withdrawing ? 'Retrait non confirmé' : 'Refus non enregistré',
        message: getApiErrorMessage(error, 'Vérifiez votre connexion puis réessayez.'), variant: 'warning' });
    } finally {
      if (actionScope.mounted) setIsDecliningTripRequest(false);
      transition.finish();
    }
  };
  const showScheduleConflict = (error: unknown) => {
    const conflict = driverScheduleConflictDialog(error, userId, href => {
      if (transition.isCurrent()) router.push(href);
    }, id ? { requestId: id, refuse: tripRequest && isRequestUnassigned(tripRequest)
      ? handleDeclineTripRequest : undefined } : undefined);
    if (conflict) showDialog(conflict);
    return Boolean(conflict);
  };
  const handleGoPickup = async () => {
    if (!assignedTrip || !userId || assignedTrip.driverId !== userId || assignedTrip.id !== tripRequest?.tripId ||
      !['upcoming', 'ongoing'].includes(assignedTrip.status) || !transition.begin()) return;
    try {
      const trip = assignedTrip.status === 'ongoing' ? assignedTrip : await startTrip(assignedTrip.id).unwrap();
      transition.openNavigation(trip);
    } catch (error) {
      if (transition.isCurrent()) showDialog({ title: 'Départ non confirmé',
        message: getApiErrorMessage(error, 'Impossible de démarrer. Réessayez ou ouvrez la gestion de la course.'), variant: 'warning' });
    } finally { transition.finish(); }
  };
  const handleStartTripFromRequest = async () => {
    if (!tripRequest || !id || !transition.begin()) return;
    try {
      const result = await startTripFromRequest(id).unwrap();
      transition.openNavigation(result.trip);
    } catch (error: any) {
      if (!transition.isCurrent()) return;
      if (showScheduleConflict(error)) return;
      const isQuotaError = isDailyPublicationLimitError(error);
      showDialog({
        title: isQuotaError ? 'Abonnement conducteur requis' : 'Erreur',
        actions: isQuotaError
          ? [
              { label: 'Plus tard', variant: 'ghost' },
              createSubscribeToZwangaProAction(router),
            ]
          : undefined,
        message: getApiErrorMessage(error, 'Impossible de démarrer le trajet.'),
        variant: 'danger',
      });
    } finally {
      transition.finish();
    }
  };

  const handleDirectAcceptTripRequest = async (startImmediately: boolean, stayOnRequest = false) => {
    if (accepted.current || !tripRequest || !id || !directAcceptDepartureDate || !transition.isCurrent()) return;
    if (!canAcceptRequest || hasTripRequestExpired(tripRequest)) {
      setShowDirectAcceptModal(false);
      showDialog({
        title: 'Commande indisponible',
        message: "Cette commande n'est plus disponible. Consultez les autres commandes de trajet.",
        variant: 'info',
      });
      return;
    }
    if (compatibleActiveVehicles.length === 0) {
      setShowDirectAcceptModal(false);
      showDialog({
        title: 'Véhicule non disponible',
        message: `Cette commande nécessite le type ${requestVehicleLabel(tripRequest)}. Aucun de vos véhicules actifs ne correspond pour le moment.`,
        variant: 'warning',
        actions: [{ label: 'Fermer', variant: 'ghost' }],
      });
      return;
    }
    if (!directAcceptVehicle) {
      showDialog({
        title: 'Choisissez un véhicule',
        message: 'Sélectionnez le véhicule que vous utiliserez pour transporter le passager.',
        variant: 'warning',
      });
      return;
    }

    const payload: {
      vehicleId: string;
      departureDate?: string;
      departureReference?: string;
      departureCoordinates?: [number, number];
      arrivalReference?: string;
      arrivalCoordinates?: [number, number];
      requiresPassengerKyc?: boolean;
    } = {
      vehicleId: directAcceptVehicle.id,
      departureDate: directAcceptDepartureDate.toISOString(),
      requiresPassengerKyc: directAcceptRequiresPassengerKyc,
    };

    const directDepartureCoordinates = getLocationCoordinates(directAcceptDepartureLocation);
    const directArrivalCoordinates = getLocationCoordinates(directAcceptArrivalLocation);
    if (directAcceptDepartureReference.trim()) {
      payload.departureReference = directAcceptDepartureReference.trim();
    }
    if (directDepartureCoordinates) {
      payload.departureCoordinates = directDepartureCoordinates;
    }
    if (directAcceptArrivalReference.trim()) {
      payload.arrivalReference = directAcceptArrivalReference.trim();
    }
    if (directArrivalCoordinates) {
      payload.arrivalCoordinates = directArrivalCoordinates;
    }

    if (!transition.begin()) return;
    try {
      if (directAcceptRequiresPassengerKyc) {
        const price = Number(tripRequest.maxPricePerSeat);
        if (!Number.isSafeInteger(price) || price <= 0 || price > 1000000) {
          showDialog({ title: 'Prix à préciser', variant: 'info',
            message: 'Utilisez « Proposer un autre prix » pour envoyer une proposition avec cette condition de vérification.' });
          return;
        }
        await proposeConditionalOffer({ requestId: id, ...payload, pricePerSeat: price }).unwrap();
        if (!transition.isCurrent()) return;
        accepted.current = true;
        setShowDirectAcceptModal(false);
        acknowledgeRideAlerts(alert => alert.recipientId === userId &&
          ((alert.kind === 'nearby' && alert.id === id) || (alert.kind === 'dispatch' && alert.data.tripRequestId === id)));
        void refetch();
        // This is not an assignment: never start a trip or navigate to a created booking.
        return;
      }
      const result = await acceptTripRequest({
        tripRequestId: id,
        payload,
      }).unwrap();
      if (!transition.isCurrent()) return;
      accepted.current = true;
      if (transition.isCurrent()) setShowDirectAcceptModal(false);

      if (startImmediately) {
        try {
          const startedTrip = await startTrip(result.trip.id).unwrap();
          transition.openNavigation(startedTrip);
        } catch (startError: any) {
          if (!transition.isCurrent()) return;
          const startErrorMessage = getApiErrorMessage(
            startError,
            'La commande est accept\u00E9e, mais le trajet n\u2019a pas pu d\u00E9marrer tout de suite.',
          );

          showDialog({
            title: 'Commande accept\u00E9e',
            message: `${startErrorMessage} Vous pouvez ouvrir le trajet pour le lancer depuis son \u00E9cran de gestion.`,
            variant: 'warning',
            actions: [
              {
                label: 'Ouvrir le trajet',
                variant: 'primary',
                onPress: () => {
                  refetch();
                  router.push(`/trip/manage/${result.trip.id}`);
                },
              },
              {
                label: 'Rester ici',
                variant: 'ghost',
                onPress: () => refetch(),
              },
            ],
          });
        }

        return;
      }

      // The shared contact invitation replaces the redundant success dialog.
      if (stayOnRequest) { void refetch(); }
      else transition.openManagement(result.trip);
    } catch (error: any) {
      if (!transition.isCurrent()) return;
      setShowDirectAcceptModal(false);
      if (showScheduleConflict(error)) return;
      const resolvedMessage = getApiErrorMessage(
        error,
        'Impossible d\u2019accepter cette commande pour le moment.',
      );
      const isQuotaError = isDailyPublicationLimitError(error);
      const isDriverError = isDriverRequiredError(error);
      const isPassengerKycError = isPassengerKycRequiredError(error);

      showDialog({
        title: isQuotaError
          ? 'Abonnement conducteur requis'
          : isPassengerKycError
            ? 'Identité du passager à vérifier'
            : 'Erreur',
        message: isPassengerKycError
          ? "L'identité de ce passager n'est pas encore vérifiée. Acceptez sans cette exigence, ou demandez-lui de terminer sa vérification avant de continuer."
          : resolvedMessage,
        variant: isQuotaError || isPassengerKycError ? 'warning' : 'danger',
        actions: isQuotaError
          ? [
              { label: 'Plus tard', variant: 'ghost' },
              createSubscribeToZwangaProAction(router),
            ]
          : isPassengerKycError
          ? [{ label: 'Fermer', variant: 'ghost' }]
          : isDriverError
          ? [
              { label: 'Fermer', variant: 'ghost' },
              createBecomeDriverAction(router),
            ]
          : undefined,
      });
    } finally {
      transition.finish();
    }
  };

  const handleOpenDirectAcceptModal = () => {
    if (!tripRequest || !directAcceptDepartureDate) return;
    if (!canAcceptRequest || hasTripRequestExpired(tripRequest)) return;
    if (compatibleActiveVehicles.length === 0) {
      showDialog({
        title: 'Véhicule non disponible',
        message: `Cette commande nécessite le type ${requestVehicleLabel(tripRequest)}. Aucun de vos véhicules actifs ne correspond pour le moment.`,
        variant: 'warning',
        actions: [{ label: 'Fermer', variant: 'ghost' }],
      });
      return;
    }
    setAreDirectOptionsExpanded(false);
    setShowDirectAcceptModal(true);
  };

  const handleViewTrip = (tripId: string) => {
    if (!tripId) return;
    if (isCurrentDriverAssigned && conflictReturn.returnToRequest) {
      router.push({ pathname: '/trip/manage/[id]', params: { id: tripId, ...conflictReturn.params } });
      return;
    }
    const targetRoute = isCurrentDriverAssigned ? `/trip/manage/${tripId}` as const : `/trip/${tripId}` as const;
    router.push(targetRoute);
  };

  return {
    scheduleConflict: !conflictReturn.returnToRequest && tripRequest?.driverScheduleConflict
      ? schedulePreview(tripRequest.driverScheduleConflict, userId, tripRequest.id) : undefined,
    openScheduleConflict: (action: 'edit' | 'manage') => {
      const current = latestRequest.current;
      if (!transition.isCurrent() || !current || current.id !== id || !isRequestUnassigned(current) ||
          current.passengerId === userId || hasTripRequestExpired(current)) return;
      const preview = schedulePreview(current.driverScheduleConflict, userId, id);
      const target = preview?.[action];
      if (!target || target.params.id !== tripRequest?.driverScheduleConflict?.id || actionScope.openingConflict ||
          current.driverScheduleConflict?.status !== tripRequest?.driverScheduleConflict?.status) return;
      actionScope.openingConflict = true;
      try { router.push(target); } catch (error) { actionScope.openingConflict = false; throw error; }
    },
    returnToConflictRequest: conflictReturn.returnToRequest,
    isProposingConditionalOffer: conditionalOfferState.isLoading,
    handleGoPickup,
    handleDeclineTripRequest,
    isDecliningTripRequest,
    onDirectAcceptModalDismiss: transition.onModalDismiss,
    handleViewTrip,
    handleStartTripFromRequest,
    handleOpenDirectAcceptModal,
    handleDirectAcceptTripRequest,
  };
}
