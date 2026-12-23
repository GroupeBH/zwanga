import { getLocationText, getLocationCoordinatesObject } from '../../features/trip-detail/tripDetailModel';
import { bookingProposalError } from '@/features/trip-detail/bookingPriceProposal';
import { bookingReferenceContext, bookingReferenceError } from '@/features/trip-detail/bookingReferences';
import type { BookingResolvedAddresses } from '@/features/trip-detail/bookingLocationLabels';
import { missingRequestReference, requestReferenceMessage } from '@/features/trip-request/requestReference';
import { type MapLocationSelection } from '@/components/LocationPickerModal';
import { useDialog } from '@/components/ui/DialogProvider';
import { trackEvent } from '@/services/analytics';
import { getTokenSessionVersion } from '@/services/tokenSession';
import { offerTripLocationPermission } from '@/services/tripLocationPermission';
import { useCancelBookingMutation, useCreateBookingMutation } from '@/store/api/bookingApi';
import { useGetKycStatusQuery } from '@/store/api/userApi';
import type { Booking, Trip, TripPaymentMode } from '@/types';
import { getApiErrorMessage, isPassengerKycRequiredError, isExtraSeatsIdentityError } from '@/utils/errorHelpers';
import { getPassengerSeatValidation } from '@/utils/passengerSeats';
import { isPointOnRoute } from '@/utils/routeHelpers';
import { isCoordinateInKinshasaBounds, normalizeTripMapCoordinate } from '@/utils/tripCoordinates';
import React from 'react';
import { useLazyTripPaymentOptionsQuery } from '@/store/api/driverFinanceApi';

import { guestDetails, type GuestDraft } from '@/features/trip-request/guestPassenger';

interface Params {
  guest?: GuestDraft | null;
  clearGuest?: () => void;
  bookingResolvedAddresses?: BookingResolvedAddresses;
  passengerOriginReference?: string;
  passengerDestinationReference?: string;
  isBooking: boolean;
  trip: Trip | undefined;
  isValidatingDestination: boolean;
  bookingSeats: string;
  bookingProposedPrice?: string;
  setBookingProposedPrice?: (value: string) => void;
  isIdentityVerified: boolean;
  seatLimit: number;
  setBookingModalError: React.Dispatch<React.SetStateAction<string>>;
  setBookingStep: React.Dispatch<React.SetStateAction<1 | 2 | 3>>;
  passengerOriginManualAddress: string;
  passengerDestinationManualAddress: string;
  passengerOrigin: MapLocationSelection | null;
  passengerDestination: MapLocationSelection | null;
  setIsValidatingDestination: React.Dispatch<React.SetStateAction<boolean>>;
  resolveManualAddressSelection: (address: string, label: string) => Promise<MapLocationSelection | null>;
  setPassengerOrigin: React.Dispatch<React.SetStateAction<MapLocationSelection | null>>;
  setPassengerDestination: React.Dispatch<React.SetStateAction<MapLocationSelection | null>>;
  routeCoordinates: { latitude: number; longitude: number; }[] | null;
  createBooking: ReturnType<typeof useCreateBookingMutation>[0];
  estimatedTotal: number;
  bookingPaymentMode: TripPaymentMode;
  setBookingModalVisible: React.Dispatch<React.SetStateAction<boolean>>;
  setPassengerOriginManualAddress: React.Dispatch<React.SetStateAction<string>>;
  setPassengerDestinationManualAddress: React.Dispatch<React.SetStateAction<string>>;
  setShouldAutofillPassengerOrigin: React.Dispatch<React.SetStateAction<boolean>>;
  openBookingSuccessModal: (seats: number, forGuest: boolean) => void;
  refreshBookingLists: () => void;
  refetchKycStatus: ReturnType<typeof useGetKycStatusQuery>['refetch'];
  openPassengerIdentityVerification: (source?: "extra_seats" | "book" | "request") => void;
  activeBooking: Booking | null;
  cancelBookingMutation: ReturnType<typeof useCancelBookingMutation>[0];
  showDialog: ReturnType<typeof useDialog>['showDialog'];
}

export function useTripBookingSubmission({
  guest, clearGuest,
  bookingResolvedAddresses,
  passengerOriginReference,
  passengerDestinationReference,
  isBooking,
  trip,
  isValidatingDestination,
  bookingSeats,
  bookingProposedPrice = '',
  setBookingProposedPrice,
  isIdentityVerified,
  seatLimit,
  setBookingModalError,
  setBookingStep,
  passengerOriginManualAddress,
  passengerDestinationManualAddress,
  passengerOrigin,
  passengerDestination,
  setIsValidatingDestination,
  resolveManualAddressSelection,
  setPassengerOrigin,
  setPassengerDestination,
  routeCoordinates,
  createBooking,
  estimatedTotal,
  bookingPaymentMode,
  setBookingModalVisible,
  setPassengerOriginManualAddress,
  setPassengerDestinationManualAddress,
  setShouldAutofillPassengerOrigin,
  openBookingSuccessModal,
  refreshBookingLists,
  refetchKycStatus,
  openPassengerIdentityVerification,
  activeBooking,
  cancelBookingMutation,
  showDialog,
}: Params) {
  const [getPaymentOptions] = useLazyTripPaymentOptionsQuery();
  const confirming = React.useRef(false);
  const handleConfirmBooking = async () => {
    if (confirming.current || isBooking || !trip || isValidatingDestination) {
      return;
    }
    const { contact, error: guestError } = guestDetails(guest ?? null);
    if (guestError || (contact && trip.requiresPassengerKyc)) {
      setBookingModalError(guestError || 'Ce trajet exige un passager avec un compte vérifié.');
      return;
    }
    confirming.current = true;
    const permissionSession = getTokenSessionVersion();
    try {
    const seatsValue = Number(bookingSeats);
    const seatError = getPassengerSeatValidation(seatsValue, isIdentityVerified, seatLimit);
    if (seatError) {
      setBookingModalError(seatError.message);
      setBookingStep(1);
      return;
    }
    if (!Number.isSafeInteger(seatsValue) || seatsValue <= 0) {
      setBookingModalError('Veuillez indiquer un nombre de places valide.');
      return;
    }
    // Vérifier si le nombre de places dépasse les places disponibles
    if (seatsValue > seatLimit) {
      setBookingModalError(
        `Il reste seulement ${seatLimit} place${seatLimit > 1 ? 's' : ''} pour ce trajet.`,
      );
      return;
    }

    const proposalError = bookingProposalError(bookingProposedPrice, trip.price, seatsValue);
    if (proposalError) { setBookingModalError(proposalError); setBookingStep(1); return; }
    const originContext = bookingReferenceContext(trip, 'origin', passengerOrigin, passengerOriginManualAddress, bookingResolvedAddresses?.origin);
    const destinationContext = bookingReferenceContext(trip, 'destination', passengerDestination, passengerDestinationManualAddress, bookingResolvedAddresses?.destination);
    const originReference = (passengerOriginReference ?? originContext.inheritedReference).trim();
    const destinationReference = (passengerDestinationReference ?? destinationContext.inheritedReference).trim();
    const referenceError = bookingReferenceError(originContext, originReference, destinationContext, destinationReference);
    if (referenceError) { setBookingModalError(referenceError); setBookingStep(1); return; }
    if (estimatedTotal > 0) {
      try {
        const options = await getPaymentOptions({ tripId: trip.id, numberOfSeats: seatsValue }, false).unwrap();
        if (!options.availablePaymentModes.includes(bookingPaymentMode)) {
          setBookingModalError(options.availablePaymentModes.length === 0
            ? 'Aucun mode de paiement disponible. Réessayez ou choisissez un autre trajet.'
            : 'Choisissez une option dans « Mode de paiement ».');
          setBookingStep(1); return;
        }
      } catch {
        setBookingModalError('Impossible de vérifier les modes de paiement. Réessayez.'); return;
      }
    }
    setBookingModalError('');

    const manualPassengerOrigin = passengerOriginManualAddress.trim();
    const manualPassengerDestination = passengerDestinationManualAddress.trim();
    let resolvedPassengerOrigin = passengerOrigin;
    let resolvedPassengerDestination = passengerDestination;
    const shouldResolveManualPassengerPoints = Boolean(
      manualPassengerOrigin || manualPassengerDestination,
    );

    if (shouldResolveManualPassengerPoints) {
      setIsValidatingDestination(true);
    }

    if (manualPassengerOrigin) {
      const selection = await resolveManualAddressSelection(manualPassengerOrigin, 'passenger origin');
      if (!selection) {
        setIsValidatingDestination(false);
        setBookingModalError(
          'Impossible de localiser ce point de départ. Vérifiez le texte ou choisissez-le sur la carte.',
        );
        return;
      }
      // Keep the submitted manual label bound to its freshly resolved place metadata.
      resolvedPassengerOrigin = { ...selection, title: manualPassengerOrigin };
      setPassengerOrigin(resolvedPassengerOrigin);
    }

    if (manualPassengerDestination) {
      const selection = await resolveManualAddressSelection(
        manualPassengerDestination,
        'passenger destination',
      );
      if (!selection) {
        setIsValidatingDestination(false);
        setBookingModalError(
          "Impossible de localiser ce point d'arrivée. Vérifiez le texte ou choisissez-le sur la carte.",
        );
        return;
      }
      resolvedPassengerDestination = { ...selection, title: manualPassengerDestination };
      setPassengerDestination(resolvedPassengerDestination);
    }

    if (shouldResolveManualPassengerPoints) {
      setIsValidatingDestination(false);
    }

    // A provider may reveal that an unfamiliar typed name is only a locality.
    if (missingRequestReference(originContext.address, originReference, resolvedPassengerOrigin)) {
      setBookingModalError(requestReferenceMessage('departure')); setBookingStep(1); return;
    }
    if (missingRequestReference(destinationContext.address, destinationReference, resolvedPassengerDestination)) {
      setBookingModalError(requestReferenceMessage('arrival')); setBookingStep(1); return;
    }

    const tripDepartureCoordinate = normalizeTripMapCoordinate(
      trip.departure?.lat,
      trip.departure?.lng,
    );
    const tripArrivalCoordinate = normalizeTripMapCoordinate(trip.arrival?.lat, trip.arrival?.lng);
    const isTripInsideKinshasa = Boolean(
      tripDepartureCoordinate &&
        tripArrivalCoordinate &&
        isCoordinateInKinshasaBounds(tripDepartureCoordinate) &&
        isCoordinateInKinshasaBounds(tripArrivalCoordinate),
    );

    if (
      isTripInsideKinshasa &&
      resolvedPassengerOrigin &&
      !isCoordinateInKinshasaBounds(resolvedPassengerOrigin)
    ) {
      setBookingModalError(
        'Le point de prise en charge detecté est hors Kinshasa. Choisissez-le sur la carte ou precisez la commune.',
      );
      return;
    }

    if (
      isTripInsideKinshasa &&
      resolvedPassengerDestination &&
      !isCoordinateInKinshasaBounds(resolvedPassengerDestination)
    ) {
      setBookingModalError(
        "La destination detectée est hors Kinshasa. Choisissez-la sur la carte ou precisez la commune.",
      );
      return;
    }

    const passengerOriginText = resolvedPassengerOrigin && !manualPassengerOrigin
      ? originContext.address : getLocationText(resolvedPassengerOrigin, manualPassengerOrigin);
    const passengerDestinationText = resolvedPassengerDestination && !manualPassengerDestination
      ? destinationContext.address : getLocationText(resolvedPassengerDestination, manualPassengerDestination);
    const hasTripArrivalCoordinates = Boolean(tripArrivalCoordinate);
    const isDefaultTripArrivalDestination = Boolean(
      resolvedPassengerDestination &&
      hasTripArrivalCoordinates &&
      tripArrivalCoordinate &&
      Math.abs(resolvedPassengerDestination.latitude - tripArrivalCoordinate.latitude) < 0.000001 &&
      Math.abs(resolvedPassengerDestination.longitude - tripArrivalCoordinate.longitude) < 0.000001,
    );
    const hasCustomPassengerDestination = Boolean(
      (manualPassengerDestination || resolvedPassengerDestination) && !isDefaultTripArrivalDestination,
    );

    // Valider la destination seulement si le passager a choisi une destination personnalisée
    if (
      hasCustomPassengerDestination &&
      resolvedPassengerDestination &&
      routeCoordinates &&
      routeCoordinates.length >= 2
    ) {
      setIsValidatingDestination(true);
      setBookingModalError('');

      try {
        const destinationPoint = {
          latitude: resolvedPassengerDestination.latitude,
          longitude: resolvedPassengerDestination.longitude,
        };

        const isOnRoute = isPointOnRoute(destinationPoint, routeCoordinates, 5); // 5km de tolérance

        if (!isOnRoute) {
          setBookingModalError(
            'La destination sélectionnée n\'est pas sur le trajet. Veuillez choisir une destination située sur l\'itinéraire.',
          );
          setIsValidatingDestination(false);
          return;
        }
      } catch (error) {
        console.warn('Error validating destination:', error);
        setBookingModalError('Erreur lors de la validation de la destination. Veuillez réessayer.');
        setIsValidatingDestination(false);
        return;
      }

      setIsValidatingDestination(false);
    }

    try {
      const booking = await createBooking({
        ...(contact && { guestPassenger: contact }),
        tripId: trip.id,
        numberOfSeats: seatsValue,
        ...(bookingProposedPrice.trim() ? { proposedPricePerSeat: Number(bookingProposedPrice) } : {}),
        passengerOrigin: passengerOriginText || undefined,
        passengerOriginReference: originReference || undefined,
        passengerOriginCoordinates: getLocationCoordinatesObject(resolvedPassengerOrigin),
        passengerDestinationReference: destinationReference || undefined,
        passengerDestination: hasCustomPassengerDestination
          ? passengerDestinationText || undefined
          : undefined,
        passengerDestinationCoordinates: hasCustomPassengerDestination
          ? getLocationCoordinatesObject(resolvedPassengerDestination)
          : undefined,
        paymentMode: estimatedTotal > 0 ? bookingPaymentMode : undefined,
      }).unwrap();
      void trackEvent('booking_created', {
        trip_id: trip.id,
        booking_id: booking.id,
        seats: seatsValue,
        has_custom_destination: hasCustomPassengerDestination,
        has_custom_origin: Boolean(passengerOriginText || resolvedPassengerOrigin),
        payment_mode: estimatedTotal > 0 ? bookingPaymentMode : null,
      });
      setBookingModalVisible(false);
      setBookingProposedPrice?.('');
      setBookingModalError('');
      setPassengerOrigin(null);
      setPassengerOriginManualAddress('');
      setPassengerDestination(null);
      setPassengerDestinationManualAddress('');
      setShouldAutofillPassengerOrigin(false);
      setBookingStep(1);
      clearGuest?.();
      openBookingSuccessModal(seatsValue, booking.isGuestRide === true);
      refreshBookingLists();
      if (!contact && !booking.isGuestRide) offerTripLocationPermission('booking', booking.id, permissionSession);
    } catch (error: any) {
      if (isPassengerKycRequiredError(error)) {
        void refetchKycStatus();
        setBookingModalError(getApiErrorMessage(error, 'Vérifiez votre identité avant de continuer.'));
        openPassengerIdentityVerification(isExtraSeatsIdentityError(error) ? 'extra_seats' : 'book');
        return;
      }

      setBookingModalError(
        getApiErrorMessage(error, 'Impossible de créer la réservation pour le moment.'),
      );
    }
    } finally {
      confirming.current = false;
    }
  };

  const handleCancelBooking = async () => {
    if (!activeBooking) {
      return;
    }
    try {
      await cancelBookingMutation(activeBooking.id).unwrap();
      void trackEvent('booking_cancelled', {
        booking_id: activeBooking.id,
        trip_id: activeBooking.tripId,
        source_screen: 'trip_details',
      });
      showDialog({
        variant: 'success',
        title: 'Réservation annulée',
        message: 'Votre réservation a été annulée avec succès.',
      });
      refreshBookingLists();
    } catch (error: any) {
      showDialog({
        variant: 'danger',
        title: 'Erreur',
        message: getApiErrorMessage(error, 'Impossible d’annuler la réservation pour le moment.'),
      });
    }
  };

  const confirmCancelBooking = () => {
    if (!activeBooking) {
      return;
    }
    showDialog({
      variant: 'warning',
      title: 'Annuler la réservation',
      message: 'Souhaitez-vous vraiment annuler cette réservation ?',
      actions: [
        { label: 'Garder', variant: 'ghost' },
        { label: 'Oui, annuler', variant: 'primary', onPress: () => handleCancelBooking() },
      ],
    });
  };

  return {
    confirmCancelBooking,
    handleConfirmBooking,
  };
}
