import { baseApi } from './baseApi';
import { bookingListTag } from './booking/cachePolicy';
import { CRITICAL_MUTATION_TIMEOUT_MS } from '@/constants/network';
import {
  normalizeBookingStop, normalizeBookingWaiting, STOP_NOTE_MAX_LENGTH,
  type BookingStop, type BookingWaiting,
} from '@/features/ride-waiting/rideWaitingModel';

type StopRef = { bookingId: string; stopId: string };
const path = (bookingId: string, suffix: string) => `/bookings/${bookingId}/${suffix}`;
const bookingTag = (bookingId: string) => ({ type: 'Booking' as const, id: bookingId });
const stopAction = (action: 'start' | 'decline' | 'end') => ({ bookingId, stopId }: StopRef) =>
  ({ url: path(bookingId, `stops/${stopId}/${action}`), method: 'POST' as const, timeout: CRITICAL_MUTATION_TIMEOUT_MS });
const stop = (response: unknown) => normalizeBookingStop(response);
/** Also after a failure: an ambiguous timeout may have changed the stop on the server. */
const reread = (_result: unknown, _error: unknown, { bookingId }: { bookingId: string }) => [bookingTag(bookingId)];

/** Paid waiting at the pickup point and passenger stops. Fees are computed and added by the server only. */
export const rideWaitingApi = baseApi.injectEndpoints({
  endpoints: builder => ({
    getBookingWaiting: builder.query<BookingWaiting | null, string>({
      query: bookingId => path(bookingId, 'waiting'),
      transformResponse: (response: unknown) => normalizeBookingWaiting(response),
      keepUnusedDataFor: 30,
      providesTags: (_result, _error, bookingId) => [bookingTag(bookingId)],
    }),
    requestBookingStop: builder.mutation<BookingStop | null, { bookingId: string; note?: string }>({
      query: ({ bookingId, note }) => ({ url: path(bookingId, 'stops'), method: 'POST', timeout: CRITICAL_MUTATION_TIMEOUT_MS,
        body: note?.trim() ? { note: note.trim().slice(0, STOP_NOTE_MAX_LENGTH) } : {} }),
      transformResponse: stop,
      invalidatesTags: reread,
    }),
    startBookingStop: builder.mutation<BookingStop | null, StopRef>({
      query: stopAction('start'), transformResponse: stop, invalidatesTags: reread,
    }),
    declineBookingStop: builder.mutation<BookingStop | null, StopRef & { reason?: string }>({
      query: ({ reason, ...ref }) => ({ ...stopAction('decline')(ref), body: reason?.trim() ? { reason: reason.trim().slice(0, 240) } : {} }),
      transformResponse: stop,
      invalidatesTags: reread,
    }),
    cancelBookingStop: builder.mutation<BookingStop | null, StopRef>({
      query: ({ bookingId, stopId }) => ({ url: path(bookingId, `stops/${stopId}/cancel`), method: 'PUT', timeout: CRITICAL_MUTATION_TIMEOUT_MS }),
      transformResponse: stop,
      invalidatesTags: reread,
    }),
    // Ending a stop may add a waiting fee to the fare: prices, lists and revenue are read again.
    endBookingStop: builder.mutation<BookingStop | null, StopRef & { tripId?: string }>({
      query: ({ bookingId, stopId }) => stopAction('end')({ bookingId, stopId }),
      transformResponse: stop,
      invalidatesTags: (_result, _error, { bookingId, tripId }) => [bookingTag(bookingId), bookingListTag, 'AccountActivity',
        ...(tripId ? [{ type: 'Trip' as const, id: tripId }] : [])],
    }),
  }),
});

export const {
  useGetBookingWaitingQuery,
  useRequestBookingStopMutation,
  useStartBookingStopMutation,
  useDeclineBookingStopMutation,
  useCancelBookingStopMutation,
  useEndBookingStopMutation,
} = rideWaitingApi;
