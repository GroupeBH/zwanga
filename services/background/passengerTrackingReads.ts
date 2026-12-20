import { FETCH_TIMEOUT_MS } from './passengerTrackingPolicy';
import { getRtkErrorStatus } from './passengerTrackingErrors';
import { handle401Error } from '@/services/tokenRefresh';
import { driverRequests, passengerRequests } from './rideRequests';

export const getBookingSnapshot = async (bookingId: string, timeoutMs = FETCH_TIMEOUT_MS, retryAuth = true) => {
  const dispatchRequest = async () => {
    const { store, bookingApi } = passengerRequests();
    const request = store.dispatch(
      bookingApi.endpoints.getBookingById.initiate(bookingId, {
        forceRefetch: true,
        subscribe: false,
      }),
    );
    const timeout = setTimeout(() => request.abort(), timeoutMs);

    try {
      return await request;
    } finally {
      clearTimeout(timeout);
      request.unsubscribe();
    }
  };

  let result = await dispatchRequest();
  if (retryAuth && getRtkErrorStatus(result.error) === 401 && (await handle401Error())) {
    result = await dispatchRequest();
  }

  return result;
};

export const getTripSnapshot = async (tripId: string, timeoutMs = FETCH_TIMEOUT_MS, retryAuth = true) => {
  const dispatchRequest = async () => {
    const { store, tripApi } = driverRequests();
    const request = store.dispatch(
      tripApi.endpoints.getTripById.initiate(tripId, {
        forceRefetch: true,
        subscribe: false,
      }),
    );
    const timeout = setTimeout(() => request.abort(), timeoutMs);

    try {
      return await request;
    } finally {
      clearTimeout(timeout);
      request.unsubscribe();
    }
  };

  let result = await dispatchRequest();
  if (retryAuth && getRtkErrorStatus(result.error) === 401 && (await handle401Error())) {
    result = await dispatchRequest();
  }

  return result;
};
