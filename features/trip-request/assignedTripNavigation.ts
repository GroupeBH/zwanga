import type { Booking, Trip, TripRequest } from '@/types';
import { getErrorStatus } from '@/utils/errorHelpers';

export function canUseCachedRequestLink(error: unknown): boolean {
  if (!error) return true;
  const status = getErrorStatus(error);
  return status === 'FETCH_ERROR' || status === 'TIMEOUT_ERROR' || status === 408 ||
    status === 429 || (typeof status === 'number' && status >= 500 && status < 600);
}

export function getAssignedPassengerTripId(
  requestId: string | undefined,
  request: TripRequest | undefined,
  userId: string | undefined,
  error?: unknown,
): string | null {
  if (!requestId || request?.id !== requestId || !userId ||
    request.passengerId !== userId || !canUseCachedRequestLink(error)) return null;
  // Expiring the request must not remove access to the real trip it created.
  return request.tripId || null;
}

export function hasAssignedTripStarted(tripId: string | null, trip: Trip | undefined): boolean {
  if (!tripId || trip?.id !== tripId) return false;
  return Boolean(trip.startedAt || trip.status === 'ongoing' || trip.status === 'completed' ||
    trip.interruptionRequest);
}

/** The dispatch deadline does not cancel a linked, verified passenger journey. */
export function hasOngoingAssignedPassengerTrip(request: TripRequest | undefined, trip: Trip | undefined,
  booking: Booking | null | undefined, userId: string | undefined): boolean {
  return Boolean(userId && request?.passengerId === userId && request.tripId &&
    request.tripId === trip?.id && trip.status === 'ongoing' && trip.driverId !== userId &&
    booking?.tripId === trip.id && booking.passengerId === userId && !booking.cancelledAt &&
    ['accepted', 'completed'].includes(booking.status));
}

export function getAssignedDriverTripId(requestId: string | undefined, request: TripRequest | undefined,
  userId: string | undefined, error?: unknown): string | null {
  if (!requestId || request?.id !== requestId || !userId || request.selectedDriverId !== userId ||
    request.status !== 'driver_selected' || !canUseCachedRequestLink(error)) return null;
  return request.tripId || null;
}
