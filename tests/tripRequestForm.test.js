const test = require('node:test');
const assert = require('node:assert/strict');
const { configureStore, findNonSerializableValue } = require('@reduxjs/toolkit');
const { createApi, skipToken } = require('@reduxjs/toolkit/query');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const tick = () => new Promise((resolve) => setImmediate(resolve));
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const model = loader()('features/trip-request/requestFormModel.ts');
const slice = loader()('store/slices/requestDraftsSlice.ts');

test('drafts preserve defaults, remain serializable and are isolated per form', () => {
  const first = slice.createRequestDraft(1_900_000_000_000, 40);
  assert.equal(first.numberOfSeats, 1);
  assert.equal(first.hasSpecifiedNumberOfSeats, false);
  assert.equal(first.requestPaymentMode, 'cash');
  assert.equal(first.maxPricePerSeat, '');
  assert.equal(first.timePreset, 'custom');
  assert.equal(first.hasChosenDepartureTime, false);
  let state = slice.default(undefined, slice.initializeRequestDraft({ id: 'a', draft: first }));
  state = slice.default(state, slice.initializeRequestDraft({ id: 'b', draft: first }));
  state = slice.default(state, slice.changeRequestDraft({ id: 'a', change: { field: 'maxPricePerSeat', value: '2500' } }));
  state = slice.default(state, slice.initializeRequestDraft({ id: 'a', draft: first }));
  assert.equal(state.byId.a.maxPricePerSeat, '2500');
  assert.equal(state.byId.b.maxPricePerSeat, '');
  assert.equal(findNonSerializableValue(state), false);
  assert.deepEqual(JSON.parse(JSON.stringify(state)), state);
});

test('closed drafts cannot be resurrected and logout/account reset removes all drafts', () => {
  const open = () => slice.default(undefined, slice.initializeRequestDraft({ id: 'a', draft: slice.createRequestDraft(100, 40) }));
  let state = slice.default(open(), slice.discardRequestDraft('a'));
  state = slice.default(state, slice.changeRequestDraft({ id: 'a', change: { field: 'departureManualAddress', value: 'Late result' } }));
  assert.deepEqual(state.byId, {});
  for (const type of ['auth/logout', 'auth/performLogout/fulfilled', 'auth/performLogout/rejected', 'requestDrafts/resetRequestDrafts']) {
    assert.deepEqual(slice.default(open(), { type }).byId, {});
  }
});

test('draft hook applies consecutive functional updates to current Redux state and stores dates as numbers', () => {
  const store = configureStore({ reducer: { requestDrafts: slice.default } });
  const hooks = hookHarness('draft-a');
  const { useRequestDraft } = loader({
    react: hooks.react,
    'react-redux': { useStore: () => store },
    '@/store/hooks': { useAppDispatch: () => store.dispatch, useAppSelector: (selector) => selector(store.getState()) },
  })('hooks/trip-request/useRequestDraft.ts');
  const draft = hooks.render(useRequestDraft);
  draft.setNumberOfSeats((value) => value + 1);
  draft.setNumberOfSeats((value) => value + 1);
  const date = new Date('2030-09-11T12:30:00Z');
  draft.setDepartureDateMin(date);
  draft.setDepartureReference('Devant la pharmacie');
  draft.setArrivalReference('Portail bleu');
  const updated = hooks.render(useRequestDraft);
  assert.equal(updated.numberOfSeats, 3);
  assert.equal(updated.setNumberOfSeats, draft.setNumberOfSeats);
  assert.equal(updated.departureDateMin.getTime(), date.getTime());
  assert.equal(updated.departureReference, 'Devant la pharmacie');
  assert.equal(updated.arrivalReference, 'Portail bleu');
  assert.equal(store.getState().requestDrafts.byId['draft-a'].departureDateMinMs, date.getTime());
  assert.equal(findNonSerializableValue(store.getState()), false);
  hooks.unmount();
  draft.setDepartureManualAddress('Late update');
  assert.deepEqual(store.getState().requestDrafts.byId, {});
});

test('manual budget permits submission without an estimate, but known vehicle capacity still applies', () => {
  assert.equal(model.getRequestBudgetState('', false).canSubmitRequestDetails, false);
  assert.equal(model.getRequestBudgetState('2000', false).canSubmitRequestDetails, false);
  assert.equal(model.getRequestBudgetState('invalid', true).canSubmitRequestDetails, false);
  const manual = model.getRequestBudgetState('2500', true);
  assert.equal(manual.canSubmitRequestDetails, true);
  assert.equal(manual.budgetValue * 2, 5000);
  const estimate = { recommendedPricePerSeat: 3000, availableForRequestedSeats: true };
  assert.equal(model.getRequestBudgetState('', false, estimate).budgetValue, 3000);
  assert.equal(model.getRequestBudgetState('2500', true, estimate).budgetValue, 2500);
  assert.equal(model.getRequestBudgetState('2500', true, { ...estimate, recommendedPricePerSeat: null }).canSubmitRequestDetails, true);
  assert.equal(model.getRequestBudgetState('2500', true, { ...estimate, availableForRequestedSeats: false }).canSubmitRequestDetails, false);
});

test('only a valid, current recommendation can become the confirmed displayed price', () => {
  const option = { recommendedPricePerSeat: 1945, availableForRequestedSeats: true };
  for (const draft of ['', '1945', '5000']) {
    const state = model.getRequestBudgetState(draft, false, option);
    assert.equal(state.canSubmitRequestDetails, true);
    assert.equal(state.budgetValue, 2500);
  }
  for (const price of [null, 0, -1, NaN, Infinity]) {
    const state = model.getRequestBudgetState('5000', false, { ...option, recommendedPricePerSeat: price });
    assert.equal(state.canSubmitRequestDetails, false);
    assert.equal(state.budgetValue, 0);
  }
  const invalidManual = model.getRequestBudgetState('invalid', true, option);
  assert.equal(invalidManual.canSubmitRequestDetails, false);
  assert.equal(invalidManual.budgetValue, 0);
});

test('vehicle recommendation endpoint shares identical reads in RTK Query and separates distinct routes', async () => {
  const calls = [];
  const baseApi = createApi({ reducerPath: 'testApi', baseQuery: async (args) => {
    calls.push(args);
    return { data: { options: [], distanceMeters: 1200 } };
  }, endpoints: () => ({}) });
  const api = loader({ './baseApi': { baseApi }, './tripApi': { mapServerTripToClient: (value) => value } })('store/api/tripRequestApi.ts').tripRequestApi;
  const store = configureStore({ reducer: { [api.reducerPath]: api.reducer }, middleware: (defaults) => defaults().concat(api.middleware) });
  const args = { departureLocation: 'Gombe', arrivalLocation: 'Limete' };
  const endpoint = api.endpoints.tripRequestVehicleOptions;
  const first = store.dispatch(endpoint.initiate(args));
  const duplicate = store.dispatch(endpoint.initiate({ ...args }));
  try {
    await Promise.all([first.unwrap(), duplicate.unwrap()]);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], { url: '/trip-requests/vehicle-options', method: 'POST', body: args });
    const other = store.dispatch(endpoint.initiate({ ...args, arrivalLocation: 'Lemba' }));
    await other.unwrap();
    other.unsubscribe();
    assert.equal(calls.length, 2);
  } finally {
    first.unsubscribe(); duplicate.unsubscribe();
    store.dispatch(api.util.resetApiState());
  }
});

test('recommendation hook debounces changes and never displays cached data from the previous route', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const hooks = hookHarness();
  let receivedArgs, retries = 0;
  const old = { options: [{ vehicleType: 'car' }], distanceMeters: 1000 };
  const { useRequestVehicleOptions } = loader({
    react: hooks.react,
    'react-native': { InteractionManager: { runAfterInteractions: (callback) => { callback(); return { cancel() {} }; } } },
    '@/store/api/tripRequestApi': { useTripRequestVehicleOptionsQuery: (args) => {
      receivedArgs = args;
      return { currentData: old, isFetching: false, isError: false, refetch: () => retries++ };
    } },
  })('hooks/trip-request/useRequestVehicleOptions.ts');
  let options = { departureAddress: 'Gombe', arrivalAddress: 'Limete', departureReference: '', arrivalReference: '', departureLocation: null, arrivalLocation: null, numberOfSeats: 1, hasSpecifiedNumberOfSeats: false };
  let result = hooks.render(() => useRequestVehicleOptions(options));
  assert.equal(receivedArgs, skipToken);
  assert.deepEqual(result.vehicleOptions, []);
  t.mock.timers.tick(250);
  result = hooks.render(() => useRequestVehicleOptions(options));
  assert.equal(receivedArgs.arrivalLocation, 'Limete');
  assert.equal(Object.hasOwn(receivedArgs, 'numberOfSeats'), false);
  assert.equal(result.vehicleOptions, old.options);
  options = { ...options, arrivalAddress: 'Lemba', numberOfSeats: 2, hasSpecifiedNumberOfSeats: true };
  result = hooks.render(() => useRequestVehicleOptions(options));
  assert.deepEqual(result.vehicleOptions, []);
  result.retryVehicleOptions();
  assert.equal(retries, 0);
  t.mock.timers.tick(250);
  result = hooks.render(() => useRequestVehicleOptions(options));
  assert.equal(receivedArgs.numberOfSeats, 2);
  result.retryVehicleOptions();
  assert.equal(retries, 1);
  hooks.unmount();
});

test('shared manual geocoding debounces typing, aborts obsolete reads and ignores their late results', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const hooks = hookHarness();
  const first = deferred(), second = deferred();
  let aborted = 0;
  const requests = [], selections = [];
  const geocode = (args) => {
    requests.push(args);
    return { unwrap: () => requests.length === 1 ? first.promise : second.promise, abort: () => aborted++ };
  };
  const { useManualAddressGeocode } = loader({ react: hooks.react, '@/store/api/googleMapsApi': { useGeocodeMutation: () => [geocode] } })('hooks/useManualAddressGeocode.ts');
  let address = 'Gare Centrale';
  const render = () => hooks.render(() => useManualAddressGeocode({ enabled: true, address, selection: null, onResolved: (value) => selections.push(value) }));
  render();
  t.mock.timers.tick(649);
  assert.equal(requests.length, 0);
  t.mock.timers.tick(1);
  address = 'UPN';
  render();
  assert.equal(aborted, 1);
  t.mock.timers.tick(650);
  first.resolve({ lat: -4.31, lng: 15.31 });
  await tick();
  assert.equal(selections.length, 0);
  second.resolve({ lat: -4.41, lng: 15.25 });
  await tick();
  assert.equal(selections.length, 1);
  assert.equal(selections[0].title, 'UPN');
  assert.equal(render()[0], 'found');
  hooks.unmount();
});

test('leaving the address field before its debounce ends does not launch a request', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const hooks = hookHarness();
  let requests = 0;
  const geocode = () => { requests++; throw new Error('Unexpected request'); };
  const { useManualAddressGeocode } = loader({ react: hooks.react, '@/store/api/googleMapsApi': { useGeocodeMutation: () => [geocode] } })('hooks/useManualAddressGeocode.ts');
  hooks.render(() => useManualAddressGeocode({ enabled: true, address: 'Gombe', selection: null, onResolved() {} }));
  hooks.unmount();
  t.mock.timers.tick(1000);
  assert.equal(requests, 0);
});

function submissionHarness({ create, list = () => Promise.resolve([]), verified = true, dispatchEnabled = false, addressResolver }) {
  const hooks = hookHarness();
  const dialogs = [], routes = [], permissionOffers = [];
  const identityChecks = [];
  const identity = { isIdentityVerified: verified, checkIdentity: (...args) => identityChecks.push(args), refreshKycStatus() {} };
  const { useRequestSubmission } = loader({
    '@/hooks/useGuestRideAvailability': { useGuestRideAvailability: eligible => eligible },
    ...(addressResolver ? { '@/services/sharedRouteAddresses': { resolveSharedRouteAddresses: addressResolver } } : {}),
    react: hooks.react,
    'expo-router': { useRouter: () => ({ replace: (route) => routes.push(route) }) },
    '@/components/ui/DialogProvider': { useDialog: () => ({ showDialog: (dialog) => dialogs.push(dialog) }) },
    '@/hooks/useIdentityCheck': { useIdentityCheck: () => identity },
    '@/services/analytics': { trackEvent: async () => {} },
    '@/services/tripLocationPermission': { offerTripLocationPermission: (...args) => permissionOffers.push(args) },
    '@/constants/network': { MUTATION_RECONCILIATION_DELAYS_MS: [0, 0] },
    '@/utils/requestNavigation': { getTripRequestDetailHref: (id) => '/request/' + id },
    '@/store/api/driverDispatchApi': { useDriverDispatchStatusQuery: () => ({ data: { enabled: dispatchEnabled } }) },
    '@/store/api/tripRequestApi': {
      useCreateTripRequestMutation: () => [(args) => ({ unwrap: () => create(args) }), { isLoading: false }],
      useLazyGetMyTripRequestsQuery: () => [() => ({ unwrap: list })],
    },
  })('hooks/trip-request/useRequestSubmission.ts');
  const min = new Date(Date.now() + 300_000), max = new Date(min.getTime() + 2_400_000);
  const props = {
    ...slice.createRequestDraft(min.getTime(), 40),
    hasChosenDepartureTime: true,
    departureAddress: 'Gombe', arrivalAddress: 'Limete', hasDepartureAddress: true, hasArrivalAddress: true,
    departureReference: 'Devant la pharmacie', arrivalReference: 'Portail bleu',
    canSubmitRequestDetails: true, budgetValue: 2500, hasEditedBudget: true,
    selectedVehicleOptionUnavailable: false,
    getCurrentDepartureWindow: () => ({ min, max, flex: 40 }),
    setDepartureDateMin() {}, setFlexibilityMinutes() {}, setRequestFormStep() {}, setAddressSectionStep() {},
  };
  return { hooks, dialogs, routes, permissionOffers, props, identity, identityChecks, render: () => hooks.render(() => useRequestSubmission(props)) };
}

test('guest ride submits once, keeps the chosen pickup and payment, and never asks for organizer GPS', async t => {
  const sent = [];
  const app = submissionHarness({ create: async body => { sent.push(body); return { id: 'guest' }; } });
  t.after(() => app.hooks.unmount());
  const guest = { name: '  Béa  Test ', phone: '081 000 0000', consent: false };
  app.render().traveller.change(guest);
  await app.render().handleCreateRequest();
  assert.equal(sent.length, 0);
  assert.match(app.dialogs.at(-1).message, /partage/);
  app.render().traveller.change({ ...guest, consent: true });
  const form = app.render();
  await Promise.all([form.handleCreateRequest(), form.handleCreateRequest()]);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].guestPassenger, { name: 'Béa Test', phone: '+243810000000', consent: true });
  assert.equal(sent[0].departureLocation, 'Gombe');
  assert.equal(sent[0].paymentMode, app.props.requestPaymentMode);
  assert.ok(!JSON.stringify(sent[0].description || '').includes('Béa'));
  assert.deepEqual(app.routes, ['/request/guest']);
  assert.deepEqual(app.permissionOffers, []);
});

test('a guest refusal keeps the chosen traveller without creating a personal ride or retrying', async t => {
  for (const [status, code, message] of [
    [503, 'GUEST_RIDES_UNAVAILABLE', /trajets pour un invité sont indisponibles/],
    [400, 'GUEST_TEST_RECIPIENT_REQUIRED', /numéro invité prévu/],
  ]) {
    const sent = [];
    const app = submissionHarness({ create: async body => {
      sent.push(body);
      throw { status, data: { code } };
    } });
    t.after(() => app.hooks.unmount());
    const guest = { name: 'Test', phone: '0810000000', consent: true };
    app.render().traveller.change(guest);
    await app.render().handleCreateRequest();
    assert.match(app.render().submissionError, message);
    assert.deepEqual(app.render().traveller.draft, guest);
    assert.equal(sent.length, 1);
    assert.ok(sent[0].guestPassenger);
    assert.deepEqual(app.routes, []);
  }
});

test('switching back to self removes all guest data from the command', async t => {
  let sent;
  const app = submissionHarness({ create: async body => { sent = body; return { id: 'self' }; } });
  t.after(() => app.hooks.unmount());
  app.render().traveller.change({ name: 'Test', phone: 'invalid', consent: true });
  await app.render().handleCreateRequest();
  assert.equal(sent, undefined);
  app.render().traveller.change(null);
  await app.render().handleCreateRequest();
  assert.equal('guestPassenger' in sent, false);
  assert.equal(app.permissionOffers.length, 1);
});

test('guest ride timeout never opens an identical self order or sends a second POST', async t => {
  let body, count = 0;
  const app = submissionHarness({
    create: async data => { body = data; count++; throw { status: 'TIMEOUT_ERROR' }; },
    list: async () => [{ ...body, guestPassenger: undefined, id: 'self', numberOfSeats: 1,
      createdAt: new Date().toISOString(), departure: { name: 'Gombe' }, arrival: { name: 'Limete' } }],
  });
  t.after(() => app.hooks.unmount());
  app.render().traveller.change({ name: 'Test', phone: '0810000000', consent: true });
  await app.render().handleCreateRequest();
  await app.render().handleCreateRequest();
  assert.deepEqual(app.routes, []);
  assert.equal(count, 1);
});

test('an unavailable chosen driver never broadcasts until the passenger explicitly agrees', async () => {
  const sent = [];
  const app = submissionHarness({ create: async body => {
    sent.push(body);
    if (body.targetDriverId) throw { status: 400, data: { code: 'TARGET_DRIVER_UNAVAILABLE' } };
    return { id: 'expanded' };
  } });
  app.props.targetDriver = { id: 'chosen', vehicleType: 'car' };
  app.props.setTargetDriver = value => { app.props.targetDriver = value; };
  app.props.timePreset = 'custom';
  await app.render().handleCreateRequest();
  assert.equal(sent.length, 1); assert.equal(app.routes.length, 0);
  const dialog = app.dialogs.at(-1);
  assert.match(dialog.title, /autres conducteurs/);
  assert.equal(dialog.actions[0].onPress, undefined, 'dismissal leaves the original choice intact');
  assert.equal(app.props.targetDriver.id, 'chosen');
  await dialog.actions[1].onPress(); await dialog.actions[1].onPress();
  assert.equal(sent.length, 2);
  const { targetDriverId, ...initial } = sent[0];
  assert.equal(targetDriverId, 'chosen');
  assert.deepEqual(sent[1], initial, 'consent changes only the audience, not route, references, price or time');
  assert.equal(app.props.targetDriver, null); assert.deepEqual(app.routes, ['/request/expanded']);
  app.hooks.unmount();
});

for (const change of ['budget', 'target', 'unmount']) test('an old broadening consent cannot submit after ' + change, async () => {
  let sends = 0;
  const app = submissionHarness({ create: async () => {
    sends++; throw { status: 400, data: { code: 'TARGET_DRIVER_UNAVAILABLE' } };
  } });
  app.props.targetDriver = { id: 'chosen', vehicleType: 'car' };
  await app.render().handleCreateRequest();
  const agree = app.dialogs.at(-1).actions[1].onPress;
  if (change === 'unmount') app.hooks.unmount();
  else {
    if (change === 'budget') app.props.budgetValue++;
    else app.props.targetDriver = { id: 'another', vehicleType: 'car' };
    app.render();
  }
  await agree(); assert.equal(sends, 1); app.hooks.unmount();
});

for (const error of [{ status: 500 }, { status: 'FETCH_ERROR' }, { status: 403, data: { code: 'PASSENGER_KYC_REQUIRED' } }])
  test('non-availability errors never offer or trigger wider dispatch: ' + error.status, async () => {
    let sends = 0;
    const app = submissionHarness({ create: async () => { sends++; throw error; } });
    app.props.targetDriver = { id: 'chosen', vehicleType: 'car' };
    await app.render().handleCreateRequest();
    assert.equal(sends, 1); assert.equal(app.props.targetDriver.id, 'chosen');
    assert.equal(app.dialogs.some(dialog => dialog.title.includes('autres conducteurs')), false);
    app.hooks.unmount();
  });

test('driver targeting is optional and never silently falls back after a vehicle change', async () => {
  for (const target of [null, { id: 'chosen-driver', name: 'Conducteur de test', vehicleType: 'car' }]) {
    let payload;
    const app = submissionHarness({ create: async value => { payload = value; return { id: 'created' }; } });
    app.props.selectedVehicleType = 'car';
    app.props.targetDriver = target;
    await app.render().handleCreateRequest();
    assert.equal(payload.targetDriverId, target?.id);
    if (!target) assert.equal(Object.hasOwn(payload, 'targetDriverId'), false);
    app.hooks.unmount();
  }
  let calls = 0;
  const app = submissionHarness({ create: async () => { calls++; return { id: 'unexpected' }; } });
  app.props.targetDriver = { id: 'chosen-driver', vehicleType: 'car' };
  app.props.selectedVehicleType = 'motorcycle_2_wheels';
  app.props.selectedVehicleTypes = ['motorcycle_2_wheels'];
  await app.render().handleCreateRequest();
  assert.equal(calls, 0);
  assert.match(app.render().submissionError, /type de véhicule a changé/);
  app.hooks.unmount();
});

test('creation sends all choices, the legacy primary and one budget; a secondary-type target is accepted', async () => {
  let payload;
  const app = submissionHarness({ create: async value => { payload = value; return { id: 'created' }; } });
  app.props.selectedVehicleTypes = ['car', 'motorcycle_2_wheels'];
  app.props.targetDriver = { id: 'motorcycle-driver', vehicleType: 'motorcycle_2_wheels' };
  await app.render().handleCreateRequest();
  assert.deepEqual(payload.vehicleTypes, ['car', 'motorcycle_2_wheels']);
  assert.equal(payload.vehicleType, 'car'); assert.equal(payload.maxPricePerSeat, 2500);
  assert.equal(payload.targetDriverId, 'motorcycle-driver');
  app.hooks.unmount();
});

test('a secondary selected motorcycle still limits the requested seats', async () => {
  let calls = 0;
  const app = submissionHarness({ create: async () => { calls++; return { id: 'unexpected' }; } });
  app.props.selectedVehicleTypes = ['car', 'motorcycle_2_wheels'];
  app.props.hasSpecifiedNumberOfSeats = true; app.props.numberOfSeats = 3;
  await app.render().handleCreateRequest();
  assert.equal(calls, 0);
  app.hooks.unmount();
});

test('verified passengers can request more than three seats; backend receives the exact count', async () => {
  let payload;
  const app = submissionHarness({ create: async args => { payload = args; return { id: 'created' }; } });
  app.props.numberOfSeats = 5;
  app.props.hasSpecifiedNumberOfSeats = true;
  app.props.selectedVehicleType = 'car';
  await app.render().handleCreateRequest();
  assert.equal(payload.numberOfSeats, 5);
  assert.deepEqual(app.identityChecks, []);
  app.hooks.unmount();
});

test('request creation sends each trimmed landmark separately from addresses and map coordinates', async () => {
  let payload;
  const app = submissionHarness({ create: async args => { payload = args; return { id: 'created' }; } });
  app.props.departureReference = '  Devant la pharmacie  ';
  app.props.arrivalReference = '  Portail bleu  ';
  app.props.departureLocation = { latitude: -4.32, longitude: 15.3 };
  app.props.arrivalLocation = { latitude: -4.35, longitude: 15.35 };
  await app.render().handleCreateRequest();
  assert.equal(payload.departureReference, 'Devant la pharmacie');
  assert.equal(payload.arrivalReference, 'Portail bleu');
  assert.equal(payload.departureLocation, 'Gombe');
  assert.equal(payload.arrivalLocation, 'Limete');
  assert.deepEqual(payload.departureCoordinates, [15.3, -4.32]);
  assert.deepEqual(payload.arrivalCoordinates, [15.35, -4.35]);
  app.hooks.unmount();
});

test('landmarks remain optional for precise addresses, including whitespace-only values', async () => {
  let payload;
  const app = submissionHarness({ create: async args => { payload = args; return { id: 'created' }; } });
  app.props.departureReference = '   '; app.props.arrivalReference = '';
  app.props.departureAddress = 'Avenue des Aviateurs'; app.props.arrivalAddress = 'Gare Centrale';
  await app.render().handleCreateRequest();
  assert.equal(payload.departureReference, undefined);
  assert.equal(payload.arrivalReference, undefined);
  assert.equal(app.dialogs.length, 0);
  app.hooks.unmount();
});

test('commune-only departure and arrival require separate references before any POST', async () => {
  const posted = [];
  const app = submissionHarness({ create: async value => { posted.push(value); return { id: 'created' }; } });
  app.props.departureReference = '  '; app.props.arrivalReference = '';
  await app.render().handleCreateRequest();
  assert.equal(posted.length, 0); assert.match(app.render().submissionError, /repère au départ/);
  app.props.departureReference = 'Devant la pharmacie';
  await app.render().handleCreateRequest();
  assert.equal(posted.length, 0); assert.match(app.render().submissionError, /repère à l’arrivée/);
  app.props.arrivalReference = '  École du quartier  ';
  await app.render().handleCreateRequest();
  assert.equal(posted.length, 1); assert.equal(posted[0].arrivalReference, 'École du quartier');
  app.hooks.unmount();
});

test('a coarse resolved address cannot bypass the reference guard or enter pending-send recovery', async () => {
  const posted = []; let reads = 0;
  const app = submissionHarness({ create: async value => { posted.push(value); return { id: 'created' }; },
    list: async () => { reads++; return []; },
    addressResolver: async () => ({ departureAddress: 'Gombe', arrivalAddress: 'Limete' }) });
  app.props.departureAddress = 'Avenue test'; app.props.departureReference = '';
  await app.render().handleCreateRequest();
  assert.equal(posted.length, 0); assert.match(app.render().submissionError, /repère au départ/);
  app.props.departureReference = 'Devant la pharmacie';
  await app.render().handleCreateRequest();
  assert.equal(posted.length, 1); assert.equal(reads, 0);
  app.hooks.unmount();
});

test('three or more seats require identity verification, not a vehicle or driver role', async () => {
  let calls = 0;
  const app = submissionHarness({ verified: false, create: async () => { calls++; return { id: 'created' }; } });
  app.props.numberOfSeats = 3;
  app.props.hasSpecifiedNumberOfSeats = true;
  app.props.selectedVehicleType = 'car';
  await app.render().handleCreateRequest();
  assert.equal(calls, 0);
  assert.deepEqual(app.identityChecks, [['extra_seats']]);
  app.identity.isIdentityVerified = true;
  await app.render().handleCreateRequest();
  assert.equal(calls, 1);
  app.hooks.unmount();
});

test('vehicle capacity still applies offline with a manually entered budget', async () => {
  let calls = 0;
  const app = submissionHarness({ create: async () => { calls++; return { id: 'created' }; } });
  app.props.numberOfSeats = 4;
  app.props.hasSpecifiedNumberOfSeats = true;
  app.props.selectedVehicleType = 'motorcycle_3_wheels';
  app.props.selectedVehicleTypes = ['motorcycle_3_wheels'];
  await app.render().handleCreateRequest();
  assert.equal(calls, 0);
  assert.match(app.dialogs[0].message, /3 place/);
  app.hooks.unmount();
});

test('server extra-seat rejection overrides stale approved identity without replaying creation', async () => {
  let calls = 0;
  const app = submissionHarness({ create: async () => { calls++; throw { status: 400, data: { code: 'PASSENGER_KYC_REQUIRED', reason: 'extra_seats' } }; } });
  app.props.numberOfSeats = 4;
  app.props.hasSpecifiedNumberOfSeats = true;
  await app.render().handleCreateRequest();
  assert.equal(calls, 1);
  assert.deepEqual(app.identityChecks, [['extra_seats', { force: true }]]);
  assert.equal(app.render().isRequestSuccessVisible, false);
  app.hooks.unmount();
});

test('submission prevents double taps, omits unspecified seats and opens tracking without another confirmation', async () => {
  const pending = deferred();
  const calls = [];
  const app = submissionHarness({ create: (args) => { calls.push(args); return pending.promise; } });
  const form = app.render();
  const first = form.handleCreateRequest();
  await form.handleCreateRequest();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 1);
  assert.equal(Object.hasOwn(calls[0], 'numberOfSeats'), false);
  assert.equal(calls[0].maxPricePerSeat, 2500);
  assert.equal(calls[0].paymentMode, 'cash');
  pending.resolve({ id: 'new-request' });
  await first;
  const success = app.render();
  assert.equal(success.isRequestSuccessVisible, false);
  assert.deepEqual(app.routes, ['/request/new-request']);
  success.goToRequestSuccessDetail();
  assert.deepEqual(app.routes, ['/request/new-request']);
  assert.deepEqual(app.dialogs, []);
  app.hooks.unmount();
});

test('confirmation sends the displayed recommendation per seat, not a new estimate or the total', async () => {
  let payload;
  const app = submissionHarness({ create: async (args) => { payload = args; return { id: 'created' }; } });
  app.props.hasSpecifiedNumberOfSeats = true;
  app.props.numberOfSeats = 2;
  app.props.hasEditedBudget = false;
  app.props.budgetValue = model.getRequestBudgetState('1945', false, {
    recommendedPricePerSeat: 1945, availableForRequestedSeats: true,
  }).budgetValue;
  await app.render().handleCreateRequest();
  assert.equal(payload.numberOfSeats, 2);
  assert.equal(payload.maxPricePerSeat, 2500);
  assert.equal(payload.maxPricePerSeat * payload.numberOfSeats, 5000);
  app.render().goHomeAfterRequestSuccess();
  assert.deepEqual(app.routes, ['/request/created']);
  app.hooks.unmount();
});

test('an unavailable price is never omitted for the server to calculate after confirmation', async () => {
  let calls = 0;
  const app = submissionHarness({ create: async () => { calls++; return { id: 'created' }; } });
  for (const price of [0, -1, NaN, Infinity, undefined]) {
    app.props.budgetValue = price;
    await app.render().handleCreateRequest();
  }
  assert.equal(calls, 0);
  assert.equal(app.dialogs.length, 5);
  app.hooks.unmount();
});

test('a recommendation arriving during submission cannot change the confirmed snapshot', async () => {
  const pending = deferred();
  let payload;
  const app = submissionHarness({ create: args => { payload = args; return pending.promise; } });
  app.props.budgetValue = 2000;
  const submitted = app.render().handleCreateRequest();
  app.props.budgetValue = 3500;
  app.render();
  pending.resolve({ id: 'created' });
  await submitted;
  assert.equal(payload.maxPricePerSeat, 2000);
  app.hooks.unmount();
});

test('an unchosen departure is rejected even when the form is otherwise complete', async () => {
  let calls = 0;
  const app = submissionHarness({ create: async () => { calls++; return { id: 'created' }; } });
  app.props.hasChosenDepartureTime = false;
  await app.render().handleCreateRequest();
  assert.equal(calls, 0); assert.match(app.dialogs[0].message, /date et votre heure/);
  app.hooks.unmount();
});

test('planned dates are sent unchanged; expired, invalid and empty windows never reach the server', async () => {
  let payload, calls = 0;
  const app = submissionHarness({ create: async value => { calls++; payload = value; return { id: 'created' }; } });
  const date = new Date(Date.now() + 3 * 86400000); date.setHours(18, 15, 0, 0);
  const max = new Date(date.getTime() + 30 * 60000);
  app.props.timePreset = 'custom'; app.props.getCurrentDepartureWindow = () => ({ min: date, max, flex: 30 });
  await app.render().handleCreateRequest();
  assert.equal(payload.departureDateMin, date.toISOString()); assert.equal(payload.departureDateMax, max.toISOString());
  app.hooks.unmount();
  for (const [min, end] of [[new Date(NaN), max], [date, new Date(NaN)], [date, date], [max, date], [new Date(Date.now() - 1000), max]]) {
    const f = submissionHarness({ create: async () => { calls++; return { id: 'created' }; } });
    f.props.getCurrentDepartureWindow = () => ({ min, max: end, flex: 30 });
    await f.render().handleCreateRequest(); assert.match(f.dialogs[0].message, /heure de départ à venir/);
    f.hooks.unmount();
  }
  assert.equal(calls, 1);
});

test('departure intent is sent independently of a slow or stale dispatch-status query', async () => {
  for (const enabled of [undefined, false, true]) {
    for (const timePreset of ['now', 'soon', 'custom']) {
      let payload;
      const app = submissionHarness({ dispatchEnabled: enabled, create: async value => { payload = value; return { id: 'created' }; } });
      app.props.timePreset = timePreset;
      await app.render().handleCreateRequest();
      assert.equal(payload.immediateDispatch, timePreset === 'now');
      app.hooks.unmount();
    }
  }
});

test('ambiguous creation reconciles by reading requests, without replaying the POST', async () => {
  let creates = 0, reads = 0, payload;
  const app = submissionHarness({
    create: async value => { payload = value; creates++; throw { status: 'TIMEOUT_ERROR' }; },
    list: async () => { reads++; return [{ ...payload, numberOfSeats: payload.numberOfSeats ?? 1, id: 'recovered', createdAt: new Date().toISOString(), departure: { name: 'Gombe' }, arrival: { name: 'Limete' } }]; },
  });
  await app.render().handleCreateRequest();
  assert.equal(creates, 1);
  assert.equal(reads, 1);
  assert.equal(app.render().createdRequestId, 'recovered');
  assert.deepEqual(app.routes, ['/request/recovered']);
  assert.deepEqual(app.permissionOffers.map(args => args.slice(0, 2)), [['request', 'recovered']]);
  assert.equal(app.render().isRequestSuccessVisible, false, 'open tracking without an extra success modal');
  app.hooks.unmount();
});

test('an unconfirmed request never claims success and repeated checks do not replay the POST', async () => {
  let posts = 0, reads = 0;
  const app = submissionHarness({ create: async () => { posts++; throw { status: 'TIMEOUT_ERROR' }; },
    list: async () => { reads++; return []; } });
  await app.render().handleCreateRequest();
  assert.equal(app.render().createdRequestId, null);
  assert.deepEqual(app.permissionOffers, []);
  assert.doesNotMatch(app.render().requestSuccessText, /a été envoyée|est envoyée|est prête/);
  assert.equal(app.render().requestSuccessDetailLabel, 'Vérifier à nouveau');
  await app.render().handleCreateRequest();
  assert.equal(posts, 1); assert.equal(reads, 4);
  app.render().goHomeAfterRequestSuccess();
  assert.deepEqual(app.routes, ['/my-requests']);
  app.hooks.unmount();
});

test('a late server response after leaving the form does not announce success or restart verification', async () => {
  const pending = deferred(); let reads = 0;
  const app = submissionHarness({ create: () => pending.promise, list: async () => { reads++; return []; } });
  const submitted = app.render().handleCreateRequest();
  await new Promise(resolve => setImmediate(resolve)); app.hooks.unmount();
  pending.reject({ status: 'TIMEOUT_ERROR' }); await submitted;
  assert.equal(reads, 0); assert.deepEqual(app.routes, []);
  assert.deepEqual(app.permissionOffers, []);
});

test('request address resolution is busy, blocks duplicate sends and never posts after leaving', async () => {
  const address = deferred(); let posts = 0;
  const app = submissionHarness({ create: async () => { posts++; return { id: 'request' }; }, addressResolver: () => address.promise });
  const started = app.render().handleCreateRequest();
  assert.equal(app.render().isCreating, true);
  await app.render().handleCreateRequest(); assert.equal(posts, 0);
  app.hooks.unmount(); address.resolve({ departureAddress: 'Rue des Écoles', arrivalAddress: 'Gare' });
  await started; assert.equal(posts, 0); assert.deepEqual(app.routes, []);
});

test('request sends resolved shared addresses and keeps coordinates and reference intact', async () => {
  let payload;
  const app = submissionHarness({ create: async value => { payload = value; return { id: 'request' }; },
    addressResolver: async () => ({ departureAddress: 'Rue des Écoles', arrivalAddress: 'Gare' }) });
  app.props.departureAddress = 'Ma position'; app.props.departureReference = 'Près de la porte';
  app.props.departureLocation = { title: 'Ma position', address: '', latitude: -4.31, longitude: 15.29 };
  await app.render().handleCreateRequest();
  assert.equal(payload.departureLocation, 'Rue des Écoles');
  assert.deepEqual(payload.departureCoordinates, [15.29, -4.31]);
  assert.equal(payload.departureReference, 'Près de la porte');
  app.hooks.unmount();
});

test('confirmed request offers background permission after success, never while the server is pending', async () => {
  const pending = deferred();
  const app = submissionHarness({ create: () => pending.promise });
  const submitted = app.render().handleCreateRequest();
  assert.deepEqual(app.permissionOffers, []);
  pending.resolve({ id: 'confirmed-request' }); await submitted;
  assert.deepEqual(app.permissionOffers.map(args => args.slice(0, 2)), [['request', 'confirmed-request']]);
  assert.deepEqual(app.routes, ['/request/confirmed-request']);
  app.hooks.unmount();
});

test('destination recovery refreshes pickup and immediate schedule just before submission', async () => {
  let payload, generation = 0;
  const app = submissionHarness({ create: async value => { payload = value; return { id: 'recovery-request' }; } });
  app.props.destinationRecoveryId = 'recovery';
  app.props.timePreset = 'now';
  app.props.departureLocation = { title: 'Gombe', address: 'Gombe', latitude: -4.32, longitude: 15.3 };
  app.props.getCurrentLocation = async () => { generation = 1; return { timestamp: Date.now(), coords: { latitude: -4.32001, longitude: 15.3, accuracy: 10 } }; };
  const windows = [0, 1].map(n => ({ min: new Date(Date.now() + 60000 + n * 60000), max: new Date(Date.now() + 600000 + n * 60000), flex: 10 }));
  app.props.getCurrentDepartureWindow = () => windows[generation];
  await app.render().handleCreateRequest();
  assert.equal(payload.destinationRecoveryId, 'recovery'); assert.equal(payload.immediateDispatch, true);
  assert.equal(payload.targetDriverId, undefined); assert.equal(payload.departureDateMin, windows[1].min.toISOString());
  assert.deepEqual(payload.departureCoordinates, [15.3, -4.32001]); assert.ok(payload.pickupObservedAt);
  app.hooks.unmount();
});

test('destination recovery refuses a pickup different from the current position', async () => {
  let calls = 0;
  const app = submissionHarness({ create: async () => { calls++; return { id: 'wrong' }; } });
  app.props.destinationRecoveryId = 'recovery'; app.props.timePreset = 'now';
  app.props.departureLocation = { title: 'Gombe', address: 'Gombe', latitude: -4.32, longitude: 15.3 };
  app.props.getCurrentLocation = async () => ({ timestamp: Date.now(), coords: { latitude: -4.4, longitude: 15.4, accuracy: 10 } });
  await app.render().handleCreateRequest(); assert.equal(calls, 0); assert.ok(app.render().submissionError);
  app.hooks.unmount();
});
