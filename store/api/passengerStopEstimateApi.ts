import { baseApi } from './baseApi';
import type { PassengerStopEstimate } from '@/features/passenger-navigation/interruptionFarePreview';

// This read never reserves a price for a destination change or transmits a GPS fix.
const passengerStopEstimateApi = baseApi.injectEndpoints({
  endpoints: builder => ({
    getPassengerStopEstimate: builder.query<PassengerStopEstimate, string>({
      query: bookingId => ({
        url: `/bookings/${bookingId}/interruption-request/preview`,
        method: 'POST',
        params: { purpose: 'early_stop' },
        body: {},
      }),
      keepUnusedDataFor: 0,
    }),
  }),
});

export const { useGetPassengerStopEstimateQuery } = passengerStopEstimateApi;
