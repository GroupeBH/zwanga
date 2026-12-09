// Read-only diagnostic: real TS modules, mocked native/network I/O, no accounts.
// Regression replay of the route/notice failure modes found during the audit.
const assert = require('node:assert/strict');
const { loader } = require('../../tests/helpers/loadTypeScript.cjs');
const { hookHarness } = require('../../tests/helpers/hookHarness.cjs');
const result = (scenario, evidence) => console.log(JSON.stringify({ scenario, ...evidence }));

async function routeFailure() {
  const hooks = hookHarness();
  const load = loader({ react: hooks.react,
    '@/store/api/googleMapsApi': { TravelMode: { DRIVING: 'driving' } },
    '../../features/passenger-navigation/navigationModel': {
      decodePolyline: () => [], formatDistanceMeters: String, formatDurationSeconds: String,
    },
  });
  const { usePassengerNavigationRoute } = load('hooks/passenger-navigation/usePassengerNavigationRoute.ts');
  const { useNavigationRequestGuard } = load('hooks/navigation/useNavigationRequestGuard.ts');
  const origin = { latitude: -4.33, longitude: 15.3 };
  const oldDestination = { latitude: -4.33, longitude: 15.32 };
  const destination = { latitude: -4.33, longitude: 15.36 };
  let requestCount = 0, coordinateWrites = 0, infoWrites = 0;
  const fetched = { current: false }; // Reset by tracking when pickup becomes dropoff.
  const lastFetch = { current: 0 };
  const props = { isOnline: true, isScreenActive: true,
    routeOriginCoordinate: origin, activePassengerDestination: destination,
    isMountedRef: { current: true }, isTripOngoing: true, driverLocation: origin,
    hasPassengerPickedUp: true, passengerRouteSignature: 'synthetic:dropoff',
    routeFetchedRef: fetched, lastRouteFetchRef: lastFetch,
    routeCoordinates: [origin, oldDestination],
    setRouteCoordinates: () => coordinateWrites++, setRouteInfo: () => infoWrites++,
    setIsLoadingRoute() {}, getDirections: () => {
      requestCount++;
      return { abort() {}, unwrap: async () => { throw new Error('synthetic directions failure'); } };
    },
  };
  const render = () => hooks.render(() => {
    const guard = useNavigationRequestGuard(true, 'synthetic-booking');
    return usePassengerNavigationRoute({ ...props, beginRouteRequest: guard.begin });
  });
  await render().fetchRoute();
  const firstFetchedAt = lastFetch.current;
  props.driverLocation = props.routeOriginCoordinate = { ...origin, longitude: 15.3001 };
  await render().fetchRoute();
  assert.equal(requestCount, 1);
  assert.equal(coordinateWrites, 1); assert.equal(infoWrites, 1); assert.equal(fetched.current, true);
  result('changed-destination-directions-failure', { requestCount,
    retryDelayMs: lastFetch.current - firstFetchedAt, coordinateWrites, infoWrites,
    fetchedFlag: fetched.current, oldRouteRetained: false });
  hooks.unmount();
}

function expiredNotice() {
  const { createRideOverlayStore } = loader()('features/navigation/rideOverlayStore.ts');
  const store = createRideOverlayStore(), originalNow = Date.now;
  let now = 1800000000000;
  try {
    Date.now = () => now;
    store.setScope('synthetic-trip', true);
    store.showNotice('synthetic-trip', { title: 'First', expiresAt: now + 10000 });
    store.showNotice('synthetic-trip', { title: 'Old approach', expiresAt: now + 10000 });
    now += 60000;
    store.clearNotice('synthetic-trip');
    const notice = store.getNotice('synthetic-trip');
    assert.equal(notice, null);
    result('expired-notice-promotion', { originalExpiredForMs: 50000,
      promoted: false });
  } finally { Date.now = originalNow; }
}

(async () => { await routeFailure(); expiredNotice(); })()
  .catch(error => { console.error(error); process.exitCode = 1; });
