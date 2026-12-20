// TaskManager registers at entry, before React renders. Avoid starting the store,
// sockets and query listeners on a wake-up with no ride. Resolve synchronously
// after the session checks so no extra await can invalidate a send lease.
export function driverRequests() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { store } = require('@/store') as typeof import('@/store');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { tripApi } = require('@/store/api/tripApi') as typeof import('@/store/api/tripApi');
  return { store, tripApi };
}

export function passengerRequests() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { store } = require('@/store') as typeof import('@/store');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { bookingApi } = require('@/store/api/bookingApi') as typeof import('@/store/api/bookingApi');
  return { store, bookingApi };
}
