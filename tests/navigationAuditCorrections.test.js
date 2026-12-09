const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

test('route metric placeholders never become a time or distance estimate', () => {
  const { routeMetricLabel } = loader()('features/navigation/routeMetricLabel.ts');
  for (const value of [undefined, null, '', ' ', '-', '--', '—', '...']) {
    assert.equal(routeMetricLabel(value), null);
  }
  assert.equal(routeMetricLabel(' 12 min '), '12 min');
  assert.equal(routeMetricLabel('0 m'), '0 m');
});

test('passenger fallback preserves distance but never announces a fabricated duration', () => {
  const hooks = hookHarness();
  const { usePassengerNavigationPresentation } = loader({ react: hooks.react,
    'react-native': { Platform: { OS: 'android' }, StyleSheet: { create: x => x } },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/utils/routeHelpers': { calculateDistance: () => 1 },
    '../../features/passenger-navigation/navigationModel': {
      formatDistanceMeters: m => `${m} m`, formatDurationSeconds: s => `${s} s`,
    },
  })('hooks/passenger-navigation/usePassengerNavigationPresentation.ts');
  const params = { routeAnalysis: { remaining: () => ({ remainingCoordinates: [], distanceMeters: 1000 }) },
    booking: { pickedUp: true }, trip: { status: 'ongoing' }, pickupNotice: null,
    displayedDriverLocation: null, routeCoordinates: [], passengerLocation: null, pickupCoordinate: null,
    isPassengerOnboard: true, routeOriginCoordinate: null, activePassengerDestination: null,
    activeRouteSegment: 'route', setActiveRouteSegment() {},
    routeInfo: { distance: '1 km', distanceMeters: 1000, duration: '-', durationSeconds: 0 },
  };
  let value = hooks.render(() => usePassengerNavigationPresentation(params));
  assert.equal(value.isRoadRouteAvailable, false);
  assert.equal(value.displayedRouteDistance, '1 km');
  assert.equal(value.displayedRouteDuration, null);
  params.routeInfo = { ...params.routeInfo, duration: '5 min', durationSeconds: 300 };
  value = hooks.render(() => usePassengerNavigationPresentation(params));
  assert.equal(value.isRoadRouteAvailable, true);
  assert.equal(value.displayedRouteDuration, '5 min');
  hooks.unmount();
});

test('an expired request keeps its verified active passenger journey, including unpaid arrival', () => {
  const { hasOngoingAssignedPassengerTrip: active } = loader()('features/trip-request/assignedTripNavigation.ts');
  const request = { passengerId: 'p', tripId: 't', status: 'expired' };
  const trip = { id: 't', driverId: 'd', status: 'ongoing' };
  const booking = { passengerId: 'p', tripId: 't', status: 'accepted' };
  assert.equal(active(request, trip, booking, 'p'), true);
  assert.equal(active(request, trip, { ...booking, status: 'completed', droppedOff: true }, 'p'), true);
  for (const patch of [{ status: 'cancelled' }, { status: 'pending' }, { passengerId: 'other' }, { tripId: 'other' }, { cancelledAt: 'date' }]) {
    assert.equal(active(request, trip, { ...booking, ...patch }, 'p'), false);
  }
  assert.equal(active(request, { ...trip, status: 'completed' }, booking, 'p'), false);
  assert.equal(active(request, trip, booking, 'other'), false);
  assert.equal(active(request, undefined, booking, 'p'), false);
});

test('driver-only passenger confirmations show one short stage-specific status', () => {
  const { rideBookingStages, rideStageMessage } = loader()('features/ride-recovery/rideRecoveryPresentation.ts');
  const stages = rideBookingStages({ id: 'b', status: 'accepted' }, undefined, [], 'passenger', 'request');
  assert.equal(rideStageMessage(stages[0], 'passenger'), 'En attente de votre embarquement.');
  assert.equal(rideStageMessage(stages[1], 'passenger'), 'En attente de votre arrivée.');
  assert.ok(stages.every(stage => stage.readOnly && stage.unavailable));
});

test('an unusable road geometry cannot provide spoken turn instructions on a straight fallback', async () => {
  const hooks = hookHarness();
  const origin = { latitude: -4.3, longitude: 15.2 }, destination = { latitude: -4.4, longitude: 15.3 };
  const speech = [], steps = [], durations = [];
  const { useDriverNavigationRoute } = loader({
    react: hooks.react,
    '../../features/driver-navigation/navigationMap': { getSafeMapCoordinate: x => x,
      getSafeMapCoordinateList: x => x, getSafePolylineCoordinates: x => x, shouldUseDirectNearWaypointRoute: () => false },
    '@/store/api/googleMapsApi': { TravelMode: { DRIVING: 'driving' } },
    '@/utils/routeHelpers': { calculateDistance: () => 1 },
    '@/utils/navigation/routeProgress': { calculatePolylineDistanceMeters: () => 1000,
      trimPolylineFromCurrentPosition: () => ({ isRouteUsable: false }) },
  })('hooks/driver-navigation/useDriverNavigationRoute.ts');
  const params = { trip: { id: 't' }, tripDepartureCoordinate: origin, activeRouteDestination: destination,
    tripArrivalCoordinate: destination, isMountedRef: { current: true }, isKinshasaNavigationTrip: false,
    tripId: 't', routeSignature: 'route', routeFetchedRef: { current: false }, lastRouteFetchTimeRef: { current: 0 },
    beginRouteRequest: () => ({ attach() {}, isCurrent: () => true, finish() {} }),
    setIsLoadingRoute() {}, setIsReroutingRoute() {}, decodePolyline: () => [origin, destination],
    getDirections: () => ({ abort() {}, unwrap: async () => ({ routes: [{ overviewPolyline: 'bad',
      legs: [{ distance: 2000, duration: 500, steps: [{ htmlInstructions: 'Tournez à gauche' }] }] }] }) }),
    isTripOngoing: true, setRouteCoordinates() {}, setRouteDistanceMeters() {},
    setRouteDurationSeconds: value => durations.push(value), setTotalDistance() {}, setTotalDuration() {},
    currentLegIndex: 0, stepsRef: { current: [] }, currentStepIndexRef: { current: 0 },
    setSteps: value => steps.push(value), setCurrentStepIndex() {}, speakNavigationMessage: async text => speech.push(text),
    buildInstructionSpeech: () => 'Tournez à gauche', focusMapOnCoordinates() {}, routeCoordinatesRef: { current: [] },
  };
  await hooks.render(() => useDriverNavigationRoute(params)).fetchRoute({ announceReroute: true });
  assert.deepEqual(steps, [[]]);
  assert.deepEqual(durations, [null]);
  assert.deepEqual(speech, []);
  params.getDirections = () => ({ abort() {}, unwrap: async () => ({ routes: [] }) });
  await hooks.render(() => useDriverNavigationRoute(params)).fetchRoute({ announceReroute: true });
  assert.match(speech.at(-1), /Guidage indisponible/);
  assert.doesNotMatch(speech.at(-1), /Suivez la ligne/);
  hooks.unmount();
});
