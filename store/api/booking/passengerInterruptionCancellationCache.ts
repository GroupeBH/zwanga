import type { AppDispatch, RootState } from '@/store';
import type { Booking } from '@/types';
import { isPassengerInterruptionCancellationResponse } from '@/features/passenger-navigation/passengerInterruptionCancellation';
import { bookingApi } from '../bookingApi';

/** Only replace the exact pending request. Never restore fare, payment, trip or dropoff snapshots. */
export const applyPassengerInterruptionCancellation = (response: Booking, source: Booking, passengerId: string) =>
  (dispatch: AppDispatch, getState: () => RootState): void => {
    if (!passengerId || getState().auth.user?.id !== passengerId || source.passengerId !== passengerId ||
        !isPassengerInterruptionCancellationResponse(response, source)) return;
    const merge = (current: Booking) => {
      if (current.id !== source.id || current.tripId !== source.tripId || current.passengerId !== passengerId ||
          current.status !== 'accepted' || current.droppedOff || current.droppedOffConfirmedByPassenger ||
          current.interruptionRequest?.id !== source.interruptionRequest?.id ||
          current.interruptionRequest?.status !== 'pending') return;
      current.interruptionRequest = response.interruptionRequest ?? null;
    };
    dispatch(bookingApi.util.updateQueryData('getBookingById', source.id, merge));
    dispatch(bookingApi.util.updateQueryData('getMyActivityBookings', undefined, rows => rows.forEach(merge)));
    dispatch(bookingApi.util.updateQueryData('getMyBookings', undefined, rows => rows.forEach(merge)));
    dispatch(bookingApi.util.updateQueryData('getMyBookingsForTrip', source.tripId, rows => rows.forEach(merge)));
    dispatch(bookingApi.util.updateQueryData('getTripBookings', source.tripId, rows => rows.forEach(merge)));
  };
