// Offline probes also run as mandatory release regression tests.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('../../tests/helpers/loadTypeScript.cjs');
const { hookHarness } = require('../../tests/helpers/hookHarness.cjs');
const flush = () => new Promise(resolve => setImmediate(resolve));

for (const failure of [false, true]) {
  test('iOS foreground GPS, ' + (failure ? 'stream terminates after registration' : 'stream stays open'), async t => {
    t.mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 1_000_000 });
    const listeners = new Map();
    const live = new Set();
    let attempts = 0, fixes = 0, lost = false;
    const mocks = {
      expo: { isRunningInExpoGo: () => false },
      'expo-modules-core': { createPermissionHook: () => null, Platform: { OS: 'ios' } },
      './Location.types': {},
      './LocationEventEmitter': { LocationEventEmitter: {
        addListener: (name, callback) => { listeners.set(name, callback); return name; },
        removeSubscription: name => listeners.delete(name),
      } },
      './ExpoLocation': {
        async watchPositionImplAsync(id) { attempts++; live.add(id); },
        async removeWatchAsync(id) { live.delete(id); },
        async getForegroundPermissionsAsync() { return { granted: true }; },
        async hasServicesEnabledAsync() { return true; },
      },
      './appActivity': { isAppActive: () => true, subscribeAppActivity: () => () => {} },
      '@/utils/throttledWarning': { warnThrottled() {} },
    };
    const load = loader(mocks);
    mocks['./LocationSubscribers'] = load('node_modules/expo-location/build/LocationSubscribers.js');
    mocks['expo-location'] = load('node_modules/expo-location/build/Location.js');
    const stream = load('services/rideLocationStream.ts');
    const key = 'driver:synthetic';
    const fix = () => ({ timestamp: Date.now(), coords: { latitude: -4.3, longitude: 15.3, accuracy: 5 } });
    const sub = stream.subscribeRideLocation(key, {}, () => fixes++, undefined, value => { lost = value; });
    try {
      await flush();
      for (let sec = 2; sec <= 600; sec += 2) {
        t.mock.timers.tick(2000);
        await flush();
        for (const watchId of [...live]) {
          if (sec < 90 && failure) {
            // LocationsStreamer.didFailWithError ends this ID's stream, even with permission.
            live.delete(watchId);
            listeners.get('Expo.locationError')?.({ watchId, reason: 'Location unavailable' });
          } else if (sec >= 90) {
            listeners.get('Expo.locationChanged')?.({ watchId, location: fix() });
          }
        }
        await flush();
      }
      const recovered = fixes > 0;
      t.diagnostic(JSON.stringify({ attempts, live: live.size, fixes, lost, recovered }));
      const before = fixes;
      stream.publishNativeRideLocation(key, fix());
      assert.equal(fixes, before + 1, 'positive control, background task resumes');
      assert.equal(lost, false);
      assert.ok(recovered, 'No foreground fix after recovery without a background task');
      assert.equal(live.size, 0, 'background fix must close the fallback watch');
      assert.ok(attempts <= 8, 'an outage must not spin up a watch per tick');
    } finally { sub.remove(); }
  });
}

for (const duration of [600, { value: 600 }, 'unknown']) {
  test('ETA for ongoing trip, duration ' + JSON.stringify(duration), async t => {
    const h = hookHarness();
    t.after(() => h.unmount());
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.UTC(2026, 11, 31) });
    const load = loader({
      react: h.react,
      'react-native': { StyleSheet: { create: value => value }, Platform: { OS: 'ios' } },
      '../screen-styles/app/trip/detail/index': { styles: {} },
      '@/components/trip/RouteLocationDetails': { RouteLocationDetails: 'Route' },
      '@expo/vector-icons': { Ionicons: 'Icon' },
      '@/utils/routeHelpers': { calculateDistance: () => 1 },
      '@/store/api/googleMapsApi': { TravelMode: { DRIVING: 'driving' }, googleMapsApi: {
        endpoints: { getDirections: { initiate: args => args } },
      } },
      '@/store': { store: { dispatch: () => Object.assign(Promise.resolve({
        data: { routes: [{ legs: [{ duration, distance: 2000 }] }] },
      }), { reset() {}, abort() {} }) } },
    });
    let estimate;
    const hook = load('hooks/trip-detail/useTripDetailArrivalEstimate.ts').useTripDetailArrivalEstimate;
    h.render(() => hook({ enabled: true, tripId: 'test', origin: { latitude: -4.3, longitude: 15.3 },
      destination: { latitude: -4.31, longitude: 15.32 }, progress: 25, duration: 600,
      onEstimate: value => { estimate = value; } }));
    t.mock.timers.tick(0);
    await flush();
    assert.notEqual(estimate, undefined);
    const summary = load('features/trip-detail/PassengerTripSummary.tsx').PassengerTripSummary;
    const trip = { status: 'ongoing', price: 1000, departureTime: new Date().toISOString() };
    const render = estimatedArrivalTime => summary({ trip, config: {}, progress: 25, estimatedArrivalTime });
    assert.ok(render(null));
    const { TripSummary } = load('features/trip-detail/TripSummary.tsx');
    const driver = estimatedArrivalTime => {
      const view = TripSummary({ isTripDriver: true, trip, config: {}, progress: 25, estimatedArrivalTime });
      return view.type(view.props);
    };
    assert.ok(render(estimate));
    assert.ok(driver(estimate));
    t.diagnostic(JSON.stringify({ valid: !!estimate && Number.isFinite(estimate.getTime()) }));
    assert.ok(estimate && Number.isFinite(estimate.getTime()));
    assert.ok(render(new Date(NaN)));
    assert.ok(driver(new Date(NaN)));
    if (typeof duration === 'number') assert.equal(estimate.getTime() - Date.now(), 600_000);
  });
}

// The store, tag definitions, notification coordinator and real-time hook are real.
// Only two endpoints are subscribed. No fetches, push, audio, GPS or rendering.
test('one socket price, cold detail and already loaded activity', async t => {
  const { configureStore } = require('@reduxjs/toolkit');
  const { createApi } = require('@reduxjs/toolkit/query');
  const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
  const now = Date.UTC(2026, 11, 31);
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now });
  const fixture = { id: id(1), passenger: { id: id(2) }, status: 'offers_received', numberOfSeats: 1,
    departureDateMax: new Date(now + 600_000).toISOString() };
  const reads = [];
  const api = createApi({
    reducerPath: 'zwangaApi',
    tagTypes: ['TripRequest', 'MyTripRequests', 'DriverDispatch', 'AccountActivity'],
    baseQuery: async (_, { endpoint }) => {
      reads.push(endpoint);
      return { data: endpoint === 'getTripRequestById' ? fixture : [fixture] };
    },
    endpoints: () => ({}),
  });
  const store = configureStore({ reducer: { zwangaApi: api.reducer },
    middleware: getDefault => getDefault().concat(api.middleware) });
  const hooks = hookHarness();
  let subscribe, detail;
  const mocks = {
    react: { ...hooks.react, useSyncExternalStore: (_, read) => read() },
    'react-native': { StyleSheet: { create: value => value } },
    'expo-router': { useRouter: () => ({}) },
    '@/hooks/useAppIsActive': { useAppIsActive: () => true },
    '@/store/hooks': { useAppDispatch: () => store.dispatch,
      useAppSelector: fn => fn === 'user' ? { id: id(2) } : fn === 'auth' || fn(store.getState()) },
    '@/store/selectors': { selectUser: 'user', selectIsAuthenticated: 'auth' },
    '@/store/api/baseApi': { baseApi: api }, './baseApi': { baseApi: api },
    './tripApi': {}, '@/store/slices/rideEntrySlice': {}, './trip-request/pageEndpoints': { buildRequestPageEndpoints: () => ({}) },
    '@/hooks/notifications/usePaymentAnnouncement': {}, '@/features/navigation/RideModal': { RideModal: 'Panel' },
    '@/features/request-detail/RequestPickupSummaryCard': {}, '@/features/request-detail/RidePriceProposal': {},
    '@/features/navigation/RideOverlayProvider': {}, '@/services/driverNotifications': {},
    '@/services/rideAlertRevalidation': {}, '@/services/rideAudioDiagnostics': {}, '@/services/rideRingValidation': {},
    '@/services/chatSocket': { chatSocket: { subscribeToRideAlerts: fn => { subscribe = fn; return () => {}; } } },
  };
  const load = loader(mocks);
  const { tripRequestApi } = load('store/api/tripRequestApi.ts');
  const activity = store.dispatch(tripRequestApi.endpoints.getMyActivityRequests.initiate());
  t.after(() => { hooks.unmount(); activity.unsubscribe(); detail?.unsubscribe(); store.dispatch(api.util.resetApiState()); });
  await activity.unwrap();
  reads.length = 0;
  mocks['@/store/api/tripRequestApi'] = { useGetTripRequestByIdQuery: (key, options) => {
    // Match RTK's query subscription before the coordinator checks freshness.
    hooks.react.useEffect(() => {
      if (!options.skip) detail = store.dispatch(api.endpoints.getTripRequestById.initiate(key, {
        forceRefetch: options.refetchOnMountOrArgChange,
      }));
    }, [key, options.skip]);
    const query = api.endpoints.getTripRequestById.select(key)(store.getState());
    return { ...query, currentData: query.data, isFetching: query.isLoading, refetch: () => detail.refetch() };
  } };
  const realtime = load('hooks/notifications/useRideRealtime.ts').useRideRealtime;
  const coordinator = load('components/PassengerRideResponseCoordinator.tsx').PassengerRideResponseCoordinator;
  const render = () => hooks.render(() => { realtime(id(2), false); return coordinator(); });
  render();
  fixture.driverOffers = [{ id: id(3), driver: { id: id(4) }, tripRequestId: id(1),
    negotiationStage: 'driver_initial', pricePerSeat: 1500, status: 'pending', createdAt: new Date(now).toISOString() }];
  subscribe({ kind: 'incoming', recipientId: id(2), eventId: 'sample', data: {
    type: 'driver_offer', ringAlert: 'counter-offer-v1', role: 'passenger', negotiationStage: 'driver_initial',
    offerId: id(3), passengerId: id(2), driverId: id(4), tripRequestId: id(1), numberOfSeats: 1, pricePerSeat: 1500,
    alertExpiresAt: new Date(now + 120000).toISOString(), ringUntil: new Date(now + 60000).toISOString(),
  } });
  assert.equal(render().props.visible, true);
  await detail.unwrap();
  await flush();
  render();
  const first = reads.slice();
  t.mock.timers.tick(1000);
  await flush();
  t.diagnostic(JSON.stringify({ first, afterSocketBatch: reads.slice(first.length) }));
  assert.deepEqual(reads, ['getTripRequestById', 'getMyActivityRequests']);
});
