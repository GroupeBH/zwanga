const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const { buildPassengerPanelItems } = loader()('features/driver-navigation/passengerPanelModel.ts');
const { driverStopDistance } = loader()('features/driver-navigation/driverStopPlan.ts');
const point = meters => ({ latitude: -4.32, longitude: 15.3 + meters / 111000 });
const position = (meters, accuracy = 8, age = 0) => ({
  coords: { ...point(meters), accuracy }, timestamp: Date.now() - age,
});
const booking = (id, from, to) => ({
  id, tripId: 'trip', passengerId: id, passengerName: id, status: 'accepted', numberOfSeats: 1,
  passengerOriginCoordinates: point(from), passengerDestinationCoordinates: point(to),
});
const local = (bookingId, stage, state = 'queued') => ({
  bookingId, stage, state, actorUserId: 'driver', tripId: 'trip', decision: 'confirm',
});

const parallel = meters => ({ ...point(meters), latitude: point(0).latitude + 40 / 111000 });
const uTurn = [point(0), point(1000), parallel(1000), parallel(0)];

test('returning along the same street retains the second passage and the remaining road distance', () => {
  const { buildDriverStopRoute, signedStopDistance } = loader()('features/driver-navigation/driverStopPlan.ts');
  const waypoint = (id, x) => ({ id, type: 'pickup', location: { lat: point(x).latitude, lng: point(x).longitude } });
  const route = buildDriverStopRoute([point(0), point(1000), point(0)],
    [waypoint('a', 800), waypoint('b', 200)], point(0));
  const travel = (x, ago, heading, previous) => route.at({
    ...position(x, 5, ago), coords: { ...point(x), accuracy: 5, speed: 10, heading },
  }, previous?.cursor);
  const outward = travel(600, 9000, 90);
  const returning = travel(600, 1000, 270, travel(1000, 8000, 90, outward));
  assert.ok(Math.abs(outward.cursor.distanceFromStartMeters - 600) < 3);
  assert.ok(Math.abs(returning.cursor.distanceFromStartMeters - 1400) < 4);
  assert.ok(signedStopDistance(returning, 'a', point(600)) < -190);
  assert.ok(Math.abs(signedStopDistance(returning, 'b', point(600)) - 400) < 3);
  const stopped = route.at(position(600), returning.cursor);
  assert.ok(stopped.cursor.distanceFromStartMeters > 1390);
  assert.equal(route.at(position(800, 5, 8000), returning.cursor).cursor, returning.cursor);
});

test('parallel lane drift does not reverse the direction of travel, leaving the corridor disables estimates', () => {
  const { buildDriverStopRoute } = loader()('features/driver-navigation/driverStopPlan.ts');
  const road = [point(0), point(1000), parallel(1000), parallel(0)];
  const route = buildDriverStopRoute(road, [], parallel(0));
  const outbound = route.at(position(100, 8, 4000));
  const drift = { ...point(130), latitude: point(130).latitude + 22 / 111000 };
  const next = route.at({ coords: { ...drift, heading: 90, speed: 8, accuracy: 10 }, timestamp: Date.now() }, outbound.cursor);
  assert.ok(next.cursor.distanceFromStartMeters < 140);
  assert.equal(next.project(point(-500)), null);
});

test('a shared stop offers dropoff first and keeps a missed pickup accessible without writing declarations', async t => {
  const h = await session([booking('waiting', 200, 2200), { ...booking('onboard', 0, 208), pickedUp: true },
    booking('missed', 0, 1000)]);
  t.after(() => h.hooks.unmount());
  h.mapState.currentLocation = position(190);
  const stop = h.step('dropoff-onboard', 2);
  assert.equal(stop.stopStatus, 'together');
  const rows = buildPassengerPanelItems(h.mapState.waypoints, h.mapState.currentWaypointIndex);
  assert.deepEqual(rows.map(row => [row.id, row.waypoint.stopStatus]),
    [['onboard', 'together'], ['waiting', 'together'], ['missed', 'missed']]);
  h.passengers.visibleBookings = h.passengers.visibleBookings.map(b => b.id === 'onboard'
    ? { ...b, droppedOff: true, status: 'completed' } : b);
  h.step('pickup-waiting', 3);
  h.passengers.visibleBookings = h.passengers.visibleBookings.map(b => b.id === 'waiting'
    ? { ...b, pickedUp: true, pickupDetectionMethod: 'automatic_shared_movement' } : b);
  h.step('dropoff-waiting', 4);
  assert.deepEqual(h.recovery.entries, []);
  assert.equal(h.reads.length, 1);
});

test('offline restart restores a scoped road and cursor, and a changed destination invalidates both', async t => {
  const disk = new Map();
  const hooks = hookHarness();
  t.after(() => hooks.unmount());
  let calls = 0;
  const { useDriverStopRoute } = loader({
    react: hooks.react,
    '@react-native-async-storage/async-storage': { getItem: async key => disk.get(key), setItem: async (key, value) => disk.set(key, value) },
    '@/utils/routeApi': { getRouteInfo: async () => { calls++; return { geometry: 'detailed', coordinates: uTurn }; } },
  })('hooks/driver-navigation/useDriverStopRoute.ts');
  const data = { driverId: 'd', tripId: 'one', isScreenActive: true, isOnline: true,
    tripDepartureCoordinate: point(0), tripArrivalCoordinate: parallel(0) };
  const render = fix => hooks.render(() => useDriverStopRoute(data, [], true, fix));
  const settle = () => new Promise(resolve => setImmediate(resolve));
  render(position(410)); await settle();
  render(position(410)); await settle();
  data.isOnline = false;
  data.driverId = 'other';
  render(); await settle(); assert.equal(render(), null);
  data.driverId = 'd';
  data.tripId = 'another'; render(); await settle();
  data.tripId = 'one'; data.tripArrivalCoordinate = point(300);
  assert.equal(render(), null); await settle(); assert.equal(render(), null);
  const restart = hookHarness();
  t.after(() => restart.unmount());
  const offline = loader({
    react: restart.react,
    '@react-native-async-storage/async-storage': { getItem: async key => disk.get(key) },
    '@/utils/routeApi': { getRouteInfo: async () => {
      calls++;
      return { geometry: 'detailed', coordinates: [point(0), point(750), parallel(750), parallel(0)] };
    } },
  })('hooks/driver-navigation/useDriverStopRoute.ts');
  data.tripArrivalCoordinate = parallel(0);
  const restore = () => restart.render(() => offline.useDriverStopRoute(data, [], true));
  restore(); await settle();
  assert.ok(Math.abs(restore().cursor.distanceFromStartMeters - 410) < 3);
  assert.equal(calls, 1);
  data.isOnline = true;
  restore(); await settle();
  assert.equal(restore().cursor, undefined, 'a different road must not inherit the saved distance');
  assert.equal(calls, 2);
});

test('only the current detailed road can rank stops, with retries paused offline and no straight-line fallback', async t => {
  const hooks = hookHarness();
  t.after(() => hooks.unmount());
  const requests = [];
  const { useDriverStopRoute } = loader({
    '@react-native-async-storage/async-storage': {},
    react: hooks.react,
    '@/utils/routeApi': { getRouteInfo: () => new Promise(resolve => requests.push(resolve)) },
  })('hooks/driver-navigation/useDriverStopRoute.ts');
  const data = { driverId: 'd', tripId: 'one', isScreenActive: true, isOnline: true,
    tripDepartureCoordinate: point(0), tripArrivalCoordinate: parallel(0) };
  const stops = [{ id: 'a', type: 'pickup', location: { lat: point(300).latitude, lng: point(300).longitude } }];
  const render = (enabled = true) => hooks.render(() => useDriverStopRoute(data, stops, enabled));
  assert.equal(render(false), null);
  assert.equal(requests.length, 0);
  assert.equal(render(), null);
  data.tripId = 'two';
  render();
  requests[0]({ geometry: 'detailed', coordinates: uTurn });
  requests[1]({ geometry: 'fallback', coordinates: [point(0), parallel(0)] });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(render(), null);
  data.isOnline = false;
  assert.equal(render(), null);
  assert.equal(requests.length, 2);
  data.isOnline = true;
  render();
  requests[2]({ geometry: 'detailed', coordinates: uTurn });
  await new Promise(resolve => setImmediate(resolve));
  const ready = render();
  assert.ok(ready.positions.get('a') > 298);
  data.isOnline = false;
  assert.equal(render(), ready);
  data.tripId = 'three';
  assert.equal(render(), null);
});

test('the spoken arrival for a shared stop also waits until the driver reaches its lane', () => {
  const { useDriverNavigationStepProgress } = loader({
    '@/utils/routeHelpers': loader()('utils/routes/routeGeometry.ts'),
  })('hooks/driver-navigation/useDriverNavigationStepProgress.ts');
  const calls = [];
  const stop = { id: 'pickup-a', booking: { id: 'a' }, passenger: { id: 'p' }, type: 'pickup',
    driverStep: { number: 2, total: 4, ranked: true }, location: { lat: parallel(0).latitude, lng: parallel(0).longitude } };
  const { buildDriverStopRoute } = loader()('features/driver-navigation/driverStopPlan.ts');
  const { updateCurrentStep } = useDriverNavigationStepProgress({
    stopRoute: buildDriverStopRoute(uTurn, [stop], parallel(0)),
    stepsRef: { current: [] }, waypointsRef: { current: [stop] }, currentWaypointIndexRef: { current: 0 },
    currentStepIndexRef: { current: 0 }, isMountedRef: { current: true }, announcedWaypointIdsRef: { current: new Set() },
    speakNavigationMessage: text => calls.push(text), buildWaypointSpeech: () => 'Arrivée',
    presentPickupNotice: notice => calls.push(notice.type),
  });
  updateCurrentStep(position(0));
  assert.deepEqual(calls, []);
  updateCurrentStep({ ...position(0), coords: { ...parallel(20), accuracy: 5 } });
  assert.deepEqual(calls, ['Arrivée', 'driver_arrived_pickup']);
});

test('a pickup 300 m down the road beats a dropoff 40 m across a barrier and 2 km away by road', async t => {
  const a = { ...booking('a', 0, 0), passengerDestinationCoordinates: parallel(0) };
  const h = await session([a, booking('b', 300, 800)], uTurn);
  t.after(() => h.hooks.unmount());
  h.step('pickup-a', 1);
  h.recovery.entries = [local('a', 'pickup')];
  // This is the short guidance leg only, not the shared trip's trajectory.
  h.mapState.routeCoordinates = [point(0), parallel(0)];
  const b = h.step('pickup-b', 2);
  const { stopRoute } = h.render();
  const aDropoff = h.mapState.waypoints.find(p => p.id === 'dropoff-a');
  assert.ok(driverStopDistance(aDropoff, position(0), stopRoute) > 2000);
  assert.ok(Math.abs(driverStopDistance(b, position(0), stopRoute) - 300) < 3);
  h.data.isOnline = false;
  h.mapState.currentLocation = position(300);
  h.recovery.entries = [local('a', 'pickup'), local('b', 'pickup')];
  h.step('dropoff-b', 3);
  h.mapState.currentLocation = position(800);
  h.recovery.entries = [...h.recovery.entries, local('b', 'dropoff')];
  h.step('dropoff-a', 4);
  assert.deepEqual(h.reads, [[uTurn[0], uTurn.at(-1), { requireDetailedRoute: true }]]);
});

test('a dropoff before the bend beats a pickup on the return lane, even when that pickup looks closer', async t => {
  const h = await session([{ ...booking('b', 0, 900), passengerOriginCoordinates: parallel(60) },
    { ...booking('a', 0, 200), pickedUp: true }], uTurn);
  t.after(() => h.hooks.unmount());
  h.step('dropoff-a', 2);
  h.mapState.currentLocation = position(240);
  h.step('pickup-b', 2);
  assert.equal(h.recovery.entries.length, 0, 'passing the stop does not confirm it');
});

test('off-route GPS and stops never receive a straight-line estimate', async t => {
  const h = await session([booking('a', 0, 300), booking('b', 600, 800)]);
  t.after(() => h.hooks.unmount());
  const first = h.step('pickup-a', 1);
  const { stopRoute } = h.render();
  h.mapState.currentLocation = position(-400);
  assert.equal(h.step('pickup-a', 1).driverStep.ranked, false);
  assert.equal(driverStopDistance(first, h.mapState.currentLocation, stopRoute), null);
  assert.equal(driverStopDistance(first, position(300), stopRoute), null);
  assert.equal(driverStopDistance(first, position(0), null), null);
  h.mapState.currentLocation = position(0);
  h.passengers.visibleBookings = [booking('a', -500, 300), booking('b', 600, 800)];
  h.step('pickup-b', 1);
});

async function session(initial, road = [point(0), point(1000), point(3200)]) {
  const hooks = hookHarness();
  const reads = [];
  const recovery = { userId: 'driver', entries: [] };
  const declarations = { currentData: [] };
  const load = loader({
    '@react-native-async-storage/async-storage': {},
    react: hooks.react, 'react-native': { Platform: { OS: 'android' } },
    '@/utils/routeApi': { getRouteInfo: async (...args) => {
      reads.push(args);
      return { geometry: 'detailed', coordinates: road };
    } },
    '@/store/hooks': { useAppSelector: select => select({ rideRecovery: recovery }) },
    '@/store/api/rideRecoveryApi': { rideRecoveryApi: { endpoints: { getRideDeclarations: {
      useQueryState: () => declarations,
    } } } },
  });
  const { useDriverBookingProgressSync } = load('hooks/driver-navigation/useDriverBookingProgressSync.ts');
  const { useDriverNavigationRefs } = load('hooks/driver-navigation/useDriverNavigationRefs.ts');
  const { useDriverNavigationDestination } = load('hooks/driver-navigation/useDriverNavigationDestination.ts');
  const data = { driverId: 'driver', tripId: 'trip', trip: { id: 'trip', status: 'ongoing' }, isTripOngoing: true,
    isScreenActive: true, isOnline: true,
    tripDepartureCoordinate: road[0], tripArrivalCoordinate: road.at(-1), isKinshasaNavigationTrip: true };
  const passengers = { visibleBookings: initial };
  const mapState = { waypoints: [], currentWaypointIndex: 0, currentLocation: position(0), routeCoordinates: [],
    pickupNoticeRef: { current: null }, pickupBypassConfirmationRef: { current: null }, tripEndNoticeRef: { current: null },
    setWaypoints: points => { mapState.waypoints = points; },
    setCurrentWaypointIndex: index => { mapState.currentWaypointIndex = index; },
    skippedPickupBookingIds: new Set(),
    setSkippedPickupBookingIds: update => { mapState.skippedPickupBookingIds = update(mapState.skippedPickupBookingIds); } };
  const render = () => hooks.render(() => {
    const refs = useDriverNavigationRefs({ trip: data.trip });
    const inputs = { refs, passengers, data, mapState };
    const stopRoute = useDriverBookingProgressSync(inputs);
    const { activeNavigationDestination } = useDriverNavigationDestination({ ...inputs, stopRoute });
    return { refs, activeNavigationDestination, stopRoute };
  });
  const step = (id, number) => {
    render();
    const { refs, activeNavigationDestination } = render();
    const next = mapState.waypoints[mapState.currentWaypointIndex];
    assert.equal(next?.id, id);
    assert.equal(refs.waypointsRef.current[refs.currentWaypointIndexRef.current]?.id, id);
    assert.equal(activeNavigationDestination?.id, id ?? 'trip-destination');
    assert.equal(next?.driverStep?.number, number);
    return next;
  };
  render();
  await new Promise(resolve => setImmediate(resolve));
  return { step, passengers, recovery, declarations, data, mapState, hooks, render, reads };
}

test('the route, voice and button advance to a closer pickup, then each dropoff, even before a server refresh', async () => {
  const a = booking('a', 0, 900), b = { ...booking('b', 200, 1500), numberOfSeats: 2,
    isGuestRide: true, guestPassenger: { name: 'Invité' } };
  const h = await session([b, a]);
  assert.equal(h.step('pickup-a', 1).driverStep.total, 4);
  h.recovery.entries = [local('a', 'pickup')];
  assert.equal(h.step('pickup-b', 2).passenger.name, 'Invité');
  assert.equal(a.pickedUp, undefined, 'the local event never changes server boarding');
  h.mapState.currentLocation = position(200);
  h.passengers.visibleBookings = [{ ...a, pickedUp: true }, { ...b, pickedUp: true }];
  h.step('dropoff-a', 3);
  h.recovery.entries = [local('a', 'dropoff')];
  h.step('dropoff-b', 4);
  h.passengers.visibleBookings = [{ ...a, status: 'completed' }, { ...b, pickedUp: true }];
  h.step('dropoff-b', 4);
  h.passengers.visibleBookings = [a, b].map(row => ({ ...row, status: 'completed' }));
  h.step(undefined);
  h.hooks.unmount();
});

test('a nearer dropoff comes before another pickup, but never before its own boarding', async () => {
  const a = booking('a', 0, 110), b = booking('b', 520, 20);
  const h = await session([b, a]);
  h.step('pickup-a', 1);
  h.declarations.currentData = [{ bookingId: 'a', actor: 'driver', tripId: 'trip',
    pickup: { status: 'confirmed' }, dropoff: { status: 'none' } }];
  h.step('dropoff-a', 2);
  const [next] = buildPassengerPanelItems(h.mapState.waypoints, h.mapState.currentWaypointIndex);
  assert.equal(next.isNext, true);
  assert.equal(next.waypoint.type, 'dropoff');
  assert.equal(next.status, 'pickupRecorded');
  assert.equal(a.pickedUp, undefined);
  h.recovery.entries = [local('a', 'dropoff', 'received')];
  h.step('pickup-b', 3);
  const [first, last] = buildPassengerPanelItems(h.mapState.waypoints, h.mapState.currentWaypointIndex);
  assert.equal(first.id, 'b');
  assert.equal(last.status, 'dropoffRecorded');
  assert.equal(last.waypoint.completed, false);
  h.hooks.unmount();
});

test('without GPS after a completed dropoff the last stop is a better reference than the trip origin', async () => {
  const a = { ...booking('a', 0, 900), pickedUp: true };
  const h = await session([a, booking('b', 100, 1600), booking('c', 940, 1800)]);
  h.mapState.currentLocation = position(900);
  h.step('dropoff-a', 2);
  h.mapState.currentLocation = null;
  h.passengers.visibleBookings = [{ ...a, status: 'completed' }, ...h.passengers.visibleBookings.slice(1)];
  h.step('pickup-c', 3);
  h.hooks.unmount();
});

test('a passenger answer cannot replace a required driver confirmation or reopen a disputed stage', async () => {
  const a = { ...booking('a', 0, 60), pickedUpConfirmedByPassenger: true };
  const h = await session([a, booking('b', 500, 1400)]);
  const snapshot = { bookingId: 'a', actor: 'driver', tripId: 'trip',
    pickup: { status: 'awaiting_other', passenger: 'confirm' }, dropoff: { status: 'none' } };
  h.declarations.currentData = [snapshot];
  h.step('pickup-a', 1);
  h.declarations.currentData = [{ ...snapshot, pickup: { status: 'disputed' } }];
  h.step('pickup-b', 1);
  h.hooks.unmount();
});

test('stale or noisy GPS keeps the previous target, then a reliable fix switches it without rebuilding all points', async () => {
  const a = booking('a', 0, 1000), b = booking('b', 200, 1500);
  const h = await session([a, b]);
  h.step('pickup-a', 1);
  const points = h.mapState.waypoints;
  for (const fix of [position(15), position(200, 150), position(200, 10, 31000), position(200, 10, -5000), null]) {
    h.mapState.currentLocation = fix;
    h.step('pickup-a', 1);
  }
  assert.equal(h.mapState.waypoints, points);
  h.mapState.currentLocation = position(192);
  h.step('pickup-b', 1);
  assert.equal(h.mapState.waypoints.filter(p => p.driverStep).length, 1);
  h.passengers.visibleBookings = [b, a];
  h.step('pickup-b', 1);
  h.hooks.unmount();
});

test('skipped pickups, cancelled bookings and other-account events never become dropoff shortcuts', async () => {
  const a = booking('a', 0, 10), b = booking('b', 200, 300);
  const h = await session([a, b, { ...booking('c', 0, 1), status: 'cancelled' }]);
  h.recovery.entries = [{ ...local('a', 'pickup'), actorUserId: 'another' }];
  h.step('pickup-a', 1);
  h.mapState.skippedPickupBookingIds = new Set(['a']);
  h.step('pickup-b', 1);
  h.mapState.skippedPickupBookingIds = new Set();
  h.recovery.entries = [local('a', 'pickup', 'blocked')];
  h.step('pickup-b', 1);
  h.passengers.visibleBookings = [b];
  h.step('pickup-b', undefined);
  h.hooks.unmount();
});
