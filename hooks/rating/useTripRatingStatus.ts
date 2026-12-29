import { useGetMyRatedTripsQuery } from '@/store/api/reviewApi';
import type { Booking, Trip } from '@/types';

/** A review belongs to a specific author, ride and recipient. No polling. */
export function useTripRatingStatus(userId: string, tripId: string, active: boolean) {
  const enabled = Boolean(active && userId && tripId);
  const query = useGetMyRatedTripsQuery({ userId, tripIds: [tripId] }, {
    skip: !enabled, refetchOnMountOrArgChange: true, refetchOnReconnect: true,
  });
  const loading = enabled && (query.isFetching || query.isLoading);
  const data = enabled && !loading && !query.isError && query.currentData?.userId === userId
    ? query.currentData : undefined;
  const rated = new Set(data?.ratedUserIds);
  const legacyRated = !data?.ratedUserIds && data?.ratedTripIds.includes(tripId);
  return {
    ready: Boolean(data), loading, error: query.error, retry: query.refetch,
    // A legacy server cannot identify who was rated before this session.
    canRate: (id: string, submittedHere = false) => Boolean(data && id && id !== userId &&
      !rated.has(id) && (!legacyRated || submittedHere)),
  };
}

export function usePendingPassengerRatings(trip: Trip | undefined, bookings: Booking[] | undefined,
  userId: string | undefined, active: boolean) {
  // The server requires a completed booking, even when the driver has ended the ride.
  const participants = new Set(bookings?.filter(booking => booking.tripId === trip?.id &&
    booking.status === 'completed' && booking.passengerId && booking.passengerId !== userId)
    .map(booking => booking.passengerId));
  const status = useTripRatingStatus(userId ?? '', trip?.id ?? '',
    active && trip?.driverId === userId && participants.size > 0);
  return [...participants].filter(id => status.canRate(id));
}
