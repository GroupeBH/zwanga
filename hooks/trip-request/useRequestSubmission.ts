import { useGuestRideAvailability } from '@/hooks/useGuestRideAvailability';
import { guestDetails, type GuestDraft } from '@/features/trip-request/guestPassenger';
import { type AddressSectionStep } from '@/components/AddressSectionSlider';
import { missingRequestReference, requestReferenceMessage } from '@/features/trip-request/requestReference';
import { useDialog } from '@/components/ui/DialogProvider';
import { recoverRequest, type RequestAttempt } from '@/features/trip-request/recoverRequest';
import { getTokenSessionVersion } from '@/services/tokenSession';
import { resolveSharedRouteAddresses } from '@/services/sharedRouteAddresses';
import { offerTripLocationPermission } from '@/services/tripLocationPermission';
import { getLocationCoordinates, RequestFormStep } from '@/features/trip-request/requestFormModel';
import { trackEvent } from '@/services/analytics';
import {
  useCreateTripRequestMutation,
  useLazyGetMyTripRequestsQuery
} from '@/store/api/tripRequestApi';
import { getApiErrorMessage, isAmbiguousTransportError, isPassengerKycRequiredError, isExtraSeatsIdentityError } from '@/utils/errorHelpers';
import { useIdentityCheck } from '@/hooks/useIdentityCheck';
import { getPassengerSeatValidation } from '@/utils/passengerSeats';
import { requestVehicleSeatCapacity } from '@/features/trip-request/vehicleSelection';
import { getTripRequestDetailHref } from '@/utils/requestNavigation';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { useRequestDraft } from './useRequestDraft';
import type { useRequestSchedule } from './useRequestSchedule';
import type { LocationObject } from 'expo-location';
import { freshRecoveryPosition } from '@/features/destination-change/destinationRecoveryModel';
import { validateRequestRoute } from '@/features/trip-request/validateRequestRoute';

type Props = Pick<ReturnType<typeof useRequestDraft>, 'arrivalLocation' | 'departureLocation' | 'timePreset' | 'hasChosenDepartureTime' | 'setDepartureDateMin' | 'setFlexibilityMinutes' | 'description' | 'departureReference' | 'arrivalReference' | 'hasSpecifiedNumberOfSeats' | 'numberOfSeats' | 'selectedVehicleType' | 'selectedVehicleTypes' | 'requestPaymentMode'> & {
  destinationRecoveryId?: string;
  getCurrentLocation?: () => Promise<LocationObject | null>;
  departureAddress: string; arrivalAddress: string; hasDepartureAddress: boolean; hasArrivalAddress: boolean;
  canSubmitRequestDetails: boolean; budgetValue: number; selectedVehicleOptionUnavailable: boolean;
  targetDriver?: ReturnType<typeof useRequestDraft>['targetDriver'];
  setTargetDriver?: ReturnType<typeof useRequestDraft>['setTargetDriver'];
  getCurrentDepartureWindow: ReturnType<typeof useRequestSchedule>['getCurrentDepartureWindow'];
  setRequestFormStep: React.Dispatch<React.SetStateAction<RequestFormStep>>;
  setAddressSectionStep: React.Dispatch<React.SetStateAction<AddressSectionStep>>;
};

export function useRequestSubmission({
  destinationRecoveryId, getCurrentLocation,
  targetDriver,
  setTargetDriver,
  arrivalLocation,
  departureLocation,
  timePreset,
  hasChosenDepartureTime,
  setDepartureDateMin,
  setFlexibilityMinutes,
  description,
  departureReference,
  arrivalReference,
  hasSpecifiedNumberOfSeats,
  numberOfSeats,
  selectedVehicleType,
  selectedVehicleTypes = [selectedVehicleType],
  requestPaymentMode,
  departureAddress,
  arrivalAddress,
  hasDepartureAddress,
  hasArrivalAddress,
  canSubmitRequestDetails,
  budgetValue,
  selectedVehicleOptionUnavailable,
  getCurrentDepartureWindow,
  setRequestFormStep,
  setAddressSectionStep
}: Props) {
  const router = useRouter();
  const { showDialog } = useDialog();
  const { isIdentityVerified, checkIdentity, refreshKycStatus } = useIdentityCheck();
  const [draft, setDraft] = useState<GuestDraft | null>(null);
  const [guestTouched, setGuestTouched] = useState(false);
  const available = useGuestRideAvailability(!destinationRecoveryId);
  const guest = guestDetails(destinationRecoveryId ? null : draft);
  const createRequestInFlightRef = useRef(false);
  const pendingAttempt = useRef<RequestAttempt | null>(null);
  const confirmed = useRef(false);
  const leaving = useRef(false);
  const lifetime = useRef({ mounted: true, version: getTokenSessionVersion() });
  useEffect(() => {
    const scope = lifetime.current;
    scope.mounted = true;
    return () => { scope.mounted = false; };
  }, []);
  const current = () => lifetime.current.mounted && !leaving.current && lifetime.current.version === getTokenSessionVersion();
  const choiceFingerprint = JSON.stringify([destinationRecoveryId, targetDriver?.id, departureLocation, arrivalLocation,
    departureAddress, arrivalAddress, departureReference, arrivalReference, timePreset,
    timePreset === 'custom' ? getCurrentDepartureWindow() : null, selectedVehicleTypes,
    numberOfSeats, hasSpecifiedNumberOfSeats, budgetValue, requestPaymentMode, description, draft]);
  const latestChoice = useRef(choiceFingerprint); latestChoice.current = choiceFingerprint;

  const [createTripRequest, { isLoading: isCreating }] = useCreateTripRequestMutation();
  const [resolvingAddresses, setResolvingAddresses] = useState(false);

  const [getMyTripRequests] = useLazyGetMyTripRequestsQuery();

  const [createdRequestId, setCreatedRequestId] = useState<string | null>(null);

  const [submissionRecoveryMessage, setSubmissionRecoveryMessage] = useState<string | null>(null);

  const [requestSentWithoutDetail, setRequestSentWithoutDetail] = useState(false);

  const [submissionError, setSubmissionError] = useState<string | null>(null);

  const openCreatedRequest = (requestId: string) => {
    if (!current()) return;
    confirmed.current = true;
    pendingAttempt.current = null;
    setSubmissionRecoveryMessage(null);
    setRequestSentWithoutDetail(false);
    setCreatedRequestId(requestId);
    if (!guest.contact) offerTripLocationPermission('request', requestId, lifetime.current.version);
    leaving.current = true;
    router.replace(getTripRequestDetailHref(requestId));
  };

  const verifyPendingRequest = async () => {
    const attempt = pendingAttempt.current;
    if (!attempt || !current()) return;
    setRequestSentWithoutDetail(false);
    setSubmissionRecoveryMessage('Vérification de l’envoi…');
    const id = await recoverRequest(attempt, () => getMyTripRequests(undefined, false).unwrap(), current);
    if (!current()) return;
    setSubmissionRecoveryMessage(null);
    if (id) openCreatedRequest(id);
    else setRequestSentWithoutDetail(true);
  };

  const validateReferences = (departure = departureAddress, arrival = arrivalAddress) => {
    const target = missingRequestReference(departure, departureReference, departureLocation) ? 'departure'
      : missingRequestReference(arrival, arrivalReference, arrivalLocation) ? 'arrival' : null;
    if (!target) return true;
    setSubmissionError(requestReferenceMessage(target));
    setRequestFormStep('route');
    setAddressSectionStep(target);
    return false;
  };
  const handleCreateRequest = async (searchOthers = false) => {
    const requestedDriver = searchOthers === true ? null : targetDriver;
    if (!current() || createRequestInFlightRef.current || isCreating || confirmed.current) return;
    if (pendingAttempt.current) {
      createRequestInFlightRef.current = true;
      try { await verifyPendingRequest(); } finally { createRequestInFlightRef.current = false; }
      return;
    }
    setSubmissionError(null);
    setCreatedRequestId(null);
    setSubmissionRecoveryMessage(null);
    setRequestSentWithoutDetail(false);

    if (draft && !destinationRecoveryId && !available) {
      showDialog({ title: 'Invitation indisponible', message: 'Réessayez plus tard ou choisissez de voyager vous-même.', variant: 'warning' });
      return;
    }
    if (guest.error) {
      setGuestTouched(true);
      showDialog({ title: 'Passager invité', message: guest.error, variant: 'warning' });
      return;
    }
    let departureWindow = getCurrentDepartureWindow();
    if (timePreset !== 'custom') {
      setDepartureDateMin(departureWindow.min);
      setFlexibilityMinutes(departureWindow.flex);
    }
    if (!validateRequestRoute({
      hasDepartureAddress, hasArrivalAddress, departureLocation, arrivalLocation, hasChosenDepartureTime,
      departureWindow, validateReferences,
      focusAddress: target => { setRequestFormStep('route'); setAddressSectionStep(target); },
      warn: (title, message) => showDialog({ title, message, variant: 'warning' }),
    })) return;
    if (requestedDriver && !selectedVehicleTypes.includes(requestedDriver.vehicleType)) {
      setSubmissionError('Le type de véhicule a changé. Choisissez à nouveau votre conducteur ou les conducteurs proches.');
      return;
    }
    const seatError = getPassengerSeatValidation(
      hasSpecifiedNumberOfSeats ? numberOfSeats : 1,
      isIdentityVerified,
      requestVehicleSeatCapacity(selectedVehicleTypes),
    );
    if (seatError) {
      if (seatError.reason === 'identity') checkIdentity('extra_seats');
      else showDialog({ title: 'Nombre de places invalide', message: seatError.message, variant: 'warning' });
      return;
    }
    // Snapshot the amount actually displayed, including an untouched recommendation.
    const confirmedPricePerSeat = budgetValue;
    if (!Number.isFinite(confirmedPricePerSeat) || confirmedPricePerSeat <= 0) {
      showDialog({
        title: 'Budget invalide',
        message: "Indiquez le montant que vous avez prévu pour la course avant d'envoyer la commande.",
        variant: 'warning',
      });
      return;
    }
    if (selectedVehicleOptionUnavailable) {
      showDialog({
        title: 'Véhicule requis',
        message: 'Ce type de véhicule ne peut pas prendre le nombre de places demandé. Choisissez un autre type de véhicule.',
        variant: 'warning',
      });
      return;
    }
    if (!canSubmitRequestDetails) {
      showDialog({
        title: 'Budget requis',
        message: "Le tarif automatique n'est pas disponible pour le moment. Fixez votre budget pour le trajet, puis envoyez la commande.",
        variant: 'warning',
      });
      return;
    }
    createRequestInFlightRef.current = true;
    const submissionStartedAt = Date.now();
    pendingAttempt.current = { startedAt: submissionStartedAt, isGuestRide: !!guest.contact,
      targetDriverId: requestedDriver?.id,
      departure: departureAddress.trim().toLowerCase(), arrival: arrivalAddress.trim().toLowerCase(),
      departureDateMin: departureWindow.min.toISOString(), departureDateMax: departureWindow.max.toISOString(),
      seats: hasSpecifiedNumberOfSeats ? numberOfSeats : 1, price: confirmedPricePerSeat, vehicleType: selectedVehicleType, vehicleTypes: [...selectedVehicleTypes] };

    try {
      setResolvingAddresses(true);
      const shared = await resolveSharedRouteAddresses(
        { text: departureAddress, point: departureLocation }, { text: arrivalAddress, point: arrivalLocation });
      if (!current()) return;
      setResolvingAddresses(false);
      if (!validateReferences(shared.departureAddress, shared.arrivalAddress)) {
        // Nothing was sent: a missing reference must never enter uncertain-send recovery.
        pendingAttempt.current = null;
        return;
      }
      // Recovery must compare the exact labels sent, not a local GPS shortcut.
      pendingAttempt.current!.departure = shared.departureAddress.trim().toLowerCase();
      pendingAttempt.current!.arrival = shared.arrivalAddress.trim().toLowerCase();
      const departureCoordinates = getLocationCoordinates(departureLocation);
      const arrivalCoordinates = getLocationCoordinates(arrivalLocation);
      let pickupObservedAt: string | undefined;
      if (destinationRecoveryId) {
        if (timePreset !== 'now' || requestedDriver) throw new Error('Pour cette reprise, choisissez Maintenant et recherchez un autre conducteur sans le cibler.');
        const position = freshRecoveryPosition(await getCurrentLocation?.() ?? null);
        if (!current()) return;
        // A stale manual pickup must not silently replace where the passenger is now.
        if (!departureCoordinates || Math.hypot(
          (departureCoordinates[0] - position.coordinates.longitude) * Math.cos(position.coordinates.latitude * Math.PI / 180),
          departureCoordinates[1] - position.coordinates.latitude) * 111_195 > 100)
          throw new Error('Vous avez changé de position. Actualisez le départ avec Ma position avant de commander.');
        departureCoordinates[0] = position.coordinates.longitude;
        departureCoordinates[1] = position.coordinates.latitude;
        pickupObservedAt = position.observedAt;
        departureWindow = getCurrentDepartureWindow();
        pendingAttempt.current!.departureDateMin = departureWindow.min.toISOString();
        pendingAttempt.current!.departureDateMax = departureWindow.max.toISOString();
      }
      const requestNotes = description.trim();
      const createdRequest = await createTripRequest({
        ...(guest.contact ? { guestPassenger: guest.contact } : {}),
        ...(destinationRecoveryId ? { destinationRecoveryId, pickupObservedAt } : {}),
        ...(requestedDriver ? { targetDriverId: requestedDriver.id } : {}),
        departureLocation: shared.departureAddress,
        departureReference: departureReference.trim() || undefined,
        departureCoordinates,
        arrivalLocation: shared.arrivalAddress,
        arrivalReference: arrivalReference.trim() || undefined,
        arrivalCoordinates,
        departureDateMin: departureWindow.min.toISOString(),
        departureDateMax: departureWindow.max.toISOString(),
        // Send the passenger's intent, not a possibly missing/stale feature-status read.
        // The server owns activation; scheduled orders retain their normal acceptance flow.
        immediateDispatch: timePreset === 'now',
        ...(hasSpecifiedNumberOfSeats ? { numberOfSeats } : {}),
        vehicleType: selectedVehicleType,
        vehicleTypes: [...selectedVehicleTypes],
        maxPricePerSeat: confirmedPricePerSeat,
        paymentMode: requestPaymentMode,
        description: requestNotes || undefined,
      }).unwrap();
      void trackEvent('trip_request_created', {
        seats: numberOfSeats,
        seat_count_specified: hasSpecifiedNumberOfSeats,
        vehicle_type: selectedVehicleType,
        max_price_per_seat: confirmedPricePerSeat,
        payment_mode: requestPaymentMode,
        has_description: Boolean(description.trim()),
        flexibility_minutes: departureWindow.flex,
      });
      if (!current()) return;
      if (createdRequest?.id) openCreatedRequest(String(createdRequest.id));
      else await verifyPendingRequest();
    } catch (error: any) {
      if (!current()) return;
      if (requestedDriver && error?.status === 400 && error?.data?.code === 'TARGET_DRIVER_UNAVAILABLE') {
        pendingAttempt.current = null;
        setSubmissionError('Ce conducteur est indisponible. Modifiez l’heure ou cherchez d’autres conducteurs.');
        let answered = false;
        showDialog({ title: 'Chercher d’autres conducteurs ?',
          message: 'Ce conducteur n’est pas disponible pour cette demande. Garder les mêmes adresses et le même budget ?',
          actions: [{ label: 'Non, modifier l’heure', variant: 'secondary' },
            { label: 'Oui, chercher', onPress: () => {
              if (answered || !current() || latestChoice.current !== choiceFingerprint) return;
              answered = true;
              setTargetDriver?.(null);
              return handleCreateRequest(true);
            } }],
        });
      } else if (isPassengerKycRequiredError(error)) {
        pendingAttempt.current = null;
        refreshKycStatus();
        checkIdentity(isExtraSeatsIdentityError(error) ? 'extra_seats' : 'request', { force: true });
        setSubmissionError(getApiErrorMessage(error, 'Vérifiez votre identité avant de continuer.'));
      } else if (isAmbiguousTransportError(error)) {
        await verifyPendingRequest();
      } else {
        pendingAttempt.current = null;
        setSubmissionError(
          getApiErrorMessage(
            error,
            'Impossible de créer la commande pour le moment. Vérifiez les informations puis réessayez.',
          ),
        );
      }
    } finally {
      createRequestInFlightRef.current = false;
      if (current()) setResolvingAddresses(false);
    }
  };

  const isRequestSuccessVisible = Boolean(
    !leaving.current && (createdRequestId || submissionRecoveryMessage || requestSentWithoutDetail),
  );

  const isResolvingSentRequest = Boolean(
    submissionRecoveryMessage && !createdRequestId && !requestSentWithoutDetail,
  );

  const requestSuccessDetailLabel = createdRequestId
    ? 'Voir la commande'
    : 'Vérifier à nouveau';

  const requestSuccessText = isResolvingSentRequest
    ? 'Recherche de la commande…'
    : createdRequestId
      ? 'Suivez les réponses dans vos commandes.'
      : 'Connexion interrompue. Vérifiez l’envoi avant de recommencer.';

  const goToRequestSuccessDetail = () => {
    if (!current()) return;
    if (createdRequestId) {
      leaving.current = true;
      router.replace(getTripRequestDetailHref(createdRequestId));
      return;
    }
    void handleCreateRequest();
  };

  const goHomeAfterRequestSuccess = () => {
    if (!current() || createRequestInFlightRef.current) return;
    leaving.current = true;
    router.replace(createdRequestId ? '/(tabs)' : '/my-requests');
  };
  return {
    traveller: { draft, available, error: guestTouched ? guest.error : undefined, change: (next: GuestDraft | null) => {
      if (!current() || createRequestInFlightRef.current || pendingAttempt.current || confirmed.current) return;
      if (next && !available) return;
      if (!next) setGuestTouched(false);
      setDraft(next);
    } },
    createdRequestId,
    submissionRecoveryMessage,
    submissionError,
    isCreating: isCreating || resolvingAddresses,
    handleCreateRequest,
    isRequestSuccessVisible,
    isResolvingSentRequest,
    requestSuccessDetailLabel,
    requestSuccessText,
    goToRequestSuccessDetail,
    goHomeAfterRequestSuccess
  };
}
