import type { TrackedLocation } from '@/store/slices/locationSlice';
import { bookingLocationSource, bookingPointLabel, bookingResolvedAddress } from '@/features/trip-detail/bookingLocationLabels';
import { requestReferenceMessage } from '@/features/trip-request/requestReference';
import { useTripBookingReferences } from './useTripBookingReferences';
import { useRouteLocationLabels } from '@/hooks/useRouteLocationLabels';
import { getRouteLocationCoordinates } from '@/utils/routeLocationLabels';
import { type MapLocationSelection } from '@/components/LocationPickerModal';
import type { Trip, TripPaymentMode } from '@/types';
import type { useIdentityCheck } from '@/hooks/useIdentityCheck';
import { normalizeTripMapCoordinate } from '@/utils/tripCoordinates';
import { useGuestRideAvailability } from '@/hooks/useGuestRideAvailability';
import { newGuestDraft, type GuestDraft } from '@/features/trip-request/guestPassenger';
import React, { useEffect, useMemo, useState } from 'react';

interface Params {
  bookingModalError?: string;
  bookingModalVisible: boolean;
  lastKnownLocation: TrackedLocation | null;
  trip: Trip | undefined;
  passengerOrigin: MapLocationSelection | null;
  passengerOriginManualAddress: string;
  passengerDestination: MapLocationSelection | null;
  passengerDestinationManualAddress: string;
  isIdentityVerified: boolean;
  checkIdentity: ReturnType<typeof useIdentityCheck>['checkIdentity'];
  setBookingSeats: React.Dispatch<React.SetStateAction<string>>;
  setBookingPaymentMode: React.Dispatch<React.SetStateAction<TripPaymentMode>>;
  setBookingModalError: React.Dispatch<React.SetStateAction<string>>;
  setPassengerOrigin: React.Dispatch<React.SetStateAction<MapLocationSelection | null>>;
  setPassengerOriginManualAddress: React.Dispatch<React.SetStateAction<string>>;
  setPassengerDestination: React.Dispatch<React.SetStateAction<MapLocationSelection | null>>;
  setPassengerDestinationManualAddress: React.Dispatch<React.SetStateAction<string>>;
  setShouldAutofillPassengerOrigin: React.Dispatch<React.SetStateAction<boolean>>;
  setBookingStep: React.Dispatch<React.SetStateAction<1 | 2 | 3>>;
  setBookingModalVisible: React.Dispatch<React.SetStateAction<boolean>>;
  viewerId?: string;
}

export function useTripBookingLocationForm({
  bookingModalError = '',
  bookingModalVisible,
  lastKnownLocation,
  trip,
  passengerOrigin,
  passengerOriginManualAddress,
  passengerDestination,
  passengerDestinationManualAddress,
  isIdentityVerified,
  checkIdentity,
  setBookingSeats,
  setBookingPaymentMode,
  setBookingModalError,
  setPassengerOrigin,
  setPassengerOriginManualAddress,
  setPassengerDestination,
  setPassengerDestinationManualAddress,
  setShouldAutofillPassengerOrigin,
  setBookingStep,
  setBookingModalVisible,
  viewerId,
}: Params) {
  const canInvite = useGuestRideAvailability(!!trip && !trip.tripRequestId && !trip.requiresPassengerKyc);
  const [guest, setGuest] = useState<GuestDraft | null>(null);
  useEffect(() => { setGuest(null); }, [trip?.id, viewerId]);
  const defaultPassengerOriginSelection = useMemo<MapLocationSelection | null>(() => {
    const coordinate = normalizeTripMapCoordinate(lastKnownLocation?.coords?.latitude, lastKnownLocation?.coords?.longitude);
    if (!coordinate) {
      return null;
    }
    const { latitude, longitude } = coordinate;
    return {
      title: 'Ma position actuelle',
      address: `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`,
      latitude,
      longitude,
    };
  }, [lastKnownLocation?.coords?.latitude, lastKnownLocation?.coords?.longitude]);
  const defaultPassengerDestinationSelection = useMemo<MapLocationSelection | null>(() => {
    const point = getRouteLocationCoordinates({ lat: trip?.arrival?.lat, lng: trip?.arrival?.lng,
      hasCoordinates: trip?.arrival?.hasCoordinates });
    const coordinate = point && normalizeTripMapCoordinate(point.lat, point.lng);
    if (!coordinate) {
      return null;
    }
    return {
      title: trip?.arrival?.name || trip?.arrival?.address || 'Destination',
      address:
        trip?.arrival?.address ||
        `${coordinate.latitude.toFixed(5)}, ${coordinate.longitude.toFixed(5)}`,
      latitude: coordinate.latitude,
      longitude: coordinate.longitude,
    };
  }, [trip?.arrival?.address, trip?.arrival?.lat, trip?.arrival?.lng, trip?.arrival?.name, trip?.arrival?.hasCoordinates]);
  const originSource = bookingLocationSource(passengerOrigin, passengerOriginManualAddress, trip?.departure);
  const destinationSource = bookingLocationSource(passengerDestination, passengerDestinationManualAddress, trip?.arrival);
  // Resolve the selected coordinates, not live GPS: a later location update must not move the pickup.
  const resolvedLabels = useRouteLocationLabels({ departure: originSource, arrival: destinationSource }, bookingModalVisible);
  const bookingLocationLabels = {
    origin: bookingPointLabel(originSource, resolvedLabels.departure),
    destination: bookingPointLabel(destinationSource, resolvedLabels.arrival),
  };
  const passengerOriginDisplay = bookingLocationLabels.origin.text;
  const bookingResolvedAddresses = {
    origin: bookingResolvedAddress(originSource, resolvedLabels.departure),
    destination: bookingResolvedAddress(destinationSource, resolvedLabels.arrival),
  };
  const bookingReferences = useTripBookingReferences({ trip, passengerOrigin, passengerOriginManualAddress,
    passengerDestination, passengerDestinationManualAddress, bookingResolvedAddresses });
  const originMissing = bookingReferences.origin.required && !bookingReferences.origin.value.trim();
  const destinationMissing = bookingReferences.destination.required && !bookingReferences.destination.value.trim();
  useEffect(() => {
    if (!bookingModalVisible) return;
    const obsolete = (error: string) => (!originMissing && error === requestReferenceMessage('departure')) ||
      (!destinationMissing && error === requestReferenceMessage('arrival'));
    if (obsolete(bookingModalError)) setBookingModalError(previous => obsolete(previous) ? '' : previous);
  }, [bookingModalVisible, bookingModalError, originMissing, destinationMissing, setBookingModalError]);
  const passengerDestinationDisplay = bookingLocationLabels.destination.text;
  function resetPickup(forGuest: boolean) {
    // Both guest entry points start at the published pickup, even if GPS arrives later.
    setShouldAutofillPassengerOrigin(!forGuest && !defaultPassengerOriginSelection);
    setPassengerOriginManualAddress('');
    const start = trip?.departure;
    const point = start && getRouteLocationCoordinates(start);
    setPassengerOrigin(!forGuest ? defaultPassengerOriginSelection : point ? {
      title: start?.name || start?.address || 'Départ du trajet',
      address: start?.address || start?.name || 'Départ du trajet',
      latitude: point.lat, longitude: point.lng,
    } : null);
  }
  function changeGuest(next: GuestDraft | null) {
    if (next && !canInvite) return;
    setBookingModalError('');
    setGuest(next);
    if (!!next === !!guest) return;
    bookingReferences.origin.onChangeText('');
    resetPickup(!!next);
  }
  const openBookingModal = (recipient: 'self' | 'guest' = 'self') => {
    const forGuest = recipient === 'guest';
    if (forGuest && !canInvite) return;
    if (trip?.requiresPassengerKyc && !isIdentityVerified) {
      checkIdentity('book');
      return;
    }

    setGuest(forGuest ? newGuestDraft() : null);
    bookingReferences.reset();
    setBookingSeats('1');
    setBookingPaymentMode('cash');
    setBookingModalError('');
    resetPickup(forGuest);
    setPassengerDestination(defaultPassengerDestinationSelection);
    setPassengerDestinationManualAddress('');
    setBookingStep(1);
    setBookingModalVisible(true);
    // GPS permission is optional and requested explicitly in the point picker.
  };

  return {
    canInvite, guest, changeGuest, clearGuest: () => setGuest(null),
    defaultPassengerOriginSelection,
    openBookingModal,
    passengerOriginDisplay,
    passengerDestinationDisplay,
    bookingLocationLabels,
    bookingResolvedAddresses,
    bookingReferences,
  };
}
