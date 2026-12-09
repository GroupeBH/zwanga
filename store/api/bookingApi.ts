import { buildCreateBookingEndpoints } from './booking/createBooking.endpoints';
import { buildBookingHistory } from './booking/history';
import { buildCashReceiptEndpoints } from './booking/cashReceipt.endpoints';
import { buildPaymentRequestEndpoints } from './booking/paymentRequest.endpoints';
import { buildConfirmDropoffByPassengerEndpoints } from './booking/confirmDropoffByPassenger.endpoints';
import {
  bookingListTag,
  tripListTag,
  myTripsListTag,
  asAcceptedBooking,
  mergeAcceptedBooking,
  patchAcceptedBookingInList,
} from './booking/cachePolicy';
import { mapServerBookingToClient } from './booking/bookingMapper';
import { ServerBooking } from './booking/serverTypes';
import type { Booking } from '../../types';
import { baseApi } from './baseApi';
import type { BaseEndpointBuilder } from './types';
import { CRITICAL_MUTATION_TIMEOUT_MS } from '@/constants/network';

export const bookingApi = baseApi.injectEndpoints({
  overrideExisting: true,
  endpoints: (builder: BaseEndpointBuilder) => ({
    ...buildCreateBookingEndpoints(builder),
    ...buildBookingHistory(builder),
    ...buildCashReceiptEndpoints(builder),
    ...buildPaymentRequestEndpoints(builder),
    acceptBooking: builder.mutation<Booking, string | { id: string; acceptedPricePerSeat: number }>({
      query: arg => ({
        url: `/bookings/${typeof arg === 'string' ? arg : arg.id}/accept`,
        method: 'PUT',
        ...(typeof arg === 'string' ? {} : { body: { acceptedPricePerSeat: arg.acceptedPricePerSeat } }),
        timeout: CRITICAL_MUTATION_TIMEOUT_MS,
      }),
      transformResponse: (response: ServerBooking) => mapServerBookingToClient(response),
      async onQueryStarted(arg, { dispatch, queryFulfilled }) {
        const id = typeof arg === 'string' ? arg : arg.id;
        const acceptedAt = new Date().toISOString();

        try {
          const { data } = await queryFulfilled;
          const acceptedBooking = asAcceptedBooking(data, acceptedAt);

          dispatch(
            bookingApi.util.updateQueryData('getTripBookings', acceptedBooking.tripId, (draft) => {
              patchAcceptedBookingInList(draft, acceptedBooking, acceptedAt);
            }),
          );
          dispatch(
            bookingApi.util.updateQueryData('getMyBookings', undefined, (draft) => {
              patchAcceptedBookingInList(draft, acceptedBooking, acceptedAt);
            }),
          );
          dispatch(
            bookingApi.util.updateQueryData('getMyActivityBookings', undefined, (draft) => {
              patchAcceptedBookingInList(draft, acceptedBooking, acceptedAt);
            }),
          );
          dispatch(bookingApi.util.updateQueryData('getMyBookingsForTrip', acceptedBooking.tripId, draft => {
            patchAcceptedBookingInList(draft, acceptedBooking, acceptedAt);
          }));
          dispatch(
            bookingApi.util.updateQueryData('getBookingById', id, (draft) => {
              Object.assign(draft, mergeAcceptedBooking(draft, acceptedBooking, acceptedAt));
            }),
          );
        } catch {
          // L'erreur est traitée dans l'écran appelant; aucun patch cache si l'API refuse.
        }
      },
      invalidatesTags: (result) =>
        result
          ? [
              { type: 'Booking', id: result.id },
              { type: 'Trip', id: result.tripId },
              bookingListTag,
              tripListTag,
              myTripsListTag,
            ]
          : [bookingListTag, tripListTag, myTripsListTag],
    }),
    ...buildConfirmDropoffByPassengerEndpoints(builder),
  }),
});

export const {
  useGetBookingPaymentRequestQuery,
  useRequestBookingPaymentMutation,
  useDeclareCashPaymentMutation,
  useSwitchTokenPaymentToCashMutation,
  usePayTokensCashMutation,
  useConfirmCashReceiptMutation,
  useGetMyBookingHistoryInfiniteQuery,
  useGetMyActivityBookingsQuery,
  useCreateBookingMutation,
  useGetMyBookingsQuery,
  useGetMyBookingsForTripQuery,
  useGetTripBookingsQuery,
  useInitiateBookingPaymentMutation,
  useLazyCheckBookingPaymentStatusQuery,
  useUpdateBookingPaymentModeMutation,
  useGetBookingByIdQuery,
  useLazyGetBookingByIdQuery,
  useUpdateBookingStatusMutation,
  useCancelBookingMutation,
  useAcceptBookingMutation,
  useRejectBookingMutation,
  useGetWhatsAppNotificationDataMutation,
  useSetBookingEmergencyContactsMutation,
  useConfirmPickupMutation,
  useConfirmPickupByPassengerMutation,
  useConfirmDropoffMutation,
  useConfirmDropoffByPassengerMutation,
  useRequestPassengerTripInterruptionMutation,
  useGetPassengerInterruptionFarePreviewQuery,
  useLazyGetPassengerInterruptionFarePreviewQuery,
  useCancelPassengerTripInterruptionMutation,
  useConfirmPassengerTripInterruptionMutation,
  useRejectPassengerTripInterruptionMutation,
  useUpdatePassengerLocationMutation,
} = bookingApi;
