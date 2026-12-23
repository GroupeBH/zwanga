const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const load = loader();
const { recentDriverFix, remoteRideState } = load('features/passenger-navigation/remoteRideState.ts');
const { rideBookingStages } = load('features/ride-recovery/rideRecoveryPresentation.ts');
const booking = { id: 'b', tripId: 't', passengerId: 'owner', isGuestRide: true, status: 'accepted' };
const trip = { id: 't', status: 'ongoing' };

test('driver tracking follows the single guest booking, including on a shared trip', () => {
  const status = changes => remoteRideState({ ...booking, ...changes }, trip, 'owner');
  assert.equal(status({}).live, true);
  assert.equal(status({ pickedUp: true }).status, 'Invité à bord');
  assert.equal(status({ droppedOffAt: '2026-12-21' }).status, 'Arrivée confirmée');
  for (const changes of [{ isGuestRide: false }, { passengerId: 'other' }, { tripId: 'other' },
    { status: 'cancelled' }, { status: 'pending' }, { status: 'completed' },
    { droppedOff: true }, { droppedOffAt: '2026-12-21' }, { droppedOffConfirmedByPassenger: true }])
    assert.equal(status(changes).live, false);
  assert.equal(remoteRideState(booking, { ...trip, status: 'upcoming' }, 'owner').live, false);
  assert.equal(recentDriverFix(100_000, 219_999), true);
  for (const value of [null, undefined, NaN, 100_000, 226_000]) assert.equal(recentDriverFix(value, 220_000), false);
});

test('a guest driver interruption is not mistaken for an upcoming departure', () => {
  const aboard = { ...booking, pickedUp: true };
  const paused = { ...trip, status: 'upcoming', interruptionRequest: { status: 'confirmed' } };
  assert.equal(remoteRideState(aboard, paused, 'owner').status, 'Trajet en pause');
  assert.equal(remoteRideState(aboard, paused, 'other').pause, null);
  assert.equal(remoteRideState({ ...aboard, droppedOff: true }, paused, 'owner').pause, null);
  assert.equal(remoteRideState(aboard, { ...trip, interruptionRequest: { status: 'pending' } }, 'owner').status, 'Arrêt demandé');
});

test('guest stages remain driver-only offline, including a stale passenger arrival prompt', () => {
  const snapshot = { confirmationMode: 'shared', arrivalAssistance: { id: 'old', canAccept: true, expiresAt: '2099-01-01' } };
  const stages = rideBookingStages({ ...booking, pickedUp: true }, snapshot, [], 'passenger', null, true);
  assert.ok(stages.every(s => s.readOnly && s.unavailable && !s.arrivalPromptId));
  const driver = rideBookingStages(booking, undefined, [], 'driver');
  assert.ok(driver[0].driverOnly && !driver[0].unavailable);
  assert.ok(!rideBookingStages({ ...booking, isGuestRide: false }, undefined, [], 'passenger')[0].driverOnly);
});

test('live guest monitor filters foreign, stale and out-of-order positions and refreshes stages without passenger actions', async t => {
  const hooks = hookHarness(), samples = [], calls = [];
  let onLocation, onProgress;
  const socket = {
    joinTrip: async id => calls.push('join:' + id),
    leaveTrip: id => calls.push('leave:' + id),
    requestDriverLocation: async id => calls.push('read:' + id),
    subscribeToConnectionState: () => () => {},
    subscribeToErrors: () => () => {},
    subscribeToDriverLocation: cb => { onLocation = cb; return () => calls.push('unsubscribe'); },
    subscribeToBookingAutoProgress: cb => { onProgress = cb; return () => {}; },
  };
  const { usePassengerNavigationTracking } = loader({ react: hooks.react,
    '@/services/trackingSocket': { trackingSocket: socket },
  })('hooks/passenger-navigation/usePassengerNavigationTracking.ts');
  const props = { isScreenActive: true, isTripOngoing: true, tripId: trip.id, trip, bookingId: booking.id, remote: true,
    routeFetchedRef: { current: true }, routeSignatureRef: { current: 'same' }, passengerRouteSignature: 'same',
    isMountedRef: { current: true }, lastAcceptedDriverCoordinateRef: { current: null },
    lastAcceptedDriverTimestampRef: { current: null }, setIsSocketConnected() {}, setLastUpdate() {},
    setDriverLocation: update => samples.push(update(null)), refetchBooking: () => calls.push('booking'),
    refetchTrip: () => calls.push('trip'), presentBoardedNotice: () => assert.fail('unexpected prompt'),
    presentArrivalModal: () => assert.fail('unexpected modal') };
  hooks.render(() => usePassengerNavigationTracking(props));
  await Promise.resolve();
  const timestamp = Date.now();
  const emit = (age, tripId = 't') => onLocation({ tripId, coordinates: [15.31, -4.32],
    updatedAt: age == null ? null : new Date(timestamp - age).toISOString() });
  emit(0, 'wrong'); emit(125_000); emit(-60_000); emit(null);
  assert.equal(samples.length, 0);
  emit(0); emit(1000);
  assert.deepEqual(samples, [{ latitude: -4.32, longitude: 15.31 }]);
  onProgress({ tripId: 't', events: [{ bookingId: 'other', type: 'pickup_confirmed' }] });
  for (const type of ['pickup_confirmed', 'dropoff_confirmed'])
    onProgress({ tripId: 't', events: [{ bookingId: 'b', type }] });
  hooks.render(() => usePassengerNavigationTracking({ ...props, isTripOngoing: false }));
  emit(-1000);
  assert.equal(samples.length, 1);
  assert.deepEqual(calls, ['join:t', 'read:t', 'booking', 'trip', 'booking', 'trip', 'leave:t', 'unsubscribe']);
  hooks.unmount();
});

test('remote screen shows only a fresh driver fix and switches to details at drop-off', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 300_000 });
  const hooks = hookHarness();
  const { GuestRideMonitor } = loader({
    react: hooks.react,
    'react-native': { View: 'View', Text: 'Text', StatusBar: 'StatusBar', Pressable: 'Button',
      ScrollView: 'ScrollView', StyleSheet: { create: styles => styles } },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/features/navigation/NavigationLoading': { NavigationLoading: 'Loading' },
    '@/store/api/guestRidesApi': {},
    '@/store/api/tripApi': {},
    '@/features/guest-rides/RidePause': { RidePause: 'Pause' },
    './PassengerNavigationMap': { PassengerNavigationMap: 'Map' },
  })('features/passenger-navigation/GuestRideMonitor.tsx');
  const point = { latitude: -4.3, longitude: 15.3 };
  const actions = [];
  const model = {
    data: { booking: { ...booking }, trip, passengerId: 'owner', insets: { top: 0, bottom: 0 },
      isScreenActive: true, isOnline: true, router: { push: path => actions.push(path) } },
    state: { lastUpdate: new Date(), isNavigationMapReady: true, isNativeMapReady: true,
      mapRef: { current: { animateCamera: ({ center }) => actions.push(center) } } },
    driverCamera: { displayedDriverLocation: point },
  };
  const flatten = node => !node?.props ? [] : [node, ...[node.props.children].flat().flatMap(flatten)];
  const render = () => {
    const nodes = flatten(hooks.render(() => GuestRideMonitor({ model })));
    return {
      marker: nodes.find(n => n.type === 'Map')?.props.driverCamera.displayedDriverLocation,
      buttons: nodes.filter(n => n.type === 'Button').map(n => n.props),
      labels: nodes.filter(n => n.type === 'Text').map(n => n.props.children),
    };
  };
  const live = render();
  assert.deepEqual(live.marker, point);
  assert.deepEqual(live.buttons.map(b => b.accessibilityLabel), ['Retour', 'Recentrer sur le conducteur']);
  live.buttons[1].onPress();
  t.mock.timers.tick(120_000);
  assert.equal(render().marker, null);
  assert.equal(render().buttons.length, 1);
  model.state.lastUpdate = new Date();
  model.data.isOnline = false;
  assert.equal(render().marker, null);
  model.data.isOnline = true;
  assert.deepEqual(render().marker, point);
  model.data.booking.droppedOff = true;
  const ended = render();
  assert.equal(ended.marker, null);
  assert.ok(ended.labels.includes('Arrivée confirmée'));
  ended.buttons.find(b => b.children?.props?.children === 'Détails et paiement').onPress();
  assert.deepEqual(actions, [point, '/trip/t']);
  model.data.passengerId = 'other';
  assert.equal(render().marker, undefined);
  assert.equal(render().buttons.length, 1);
  hooks.unmount();
});
