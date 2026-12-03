import type { Booking, Trip } from '@/types';
import type { MapLocationSelection } from '@/features/location-picker/locationPickerModel';
import { getPickerCoordinate } from '@/features/location-picker/locationPickerModel';
import { routeUuid } from '@/features/trip-request/directDriverRequest';
import { getTripRequestCreateHref } from '@/utils/requestNavigation';

export function canRequestPublishedTrip(trip: Trip, isOwner: boolean, booking?: Booking | null) {
  return !isOwner && !trip.tripRequestId && !trip.isPrivate && !!routeUuid(trip.driverId) &&
    !['pending', 'accepted', 'boarding_uncertain'].includes(booking?.status ?? '');
}

function selection(location: Trip['departure']): MapLocationSelection | undefined {
  const point = location.hasCoordinates === false ? null : getPickerCoordinate(location.lat, location.lng);
  return point ? { ...point, title: location.name, address: location.address || location.name } : undefined;
}

/** Copy places, never a published seat price, an acceptance or an implicit departure time. */
export function publishedTripRequestHref(trip: Trip) {
  const vehicleType = trip.vehicle?.type ?? (trip.vehicleType === 'moto' ? 'motorcycle_2_wheels'
    : trip.vehicleType === 'tricycle' ? 'motorcycle_3_wheels' : 'car');
  return getTripRequestCreateHref({ entry: 'home', chooseSchedule: true, targetDriverId: trip.driverId, targetVehicleType: vehicleType,
    departure: trip.departure.name, arrival: trip.arrival.name,
    departureLocation: selection(trip.departure), arrivalLocation: selection(trip.arrival),
    departureReference: trip.departure.reference ?? undefined, arrivalReference: trip.arrival.reference ?? undefined });
}
