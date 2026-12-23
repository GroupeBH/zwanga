const { configureStore } = require('@reduxjs/toolkit');
const { createApi, fetchBaseQuery } = require('@reduxjs/toolkit/query');
const { loader } = require('./loadTypeScript.cjs');

function createBookingClients(baseUrl) {
  const request = fetchBaseQuery({ baseUrl, prepareHeaders: (headers, { extra }) => {
    headers.set('Authorization', 'Bearer ' + extra.token);
    return headers;
  } });
  // Compile the actual endpoints once per suite. Credentials belong to each store.
  const api = createApi({
    reducerPath: 'bookingTest',
    baseQuery(args, context, options) {
      if (!args.timeout) return request(args, context, options);
      // RTK's timeout polyfill keeps Node alive for 60 s even after a successful
      // mutation. Keep the endpoint deadline and cancellation with Node signals.
      const { timeout, signal, ...rest } = args;
      const signals = [context.signal, AbortSignal.timeout(timeout)];
      if (signal) signals.push(signal);
      return request({ ...rest, signal: AbortSignal.any(signals) }, context, options);
    },
    endpoints: () => ({}),
    tagTypes: ['Booking', 'Trip', 'MyTrips', 'Wallet', 'DriverSettlement', 'PaymentHistory', 'User', 'DriverPaymentNotice', 'AccountActivity'],
  });
  const load = loader({ './baseApi': { baseApi: api }, '@/hooks/useDisplayReads': {} });
  load('store/api/driverRideActionsApi.ts');
  load('store/api/bookingApi.ts');
  load('store/api/rideRecoveryApi.ts');
  load('store/api/destinationRecoveryApi.ts');
  const stores = [];
  function mobile(actor) {
    const store = configureStore({
      reducer: { [api.reducerPath]: api.reducer },
      middleware: get => get({
        thunk: { extraArgument: { token: actor.token } },
        serializableCheck: false, immutableCheck: false,
      }).concat(api.middleware),
    });
    stores.push(store);
    return { call: (name, arg) => store.dispatch(api.endpoints[name].initiate(arg,
      { subscribe: false, forceRefetch: true })).unwrap(), store, api };
  }
  function reset() {
    // Cancel cache eviction timers, including those belonging to failed scenarios.
    for (const store of stores.splice(0)) store.dispatch(api.util.resetApiState());
  }
  return { mobile, reset };
}
module.exports = { createBookingClients };
