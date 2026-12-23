const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { createApi } = require('@reduxjs/toolkit/query');
const { configureStore } = require('@reduxjs/toolkit');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

const started = { id: 'trip', status: 'ongoing', price: 2500, availableSeats: 2,
  departure: { name: 'Gombe', lat: -4.3, lng: 15.3 }, arrival: { name: 'Lemba', lat: -4.4, lng: 15.3 } };
const request = { id: 'request', status: 'pending', departureDateMax: '2099-01-01T11:00:00Z' };
const noop = () => {};
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};

function fixture(t, kind = 'request', platform = 'android') {
  const hooks = hookHarness();
  const calls = [], dialogs = [], routes = [], feedback = [];
  const state = { active: true, reads: 0, refreshes: 0, start: async () => started,
    accept: async () => ({ trip: { ...started, status: 'upcoming' } }),
    requestStart: async () => ({ trip: started }), refuse: async () => {} };
  const api = createApi({
    reducerPath: 'startTestApi', baseQuery: async () => { state.reads++; return { data: started }; },
    endpoints: builder => ({ getTripById: builder.query({ query: id => `/trips/${id}` }) }),
  });
  const store = configureStore({ reducer: { [api.reducerPath]: api.reducer },
    middleware: defaults => defaults().concat(api.middleware) });
  t.after(() => { hooks.unmount(); store.dispatch(api.util.resetApiState()); });
  const load = loader({
    'expo-router': { useLocalSearchParams: () => state.params ?? {} },
    react: { ...React, ...hooks.react },
    'react-native': { Platform: { OS: platform }, StyleSheet: { create: x => x } },
    '@/hooks/useAppIsActive': { useScreenIsActive: () => state.active },
    '@/store/hooks': { useAppDispatch: () => store.dispatch },
    '@/store/api/tripApi': { tripApi: api },
    '@/store/api/counterOfferApi': { useProposeCounterOfferMutation: () => [() => { throw Error('Unexpected conditional offer'); }, {}] },
    '@/services/analytics': { trackEvent: async () => {} },
    '@/services/driverNotifications': { dismissDriverDecision: async (...args) => calls.push(['dismiss', ...args]) },
    '@/services/nearbyRequestRefusal': { reportNearbyRequestRefusal: async (...args) => {
      calls.push(['report-refusal', ...args]); await state.refuse();
    } },
    '@/services/rideAlertSession': { acknowledgeRideAlerts: match => calls.push(['acknowledge', match]) },
    '@/utils/errorHelpers': {
      getApiErrorMessage: (_error, fallback) => fallback,
      isDailyPublicationLimitError: () => false, isDriverRequiredError: () => false,
      isPassengerKycRequiredError: () => false,
    },
  });
  const props = {
    trip: { ...started, status: 'upcoming' }, tripRequest: request, id: request.id,
    router: { replace: route => routes.push(route), push: route => routes.push(route) },
    showDialog: dialog => dialogs.push(dialog), showFeedback: (...args) => feedback.push(args),
    refetch: () => { state.refreshes++; throw new Error('Extra reads must not delay navigation'); },
    refreshAll: () => { state.refreshes++; throw new Error('Extra reads must not delay navigation'); },
    reconcileTripStatus: async () => null,
    startTrip: id => { calls.push(['start', id]); return { unwrap: () => state.start() }; },
    acceptTripRequest: payload => { calls.push(['accept', payload]); return { unwrap: () => state.accept() }; },
    startTripFromRequest: id => { calls.push(['request-start', id]); return { unwrap: () => state.requestStart() }; },
    directAcceptDepartureDate: new Date('2099-01-01T10:00:00Z'), canAcceptRequest: true,
    showDirectAcceptModal: false, setShowDirectAcceptModal: value => { props.showDirectAcceptModal = value; },
    compatibleActiveVehicles: [{ id: 'selected', isActive: true }], requestedVehicleType: 'car',
    directAcceptVehicle: { id: 'selected' }, directAcceptRequiresPassengerKyc: false,
    directAcceptDepartureLocation: null, directAcceptArrivalLocation: null,
    directAcceptDepartureReference: '', directAcceptArrivalReference: '', setAreDirectOptionsExpanded: noop,
  };
  const actionHook = kind === 'request'
    ? load('hooks/request-detail/useRequestDriverActions.ts').useRequestDriverActions
    : load('hooks/manage-trip/useManageTripActions.ts').useManageTripActions;
  return { state, props, hooks, calls, dialogs, routes, feedback,
    render: () => hooks.render(() => actionHook(props)),
    cached: () => api.endpoints.getTripById.select(started.id)(store.getState()).data,
  };
}

for (const platform of ['ios', 'android']) test(`${platform}: a rejected request names the conflicting trip without starting or accepting it`, async t => {
  const app = fixture(t, 'request', platform);
  const tripId = '00000000-0000-4000-8000-000000000002';
  app.props.userId = 'driver';
  app.state.accept = async () => { throw { data: { code: 'DRIVER_SCHEDULE_CONFLICT', conflict: {
    id: tripId, driverId: 'driver', kind: 'trip', departure: 'Départ prévu', arrival: 'Arrivée prévue',
    departureDate: '2099-01-01T09:00:00Z', status: 'upcoming',
  } } }; };
  await app.render().handleDirectAcceptTripRequest(false, true);
  assert.deepEqual(app.calls.map(call => call[0]), ['accept']);
  assert.deepEqual(app.routes, []); assert.match(app.dialogs[0].message, /Départ prévu/);
  app.dialogs[0].actions[0].onPress();
  assert.deepEqual(app.routes, [{ pathname: '/trip/manage/[id]', params: { id: tripId } }]);
});

for (const platform of ['ios', 'android']) test(`${platform}: conflict refusal uses the regular driver refusal, without cancelling another ride`, async t => {
  const app = fixture(t, 'request', platform); app.props.userId = 'driver';
  app.state.accept = async () => { throw { data: { code: 'DRIVER_SCHEDULE_CONFLICT' } }; };
  await app.render().handleDirectAcceptTripRequest(false, true);
  await app.dialogs[0].actions.find(action => /Refuser/.test(action.label)).onPress();
  assert.deepEqual(app.calls.filter(call => call[0] === 'report-refusal'), [['report-refusal', 'driver', 'request']]);
  assert.equal(app.calls.filter(call => call[0] === 'accept').length, 1);
  assert.deepEqual(app.routes, ['/(tabs)']);
});

for (const change of ['blur', 'unmount', 'account', 'assigned', 'expired', 'cancelled', 'another-request']) {
  test(`conflict refusal is ignored after ${change}`, async t => {
    const app = fixture(t); app.props.userId = 'driver';
    app.state.accept = async () => { throw { data: { code: 'DRIVER_SCHEDULE_CONFLICT' } }; };
    await app.render().handleDirectAcceptTripRequest(false, true);
    const refuse = app.dialogs[0].actions.find(action => /Refuser/.test(action.label)).onPress;
    if (change === 'blur') app.state.active = false;
    if (change === 'unmount') app.hooks.unmount();
    if (change === 'account') app.props.userId = 'another-driver';
    if (change === 'assigned') app.props.tripRequest = { ...request, selectedDriverId: 'another-driver' };
    if (change === 'expired') app.props.tripRequest = { ...request, departureDateMax: '2000-01-01T11:00:00Z' };
    if (change === 'cancelled') app.props.tripRequest = { ...request, status: 'cancelled' };
    if (change === 'another-request') { app.props.tripRequest = { ...request, id: 'other' }; app.props.id = 'other'; }
    if (change !== 'unmount') app.render();
    await refuse();
    assert.equal(app.calls.filter(call => call[0] === 'report-refusal').length, 0);
    assert.deepEqual(app.routes, []);
  });
}

test('refusal failure keeps the current request available to retry, with no false success navigation', async t => {
  const app = fixture(t); app.props.userId = 'driver';
  app.state.accept = async () => { throw { data: { code: 'DRIVER_SCHEDULE_CONFLICT' } }; };
  app.state.refuse = async () => { throw new Error('offline'); };
  await app.render().handleDirectAcceptTripRequest(false, true);
  await app.dialogs[0].actions.find(action => /Refuser/.test(action.label)).onPress();
  assert.deepEqual(app.routes, []);
  assert.equal(app.dialogs.at(-1).title, 'Refus non enregistré');
  app.state.refuse = async () => {};
  await app.render().handleDeclineTripRequest();
  assert.deepEqual(app.routes, ['/(tabs)']);
});

for (const action of ['edit', 'manage']) test(`schedule preview ${action} is scoped to this request and never commits a decision`, t => {
  const app = fixture(t);
  const id = '00000000-0000-4000-8000-000000000001', tripId = '00000000-0000-4000-8000-000000000002';
  app.props.id = id;
  app.props.userId = 'driver';
  app.props.tripRequest = { ...request, id, passengerId: 'passenger', driverScheduleConflict: {
    kind: 'trip', id: tripId, driverId: 'driver', departure: 'Gombe', arrival: 'Lemba',
    status: 'upcoming', departureDate: '2099-01-01T10:00:00Z',
  } };
  const preview = app.render();
  assert.equal(preview.scheduleConflict.route, 'Gombe → Lemba');
  preview.openScheduleConflict(action);
  preview.openScheduleConflict(action);
  assert.equal(app.routes.length, 1);
  assert.deepEqual(app.routes[0].params, { id: tripId, replyToRequestId: id, replyAsDriverId: 'driver',
    ...(action === 'edit' ? { openEdit: '1' } : { section: 'cancel' }) });
  app.state.active = false; app.render();
  app.state.active = true; app.props.tripRequest = { ...request, id, passengerId: 'passenger' };
  assert.equal(app.render().scheduleConflict, undefined);
  preview.openScheduleConflict(action);
  assert.equal(app.routes.length, 1);
  assert.deepEqual(app.calls, []);
});

test('inline acceptance stays on the confirmed request, without a second modal or an automatic departure', async t => {
  const app = fixture(t); app.props.refetch = () => { app.state.refreshes++; return Promise.resolve({}); };
  await app.render().handleDirectAcceptTripRequest(false, true);
  await app.render().handleDirectAcceptTripRequest(false, true);
  assert.deepEqual(app.calls.map(call => call[0]), ['accept']);
  assert.equal(app.state.refreshes, 1); assert.deepEqual(app.routes, []); assert.deepEqual(app.dialogs, []);
});

test('declining a nearby broadcast acknowledges only this driver/order, never a passenger cancellation', async t => {
  const app = fixture(t); app.props.userId = 'driver'; app.props.tripRequest = { ...request, passengerId: 'passenger' };
  const view = app.render(); view.handleDeclineTripRequest(); view.handleDeclineTripRequest();
  await new Promise(resolve => setImmediate(resolve));
  const predicate = app.calls.find(call => call[0] === 'acknowledge')[1];
  assert.equal(predicate({ recipientId: 'driver', kind: 'nearby', id: 'request' }), true);
  for (const alert of [{ recipientId: 'other', kind: 'nearby', id: 'request' }, { recipientId: 'driver', kind: 'booking', id: 'request' },
    { recipientId: 'driver', kind: 'nearby', id: 'other' }]) assert.equal(predicate(alert), false);
  assert.deepEqual(app.calls.filter(call => call[0] === 'dismiss'), [['dismiss', 'driver', 'nearby', 'request']]);
  assert.deepEqual(app.calls.filter(call => call[0] === 'report-refusal'), [['report-refusal', 'driver', 'request']]);
  assert.deepEqual(app.routes, ['/(tabs)']);
});

test('pickup is an explicit single start for the assigned driver, with direct ongoing-navigation reuse', async t => {
  for (const status of ['upcoming', 'ongoing']) {
    const app = fixture(t); app.props.userId = 'driver';
    app.props.tripRequest = { ...request, status: 'driver_selected', tripId: 'trip' };
    app.props.assignedTrip = { ...started, driverId: 'driver', status };
    const view = app.render(); await Promise.all([view.handleGoPickup(), view.handleGoPickup()]);
    assert.deepEqual(app.calls, status === 'upcoming' ? [['start', 'trip']] : []);
    assert.deepEqual(app.routes, ['/trip/navigate/trip']); assert.deepEqual(app.dialogs, []);
  }
});

test('pickup refuses a wrong driver, wrong trip or closed course', async t => {
  for (const patch of [{ driverId: 'other' }, { id: 'other' }, { status: 'completed' }, { status: 'cancelled' }]) {
    const app = fixture(t); app.props.userId = 'driver'; app.props.tripRequest = { ...request, tripId: 'trip' };
    app.props.assignedTrip = { ...started, driverId: 'driver', ...patch };
    await app.render().handleGoPickup(); assert.deepEqual(app.routes, []); assert.deepEqual(app.calls, []);
  }
});

for (const platform of ['ios', 'android']) {
  test(`${platform}: accept and start opens guidance after the acceptance modal closes, without another dialog or read`, async t => {
    const app = fixture(t, 'request', platform);
    app.props.showDirectAcceptModal = true;
    await app.render().handleDirectAcceptTripRequest(true);
    assert.deepEqual(app.routes, []);
    const view = app.render();
    if (platform === 'ios') {
      assert.deepEqual(app.routes, [], 'wait for the native dismissal, not a guessed timer');
      await view.handleDirectAcceptTripRequest(true);
      assert.equal(app.calls.length, 2, 'no second acceptance during the dismissal');
      view.onDirectAcceptModalDismiss();
      view.onDirectAcceptModalDismiss();
    }
    assert.deepEqual(app.routes, ['/trip/navigate/trip']);
    assert.deepEqual(app.calls.map(call => call[0]), ['accept', 'start']);
    assert.equal(app.calls[0][1].payload.vehicleId, 'selected');
    assert.deepEqual(app.cached(), started, 'cache uses the started trip, not the upcoming acceptance result');
    assert.equal(app.dialogs.length, 0);
    assert.equal(app.state.reads, 0);
    assert.equal(app.state.refreshes, 0);
  });
}

test('iOS also navigates when the modal was dismissed before the start response arrived', async t => {
  const app = fixture(t, 'request', 'ios'), pending = deferred();
  app.props.showDirectAcceptModal = true;
  app.state.start = () => pending.promise;
  const operation = app.render().handleDirectAcceptTripRequest(true);
  await Promise.resolve(); await Promise.resolve();
  app.render().onDirectAcceptModalDismiss();
  assert.equal(app.routes.length, 0);
  pending.resolve(started); await operation;
  assert.deepEqual(app.routes, ['/trip/navigate/trip']);
});

for (const platform of ['ios', 'android']) {
  test(`${platform}: accept without start opens management after dismissal, with no duplicate success dialog`, async t => {
    const app = fixture(t, 'request', platform);
    app.props.showDirectAcceptModal = true;
    await app.render().handleDirectAcceptTripRequest(false);
    assert.deepEqual(app.routes, []);
    const view = app.render();
    if (platform === 'ios') {
      assert.deepEqual(app.routes, []); view.onDirectAcceptModalDismiss(); view.onDirectAcceptModalDismiss();
    }
    assert.deepEqual(app.routes, ['/trip/manage/trip']);
    assert.deepEqual(app.calls.map(call => call[0]), ['accept']);
    assert.equal(app.dialogs.length, 0); assert.equal(app.cached().status, 'upcoming');
    assert.equal(app.state.reads, 0);
  });
}

for (const kind of ['request', 'manage']) for (const platform of ['ios', 'android']) {
  test(`${kind}/${platform}: one tap starts directly and duplicate taps do not repeat the mutation`, async t => {
    const app = fixture(t, kind, platform), pending = deferred();
    app.state.start = () => pending.promise;
    app.state.requestStart = async () => ({ trip: await pending.promise });
    const view = app.render();
    const start = kind === 'request' ? view.handleStartTripFromRequest : view.handleStartTrip;
    const operation = start(); await start();
    assert.equal(app.calls.length, 1);
    assert.equal(app.routes.length, 0);
    pending.resolve(started); await operation; await start();
    assert.deepEqual(app.routes, ['/trip/navigate/trip']);
    assert.equal(app.dialogs.length, 0, 'no confirmation or success dialog');
    assert.deepEqual(app.feedback, []);
    assert.deepEqual(app.cached(), started);
    assert.equal(app.state.refreshes, 0);
  });
}

test('a reconciled server-confirmed start also navigates after an ambiguous transport error, without resending start', async t => {
  const app = fixture(t, 'manage');
  app.state.start = async () => { throw new Error('timeout'); };
  app.props.reconcileTripStatus = async (_error, statuses) => {
    assert.deepEqual(statuses, ['ongoing']); return started;
  };
  await app.render().handleStartTrip();
  assert.deepEqual(app.routes, ['/trip/navigate/trip']);
  assert.equal(app.calls.length, 1);
});

for (const status of ['ongoing', 'cancelled']) test(`manage start conflict uses a fresh ${status} snapshot before choosing navigation`, async t => {
  const app = fixture(t, 'manage');
  const { reconcileTripMutation } = loader()('utils/tripStartReconciliation.ts');
  app.state.start = async () => { throw { status: 400, data: { message: 'Le statut du trajet a changé. Actualisez-le avant de réessayer.' } }; };
  let reads = 0;
  app.props.reconcileTripStatus = (error, expectedStatuses) => reconcileTripMutation({
    error, expectedStatuses, tripId: 'trip', refetch: async () => { reads++; return { data: { ...started, status } }; },
  });
  await app.render().handleStartTrip();
  assert.equal(reads, 1); assert.equal(app.calls.length, 1);
  assert.deepEqual(app.routes, status === 'ongoing' ? ['/trip/navigate/trip'] : []);
  assert.equal(app.feedback.length, status === 'ongoing' ? 0 : 1);
});

for (const kind of ['request', 'manage']) {
  test(`${kind}: start failure stays on the current screen, reports an error and allows retry`, async t => {
    const app = fixture(t, kind);
    app.state.start = app.state.requestStart = async () => { throw new Error('offline'); };
    const view = app.render();
    const start = kind === 'request' ? view.handleStartTripFromRequest : view.handleStartTrip;
    await start();
    assert.deepEqual(app.routes, []);
    assert.equal(app.cached(), undefined);
    if (kind === 'manage') assert.equal(app.feedback[0][0], 'error');
    else assert.equal(app.dialogs.at(-1).variant, 'danger');
    app.state.start = async () => started;
    app.state.requestStart = async () => ({ trip: started });
    await start();
    assert.deepEqual(app.routes, ['/trip/navigate/trip']);
  });
}

test('a failed acceptance cannot start a trip or open navigation', async t => {
  const app = fixture(t);
  app.state.accept = async () => { throw new Error('refused'); };
  await app.render().handleDirectAcceptTripRequest(true);
  assert.deepEqual(app.calls.map(call => call[0]), ['accept']);
  assert.deepEqual(app.routes, []);
  assert.equal(app.cached(), undefined);
  assert.equal(app.dialogs.at(-1).variant, 'danger');
});

test('iOS dismissal after leaving the screen cannot open a queued navigation', async t => {
  const app = fixture(t, 'request', 'ios');
  app.props.showDirectAcceptModal = true;
  await app.render().handleDirectAcceptTripRequest(true);
  const view = app.render();
  app.state.active = false;
  app.render();
  view.onDirectAcceptModalDismiss();
  assert.deepEqual(app.routes, []);
  assert.equal(app.cached(), undefined);
});

test('two rapid accept-and-start taps send only one acceptance and one start', async t => {
  const app = fixture(t), pending = deferred();
  app.state.accept = () => pending.promise;
  const view = app.render();
  const first = view.handleDirectAcceptTripRequest(true);
  await view.handleDirectAcceptTripRequest(true);
  assert.deepEqual(app.calls.map(call => call[0]), ['accept']);
  pending.resolve({ trip: { ...started, status: 'upcoming' } });
  await first;
  assert.deepEqual(app.calls.map(call => call[0]), ['accept', 'start']);
  assert.deepEqual(app.routes, ['/trip/navigate/trip']);
});

for (const change of ['unmount', 'blur', 'different-trip']) {
  test(`a late start response after ${change} cannot redirect another screen or seed its cache`, async t => {
    const app = fixture(t, 'manage'), pending = deferred();
    app.state.start = () => pending.promise;
    const operation = app.render().handleStartTrip();
    if (change === 'unmount') app.hooks.unmount();
    if (change === 'blur') { app.state.active = false; app.render(); }
    if (change === 'different-trip') { app.props.trip = { ...started, id: 'other' }; app.render(); }
    pending.resolve(started); await operation;
    assert.deepEqual(app.routes, []);
    assert.equal(app.cached(), undefined);
  });
}


test('refusal waits for confirmation; a network failure stays retryable without stopping the alert', async t => {
  const app = fixture(t); app.props.userId = 'driver'; app.props.tripRequest = { ...request, passengerId: 'passenger' };
  app.state.refuse = async () => { throw Error('offline'); };
  await app.render().handleDeclineTripRequest();
  assert.deepEqual(app.routes, []); assert.equal(app.dialogs.length, 1);
  assert.deepEqual(app.calls.map(c => c[0]), ['report-refusal']);
  const pending = deferred(); app.state.refuse = () => pending.promise;
  const work = app.render().handleDeclineTripRequest(); await app.render().handleDeclineTripRequest();
  assert.deepEqual(app.routes, []);
  pending.resolve(); await work;
  assert.deepEqual(app.routes, ['/(tabs)']);
  assert.equal(app.calls.filter(c => c[0] === 'report-refusal').length, 2);
});

test('pending price withdrawal shows progress, serializes taps and acknowledges its dispatch invitation too', async t => {
  const app = fixture(t), waiting = deferred(); app.props.userId = 'driver';
  app.props.tripRequest = { ...request, passengerId: 'passenger', status: 'offers_received',
    offers: [{ id: 'offer', driverId: 'driver', status: 'pending' }] };
  app.state.refuse = () => waiting.promise;
  const work = app.render().handleDeclineTripRequest();
  assert.equal(app.render().isDecliningTripRequest, true);
  await app.render().handleDeclineTripRequest();
  assert.equal(app.calls.length, 1);
  waiting.resolve(); await work;
  assert.equal(app.render().isDecliningTripRequest, false);
  const match = app.calls.find(c => c[0] === 'acknowledge')[1];
  assert.equal(match({ recipientId: 'driver', kind: 'dispatch', data: { tripRequestId: 'request' } }), true);
  assert.equal(match({ recipientId: 'other', kind: 'dispatch', data: { tripRequestId: 'request' } }), false);
  assert.deepEqual(app.routes, ['/(tabs)']);
});

test('failed withdrawal retains the pending price and does not navigate or acknowledge an alert', async t => {
  const app = fixture(t); app.props.userId = 'driver';
  app.props.tripRequest = { ...request, passengerId: 'passenger', offers: [{ driverId: 'driver', status: 'pending' }] };
  app.state.refuse = async () => { throw Error('offline'); };
  await app.render().handleDeclineTripRequest();
  assert.equal(app.render().isDecliningTripRequest, false);
  assert.equal(app.dialogs.at(-1).title, 'Retrait non confirmé');
  assert.equal(app.props.tripRequest.offers[0].status, 'pending');
  assert.deepEqual(app.calls.map(c => c[0]), ['report-refusal']);
  assert.deepEqual(app.routes, []);
});
