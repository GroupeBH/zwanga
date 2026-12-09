import { baseApi } from './baseApi';
import { CRITICAL_MUTATION_TIMEOUT_MS } from '@/constants/network';
import type { DestinationRecoveryState, RecoveryMode } from '@/features/destination-change/destinationRecoveryModel';

export const destinationRecoveryApi = baseApi.injectEndpoints({ endpoints: builder => ({
  getDestinationRecovery: builder.query<DestinationRecoveryState, string>({
    query: id => `/bookings/${id}/destination-change/recovery`, keepUnusedDataFor: 0,
    providesTags: (_r, _e, id) => [{ type: 'Booking', id }],
  }),
  chooseDestinationRecovery: builder.mutation<DestinationRecoveryState, {
    bookingId: string; changeId: string; mode: RecoveryMode; coordinates: { latitude: number; longitude: number };
    observedAt: string; safelyExited?: boolean; confirmedPassengerAmount?: number;
  }>({
    query: ({ bookingId, ...body }) => ({ url: `/bookings/${bookingId}/destination-change/recovery`, method: 'POST', body,
      timeout: CRITICAL_MUTATION_TIMEOUT_MS }),
    invalidatesTags: (_r, _e, input) => [{ type: 'Booking', id: input.bookingId }, 'Booking', 'Trip', 'AccountActivity'],
  }),
}) });
export const { useGetDestinationRecoveryQuery, useChooseDestinationRecoveryMutation } = destinationRecoveryApi;
