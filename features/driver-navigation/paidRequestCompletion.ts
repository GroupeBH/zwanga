import type { Booking, Trip } from '@/types';

/** Published and requested rides: every participating passenger must be dropped off and paid.
 * No amount guesses: a partial token payment still requires its cash receipt. */
export function getPaidRequestCompletionKey(trip: Trip | undefined, bookings: Booking[] | undefined, driverId: string | undefined) {
  if (!driverId || trip?.driverId !== driverId || trip.status !== 'ongoing' || !bookings?.length) return null;
  return paidParticipants(trip.id, bookings).length ? `${driverId}:${trip.id}` : null;
}

/** Only a final cash balance can be acknowledged, never a pending provider payment. */
export function pendingCashReceipt(tripId: string, bookings?: Booking[]) {
  return bookings?.find(booking => booking.tripId === tripId && booking.status === 'completed' && booking.droppedOff &&
    booking.paymentMode === 'cash' && (!booking.paymentStatus || booking.paymentStatus === 'not_required') &&
    Number(booking.paymentAmount) > 0 && !booking.cashReceivedAt) ?? null;
}

export function paidParticipants(tripId: string, bookings: Booking[]) {
  const participants = bookings.filter(booking => booking.tripId === tripId &&
    ['pending', 'accepted', 'boarding_uncertain', 'completed'].includes(booking.status));
  if (!participants.length || participants.some(booking => booking.status !== 'completed' || !booking.droppedOff ||
    !((booking.paymentMode !== 'cash' && booking.paymentStatus === 'succeeded') || (booking.paymentMode === 'cash' && booking.cashReceivedAt) ||
      booking.paymentAmount === 0))) return [];
  return participants;
}
