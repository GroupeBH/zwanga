import { useEffect, useMemo, useState } from 'react';
import { displayReadOptions, useDisplayReadsEnabled } from '@/hooks/useDisplayReads';
import {
  driverRideActionsPollMs, normalizeDriverRideActions, type DriverRideActions, type RideActionScope,
} from '@/features/driver-navigation/driverRideActions';
import { isWaitingWatchedBooking } from '@/features/ride-waiting/rideWaitingModel';
import type { Booking, Trip } from '@/types';
import { baseApi } from './baseApi';

export const driverRideActionsApi = baseApi.injectEndpoints({
  endpoints: builder => ({
    getDriverRideActions: builder.query<DriverRideActions, RideActionScope>({
      query: ({ tripId }) => ({ url: `/bookings/trip/${tripId}/driver-actions`, timeout: 5000 }),
      transformResponse: (raw: unknown, _meta, scope) => normalizeDriverRideActions(raw, scope),
      keepUnusedDataFor: 5,
      providesTags: (_result, _error, { bookingIds }) => bookingIds.map(id => ({ type: 'Booking' as const, id })),
    }),
  }),
});

export function useDriverRideActions(trip: Pick<Trip, 'id' | 'status'> | null | undefined,
  bookings: Booking[] | undefined, active: boolean, stopOpen: boolean): DriverRideActions | undefined {
  const tripId = trip?.id ?? '';
  const status = trip?.status;
  const scope = useMemo(() => ({
    tripId,
    bookingIds: status === 'ongoing' ? (bookings ?? [])
      .filter(b => b.tripId === tripId && isWaitingWatchedBooking(b, { status }))
      .map(b => b.id).sort() : [],
  }), [bookings, status, tripId]);
  // An older server may only support individual reads. Do not retry its 404 on every tick.
  const [unsupported, setUnsupported] = useState<string>();
  const interval = driverRideActionsPollMs(scope.bookingIds.length, stopOpen);
  const enabled = useDisplayReadsEnabled(active && !!tripId && tripId !== unsupported && interval > 0);
  const query = driverRideActionsApi.useGetDriverRideActionsQuery(scope, displayReadOptions(enabled, interval));
  const error = query.error;
  useEffect(() => {
    if (enabled && error && 'status' in error && (error.status === 404 || error.status === 405)) {
      setUnsupported(tripId);
    }
  }, [enabled, error, tripId]);
  // Suppress duplicate subscriptions while the first grouped response is in flight.
  const loading = useMemo(() => Object.fromEntries(scope.bookingIds.map(id =>
    [id, { waiting: null, destinationChange: null }])), [scope]);
  if (!enabled || query.isError) return undefined;
  return query.currentData ?? (query.isFetching ? loading : undefined);
}
