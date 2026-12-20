import type { Booking, Trip } from '@/types';

/** Pure rule shared by the roster read and the ride panel, which shows the entry without reading the roster. */
export function canSeeCoPassengers(trip: Trip | undefined, booking: Booking | null | undefined, userId?: string) {
  return Boolean(userId && trip && booking && trip.driverId !== userId && !trip.tripRequestId && !trip.isPrivate &&
    ['upcoming', 'ongoing', 'completed'].includes(trip.status) && !trip.isExpired &&
    booking.tripId === trip.id && booking.passengerId === userId && ['accepted', 'completed'].includes(booking.status));
}
