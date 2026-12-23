const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const origin = { latitude: -4.3, longitude: 15.2 }, destination = { latitude: -4.31, longitude: 15.22 };
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { resolve, reject, promise }; };
function setup(t) {
  const hooks = hookHarness(), requests = [], writes = [];
  t.after(() => hooks.unmount());
  const load = loader({ react: hooks.react,
    'react-native': { Platform: { OS: 'android' } },
    'react-native-maps': { PROVIDER_GOOGLE: 'google' },
    '@/store/api/googleMapsApi': { TravelMode: { DRIVING: 'driving' } },
    '@/utils/routeHelpers': loader()('utils/routes/routeGeometry.ts'),
  });
  const { useDriverNavigationRoute } = load('hooks/driver-navigation/useDriverNavigationRoute.ts');
  const { useNavigationRequestGuard } = load('hooks/navigation/useNavigationRequestGuard.ts');
  const state = { coordinates: [], duration: null, steps: [] };
  const props = { trip: { id: 'synthetic-trip' }, tripDepartureCoordinate: origin, activeRouteDestination: destination,
    tripArrivalCoordinate: destination, isMountedRef: { current: true }, isKinshasaNavigationTrip: false,
    tripId: 'synthetic-trip', routeSignature: 'pickup', routeFetchedRef: { current: false }, lastRouteFetchTimeRef: { current: 0 },
    setIsLoadingRoute() {}, setIsReroutingRoute() {}, decodePolyline: () => [origin, destination],
    getDirections: () => { const next = deferred(); requests.push(next); return { abort() {}, unwrap: () => next.promise }; },
    isTripOngoing: true, setRouteCoordinates: value => { state.coordinates = value; writes.push(value); }, setRouteDistanceMeters() {},
    setRouteDurationSeconds: value => { state.duration = value; }, setTotalDistance() {}, setTotalDuration() {},
    currentLegIndex: 0, stepsRef: { current: [] }, currentStepIndexRef: { current: 0 },
    setSteps: value => { state.steps = value; }, setCurrentStepIndex() {}, speakNavigationMessage: async () => {},
    buildInstructionSpeech: () => 'Instruction', focusMapOnCoordinates() {}, routeCoordinatesRef: { current: [] },
  };
  const render = () => hooks.render(() => {
    const guard = useNavigationRequestGuard(true, 'synthetic-trip');
    return useDriverNavigationRoute({ ...props, beginRouteRequest: guard.begin });
  });
  const response = { routes: [{ overviewPolyline: 'test', legs: [{ distance: 2500, duration: 600,
    steps: [{ distance: 2500, duration: 600, htmlInstructions: 'Suivez la route', polyline: 'test',
      startLocation: { lat: origin.latitude, lng: origin.longitude }, endLocation: { lat: destination.latitude, lng: destination.longitude } }] }] }] };
  return { props, render, requests, state, writes, response };
}

test('changed driver destination clears previous steps/ETA before the failed network call completes', async t => {
  const f = setup(t); let pending = f.render().fetchRoute();
  f.requests[0].resolve(f.response); await pending;
  assert.equal(f.state.duration, 600); assert.equal(f.state.steps.length, 1);
  f.props.activeRouteDestination = { latitude: -4.35, longitude: 15.28 };
  f.props.routeSignature = 'dropoff'; pending = f.render().fetchRoute();
  assert.deepEqual(f.state.coordinates, [origin, f.props.activeRouteDestination]);
  assert.equal(f.state.duration, null); assert.deepEqual(f.state.steps, []);
  f.requests[1].reject({ status: 500 }); await pending;
  assert.equal(f.state.duration, null); assert.equal(f.props.currentStepIndexRef.current, 0);
});

test('shared stops preserve road bends even when endpoints are close, and never invent a fallback line', async t => {
  const f = setup(t);
  f.props.sharedStop = true;
  const close = { ...origin, latitude: origin.latitude + .0002 };
  f.props.activeNavigationDestination = { kind: 'pickup', id: 'a', coordinate: close };
  f.props.activeRouteDestination = close;
  const road = [origin, { ...origin, longitude: 15.21 }, { ...close, longitude: 15.21 }, close];
  f.props.decodePolyline = () => road;
  const pending = f.render().fetchRoute();
  f.requests[0].resolve(f.response); await pending;
  assert.deepEqual(f.state.coordinates, road);
  f.props.routeSignature = 'next-stop';
  const next = f.render().fetchRoute();
  f.requests[1].resolve({ routes: [] }); await next;
  assert.deepEqual(f.state.coordinates, []);
  assert.equal(f.state.duration, null);
});

test('same-scope driver rerouting failure preserves a valid route, but old callbacks cannot redraw a new scope', async t => {
  const f = setup(t); let pending = f.render().fetchRoute(); f.requests[0].resolve(f.response); await pending;
  pending = f.render().fetchRoute(); f.requests[1].reject({ status: 'FETCH_ERROR' }); await pending;
  assert.equal(f.state.duration, 600); assert.equal(f.state.steps.length, 1);
  const old = f.render(); pending = old.fetchRoute();
  f.props.routeSignature = 'new-destination'; f.render(); const writes = f.writes.length;
  f.requests[2].resolve(f.response); await pending; await old.fetchRoute();
  assert.equal(f.requests.length, 3); assert.equal(f.writes.length, writes);
});

test('missing legs or malformed native-map step coordinates yield a no-ETA fallback without old instructions', async t => {
  for (const corrupt of [route => { delete route.legs; }, route => { route.legs[0].duration = Infinity; },
    route => { route.legs[0].steps[0].endLocation.lng = NaN; }, route => { delete route.legs[0].steps; }]) {
    const f = setup(t); let pending = f.render().fetchRoute(); f.requests[0].resolve(f.response); await pending;
    const bad = structuredClone(f.response); corrupt(bad.routes[0]);
    pending = f.render().fetchRoute(); f.requests[1].resolve(bad); await pending;
    assert.equal(f.state.duration, null); assert.deepEqual(f.state.steps, []);
    assert.ok(f.state.coordinates.every(p => Number.isFinite(p.latitude) && Number.isFinite(p.longitude)));
  }
});
