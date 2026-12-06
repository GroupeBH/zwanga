import { baseApi } from './baseApi';
import { bookingListTag } from './booking/cachePolicy';
import { CRITICAL_MUTATION_TIMEOUT_MS } from '@/constants/network';
import {
  normalizeDestinationChange, normalizeDestinationQuote,
  type BookingDestinationChange, type DestinationChangeInput, type DestinationChangeQuote,
} from '@/features/destination-change/destinationChangeModel';

const path = (bookingId: string, suffix = '') => `/bookings/${bookingId}/destination-change${suffix}`;
const body = ({ destination, destinationReference, coordinates }: DestinationChangeInput) =>
  ({ destination, ...(destinationReference ? { destinationReference } : {}), coordinates });
const bookingTag = (bookingId: string) => ({ type: 'Booking' as const, id: bookingId });

/** Passenger destination change during the ride. Nothing is applied before the driver accepts. */
export const destinationChangeApi = baseApi.injectEndpoints({
  endpoints: builder => ({
    getBookingDestinationChange: builder.query<BookingDestinationChange | null, string>({
      query: bookingId => path(bookingId),
      transformResponse: (response: unknown) => normalizeDestinationChange(response),
      keepUnusedDataFor: 30,
      providesTags: (_result, _error, bookingId) => [bookingTag(bookingId)],
    }),
    // An estimate, not a cached resource: the vehicle moves and the server prices its latest position.
    previewBookingDestinationChange: builder.mutation<DestinationChangeQuote | null, DestinationChangeInput>({
      query: input => ({ url: path(input.bookingId, '/preview'), method: 'POST', body: body(input) }),
      transformResponse: (response: unknown, _meta, input) => normalizeDestinationQuote(response, input.bookingId),
    }),
    requestBookingDestinationChange: builder.mutation<BookingDestinationChange | null, DestinationChangeInput & { confirmedPassengerAmount: number }>({
      query: input => ({ url: path(input.bookingId), method: 'POST', timeout: CRITICAL_MUTATION_TIMEOUT_MS,
        body: { ...body(input), confirmedPassengerAmount: input.confirmedPassengerAmount } }),
      transformResponse: (response: unknown) => normalizeDestinationChange(response),
      // Also after a failure: an ambiguous timeout may have created the pending request.
      invalidatesTags: (_result, _error, input) => [bookingTag(input.bookingId)],
    }),
    cancelBookingDestinationChange: builder.mutation<BookingDestinationChange | null, string>({
      query: bookingId => ({ url: path(bookingId, '/cancel'), method: 'PUT', timeout: CRITICAL_MUTATION_TIMEOUT_MS }),
      transformResponse: (response: unknown) => normalizeDestinationChange(response),
      invalidatesTags: (_result, _error, bookingId) => [bookingTag(bookingId)],
    }),
    decideBookingDestinationChange: builder.mutation<BookingDestinationChange | null, { bookingId: string; accept: boolean; reason?: string }>({
      query: ({ bookingId, accept, reason }) => ({ url: path(bookingId, '/decision'), method: 'POST', timeout: CRITICAL_MUTATION_TIMEOUT_MS,
        body: { accept, ...(reason?.trim() ? { reason: reason.trim().slice(0, 240) } : {}) } }),
      transformResponse: (response: unknown) => normalizeDestinationChange(response),
      // Acceptance rewrites the booking destination and fare: the driver's stops and revenue must be re-read.
      invalidatesTags: (result, _error, { bookingId }) => result?.status === 'accepted'
        ? [bookingTag(bookingId), bookingListTag, { type: 'Trip', id: result.tripId }, 'AccountActivity']
        : [bookingTag(bookingId)],
    }),
  }),
});

export const {
  useGetBookingDestinationChangeQuery,
  usePreviewBookingDestinationChangeMutation,
  useRequestBookingDestinationChangeMutation,
  useCancelBookingDestinationChangeMutation,
  useDecideBookingDestinationChangeMutation,
} = destinationChangeApi;
