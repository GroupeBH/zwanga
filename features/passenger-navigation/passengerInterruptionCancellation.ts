import type { Booking } from '@/types';

/** A booking response may omit closed requests, but must never acknowledge a pending one. */
export function isPassengerInterruptionCancellationResponse(response: Booking, source: Booking): boolean {
  const requestId = source.interruptionRequest?.id;
  const next = response?.interruptionRequest;
  return Boolean(requestId && response?.id === source.id && response.tripId === source.tripId &&
    response.passengerId === source.passengerId &&
    (!next || (next.bookingId === source.id && next.tripId === source.tripId && next.passengerId === source.passengerId &&
      (next.id !== requestId || next.status === 'cancelled'))));
}
