const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const native = {
  Platform: { OS: 'android' }, StyleSheet: { create: value => value },
  Modal: 'Modal', View: 'View', Text: 'Text', TextInput: 'TextInput', Image: 'Image',
  TouchableOpacity: 'TouchableOpacity', Pressable: 'Pressable', ScrollView: 'ScrollView',
  KeyboardAvoidingView: 'KeyboardAvoidingView', ActivityIndicator: 'ActivityIndicator',
};
const motion = { delay() { return this; }, duration() { return this; } };
const errors = {
  getApiErrorMessage: (_error, fallback) => fallback,
  isDailyPublicationLimitError: () => false, isDriverRequiredError: () => false,
  isPassengerKycRequiredError: () => false, isExtraSeatsIdentityError: () => false,
};
const mocks = {
  'expo-router': { useLocalSearchParams: () => ({}) },
  'react-native': native, '@expo/vector-icons': { Ionicons: 'Ionicons' },
  '@/components/forms/FormLayout': { FormModal: 'FormModal' },
  '@/utils/reanimated': { default: { View: 'AnimatedView' }, FadeInDown: motion },
  '@/utils/errorHelpers': errors,
  '@/features/driver-payments/CashCommissionNotice': { CashCommissionNotice: 'CashCommissionNotice' },
};
const location = { name: 'Gombe', lat: -4.3, lng: 15.3, address: 'Gombe', hasCoordinates: true };
const request = {
  id: 'request', passengerId: 'passenger', status: 'pending',
  departureDateMin: '2099-01-01T10:00:00Z', departureDateMax: '2099-01-01T11:00:00Z',
  departure: location, arrival: { ...location, lat: -4.32 }, numberOfSeats: 2, maxPricePerSeat: 2000,
};
const vehicle = id => ({ id, brand: 'Toyota', model: 'Corolla', color: 'Bleu', type: 'car', licensePlate: id, isActive: true });
const noop = () => {};
function elements(tree) {
  if (Array.isArray(tree)) return tree.flatMap(elements);
  return React.isValidElement(tree) ? [tree, ...elements(tree.props.children)] : [];
}
function text(tree) {
  if (typeof tree === 'string' || typeof tree === 'number') return String(tree);
  if (Array.isArray(tree)) return tree.map(text).join('');
  return React.isValidElement(tree) ? text(tree.props.children) : '';
}

function driverActionsHook(propose = () => { throw Error('Unexpected conditional offer'); }) {
  const hooks = hookHarness();
  const { useRequestDriverActions } = loader({
    'expo-router': { useLocalSearchParams: () => ({}) },
    ...mocks, react: { ...React, ...hooks.react },
    '@/hooks/useAppIsActive': { useScreenIsActive: () => true },
    '@/store/hooks': { useAppDispatch: () => noop },
    '@/store/api/counterOfferApi': { useProposeCounterOfferMutation: () => [propose, {}] },
    '@/store/api/tripApi': { tripApi: { util: { upsertQueryEntries: value => value } } },
  })('hooks/request-detail/useRequestDriverActions.ts');
  return params => hooks.render(() => useRequestDriverActions(params));
}

test('request acceptance still uses the selected vehicle and confirmed price is never replaced in its payload', async () => {
  const calls = [], dialogs = [], routes = [];
  const useRequestDriverActions = driverActionsHook();
  const params = {
    tripRequest: request, id: request.id, showDialog: value => dialogs.push(value),
    router: { push: value => routes.push(value), replace: value => routes.push(value) }, refetch: noop,
    directAcceptDepartureDate: new Date(request.departureDateMin), canAcceptRequest: true,
    setShowDirectAcceptModal: noop, compatibleActiveVehicles: [vehicle('first'), vehicle('second')],
    requestedVehicleType: 'car', directAcceptVehicle: vehicle('second'),
    directAcceptRequiresPassengerKyc: false, directAcceptDepartureLocation: null,
    directAcceptArrivalLocation: null, directAcceptDepartureReference: '', directAcceptArrivalReference: '',
    acceptTripRequest: input => { calls.push(input); return { unwrap: async () => ({ trip: { id: 'created' } }) }; },
    startTrip: () => { throw new Error('Must not start without the driver choosing to start'); },
    setAreDirectOptionsExpanded: noop,
  };
  await useRequestDriverActions(params).handleDirectAcceptTripRequest(false);
  assert.deepEqual(calls, [{ tripRequestId: 'request', payload: {
    vehicleId: 'second', departureDate: '2099-01-01T10:00:00.000Z', requiresPassengerKyc: false,
  } }]);
  assert.deepEqual(dialogs, [], 'the shared contact invitation replaces the old success dialog');
  assert.deepEqual(routes, ['/trip/manage/created']);
  calls.length = 0;
  await useRequestDriverActions({ ...params, directAcceptVehicle: null }).handleDirectAcceptTripRequest(false);
  assert.equal(calls.length, 0);
  await useRequestDriverActions({ ...params, tripRequest: { ...request, departureDateMax: '2000-01-01' } }).handleDirectAcceptTripRequest(false);
  assert.equal(calls.length, 0);
});

test('KYC condition sends one pending offer with the chosen route, never accepts or starts the ride', async () => {
  const calls = [], routes = []; let finish, refreshes = 0;
  const render = driverActionsHook(input => { calls.push(input); return { unwrap: () => new Promise(resolve => { finish = resolve; }) }; });
  const params = { tripRequest: { ...request, maxPricePerSeat: 3000 }, id: request.id, userId: 'driver',
    showDialog() {}, router: { push: route => routes.push(route), replace: route => routes.push(route) },
    refetch: () => { refreshes++; }, directAcceptDepartureDate: new Date(request.departureDateMin), canAcceptRequest: true,
    setShowDirectAcceptModal() {}, compatibleActiveVehicles: [vehicle('vehicle')], directAcceptVehicle: vehicle('vehicle'),
    directAcceptRequiresPassengerKyc: true, directAcceptDepartureReference: 'Repère test', directAcceptArrivalReference: '',
    directAcceptDepartureLocation: { latitude: -4.3, longitude: 15.31 }, directAcceptArrivalLocation: null,
    acceptTripRequest() { throw Error('Must not assign'); }, startTrip() { throw Error('Must not start'); } };
  const actions = render(params), pending = actions.handleDirectAcceptTripRequest(true);
  await actions.handleDirectAcceptTripRequest(true);
  assert.equal(calls.length, 1); assert.equal(calls[0].requiresPassengerKyc, true);
  assert.equal(calls[0].pricePerSeat, 3000); assert.equal(calls[0].departureReference, 'Repère test');
  assert.deepEqual(calls[0].departureCoordinates, [15.31, -4.3]);
  finish({ id: 'offer' }); await pending;
  assert.deepEqual(routes, []); assert.equal(refreshes, 1);
});

test('a start failure after acceptance keeps access to the created trip without accepting a second time', async () => {
  const dialogs = [], routes = [];
  let accepts = 0;
  const useRequestDriverActions = driverActionsHook();
  await useRequestDriverActions({
    tripRequest: request, id: request.id, showDialog: value => dialogs.push(value),
    router: { push: value => routes.push(value) }, refetch: noop,
    directAcceptDepartureDate: new Date(request.departureDateMin), canAcceptRequest: true,
    setShowDirectAcceptModal: noop, compatibleActiveVehicles: [vehicle('first')],
    requestedVehicleType: 'car', directAcceptVehicle: vehicle('first'),
    directAcceptRequiresPassengerKyc: false, directAcceptDepartureLocation: null,
    directAcceptArrivalLocation: null, directAcceptDepartureReference: '', directAcceptArrivalReference: '',
    acceptTripRequest: () => { accepts++; return { unwrap: async () => ({ trip: { id: 'created' } }) }; },
    startTrip: () => ({ unwrap: async () => { throw new Error('offline'); } }),
  }).handleDirectAcceptTripRequest(true);
  assert.equal(accepts, 1);
  assert.equal(dialogs.at(-1).variant, 'warning');
  dialogs.at(-1).actions[0].onPress();
  assert.deepEqual(routes, ['/trip/manage/created']);
});

test('edit submission sends the displayed per-seat price and refuses a pending calculation', async () => {
  const calls = [], dialogs = [];
  const { useRequestPassengerActions } = loader(mocks)('hooks/request-detail/useRequestPassengerActions.ts');
  const params = {
    isUpdating: false, isEditVehicleOptionsLoading: false, showDialog: value => dialogs.push(value),
    id: request.id, editDepartureAddress: 'Gombe', editArrivalAddress: 'Limete',
    editDepartureDateMin: new Date(request.departureDateMin), editDepartureDateMax: new Date(request.departureDateMax),
    parsedEditNumberOfSeats: 4, editSeatCapacity: 5, isEditVehicleSelectionValid: true,
    isIdentityVerified: true, parsedEditBudget: 2250, isEditBudgetValid: true,
    updateTripRequest: input => { calls.push(input); return { unwrap: async () => {} }; },
    editDepartureReference: '  station ', editArrivalReference: 'Portail bleu', editAddressInputMode: 'manual',
    editVehicleType: 'car', editVehicleTypes: ['car'], editDescription: '', setShowEditForm: noop, refetch: noop,
  };
  await useRequestPassengerActions(params).handleUpdateRequest();
  assert.equal(calls[0].payload.maxPricePerSeat, 2250);
  assert.equal(calls[0].payload.numberOfSeats, 4);
  assert.deepEqual(calls[0].payload.vehicleTypes, ['car']);
  assert.equal(calls[0].payload.departureReference, 'station');
  assert.equal(calls[0].payload.departureCoordinates, undefined);
  await useRequestPassengerActions({ ...params, isEditVehicleOptionsLoading: true }).handleUpdateRequest();
  assert.equal(calls.length, 1);
  assert.equal(dialogs.at(-1).title, 'Calcul du prix en cours');
  await useRequestPassengerActions({ ...params, editArrivalReference: '  ' }).handleUpdateRequest();
  assert.equal(calls.length, 2);
  await useRequestPassengerActions({ ...params, editArrivalReference: 'x'.repeat(201) }).handleUpdateRequest();
  assert.equal(calls.length, 2); assert.equal(dialogs.at(-1).title, 'Repère trop long');
  assert.match(dialogs.at(-1).message, /à l’arrivée/);
});

test('form state retains edits across renders and releases both location-picker timers on unmount', () => {
  const hooks = hookHarness(), load = loader({ ...mocks, react: { ...React, ...hooks.react } });
  const { useRequestDetailFormState } = load('hooks/request-detail/useRequestDetailFormState.ts');
  let form = hooks.render(useRequestDetailFormState);
  const setter = form.setEditNumberOfSeats;
  form.setEditNumberOfSeats('4'); form.setShowEditForm(true); form.setDirectAcceptVehicleId('second');
  form = hooks.render(useRequestDetailFormState);
  assert.equal(form.editNumberOfSeats, '4'); assert.equal(form.directAcceptVehicleId, 'second');
  assert.equal(form.setEditNumberOfSeats, setter);
  const timers = [setTimeout(noop, 10000), setTimeout(noop, 10000)];
  form.editPickerTransitionTimerRef.current = timers[0]; form.directPickerTransitionTimerRef.current = timers[1];
  const cleared = [], original = global.clearTimeout;
  global.clearTimeout = timer => { cleared.push(timer); original(timer); };
  try { hooks.unmount(); } finally { global.clearTimeout = original; timers.forEach(original); }
  assert.deepEqual(cleared, timers);
});

test('acceptance modal keeps the vehicle actions, protected footer and disabled submission state', () => {
  const choices = [];
  const { RequestAcceptModal } = loader(mocks)('features/request-detail/RequestAcceptModal.tsx');
  const params = {
    showDirectAcceptModal: true, closeDirectAcceptModal: noop, directAcceptDepartureDate: new Date(request.departureDateMin),
    requestedVehicleType: 'car', compatibleActiveVehicles: [vehicle('first'), vehicle('second')],
    directAcceptVehicleId: 'first', directAcceptVehicle: vehicle('first'), setDirectAcceptVehicleId: id => choices.push(id),
    directAcceptRequiresPassengerKyc: false, directAcceptDepartureReference: '', directAcceptArrivalReference: '',
    areDirectOptionsExpanded: false, canAcceptRequest: true, isAcceptingTripRequest: false, isStartingTrip: false,
    handleDirectAcceptTripRequest: noop,
  };
  const tree = RequestAcceptModal(params);
  assert.equal(tree.type, 'FormModal');
  const buttons = elements(tree).filter(node => typeof node.props.onPress === 'function');
  const second = buttons.find(node => text(node).includes('second'));
  assert.ok(second); second.props.onPress(); assert.deepEqual(choices, ['second']);
  const busy = elements(RequestAcceptModal({ ...params, isAcceptingTripRequest: true }));
  const submits = busy.filter(node => node.type === 'TouchableOpacity' && node.props.disabled);
  assert.ok(submits.length > 0);
  assert.ok(elements(RequestAcceptModal({ ...params, cashAmount: 4000 })).some(node => node.type === 'CashCommissionNotice' && node.props.amount === 4000));
  assert.ok(!elements(RequestAcceptModal({ ...params, cashAmount: 4000, showDirectAcceptModal: false })).some(node => node.type === 'CashCommissionNotice'));
});

test('native location disclosure still requires consent and Android back declines it', () => {
  const answers = [], hooks = hookHarness();
  const { NavigationLocationDisclosure } = loader({
    ...mocks, react: { ...React, ...hooks.react },
    '@/components/location/BackgroundLocationConsent': { BackgroundLocationConsent: 'Consent' },
  })('features/driver-navigation/NavigationLocationDisclosure.tsx');
  const render = (visible = true) => hooks.render(() => NavigationLocationDisclosure({
    backgroundDisclosureVisible: visible, resolveBackgroundDisclosure: value => answers.push(value),
  }));
  const tree = render();
  assert.equal(tree.props.visible, true);
  assert.match(text(tree), /serveur/);
  assert.ok(elements(tree).some(node => node.type === 'ScrollView'));
  tree.props.onRequestClose();
  const primary = value => elements(value).find(node => node.type === 'TouchableOpacity' && /Autoriser/.test(text(node)));
  assert.equal(primary(tree).props.disabled, true);
  primary(tree).props.onPress(); assert.deepEqual(answers, [false]);
  elements(render()).find(node => node.type === 'Consent').props.onChange(true);
  const checked = render(); assert.equal(primary(checked).props.disabled, false);
  primary(checked).props.onPress(); assert.deepEqual(answers, [false, true]);
  render(false); render(); assert.equal(primary(render()).props.disabled, true);
  elements(render()).find(node => node.type === 'TouchableOpacity' && /Pas maintenant/.test(text(node)))
    .props.onPress();
  assert.deepEqual(answers, [false, true, false]); hooks.unmount();
});

test('the consent control exposes an accessible unchecked checkbox and respects disabled state', () => {
  const changes = [];
  const { BackgroundLocationConsent } = loader(mocks)('components/location/BackgroundLocationConsent.tsx');
  const unchecked = BackgroundLocationConsent({ checked: false, onChange: value => changes.push(value) });
  assert.equal(unchecked.props.accessibilityRole, 'checkbox');
  assert.deepEqual(unchecked.props.accessibilityState, { checked: false, disabled: false });
  unchecked.props.onPress(); assert.deepEqual(changes, [true]);
  const checked = BackgroundLocationConsent({ checked: true, onChange: value => changes.push(value) });
  checked.props.onPress(); assert.deepEqual(changes, [true, false]);
  const disabled = BackgroundLocationConsent({ checked: false, disabled: true, onChange: value => changes.push(value) });
  disabled.props.onPress(); assert.deepEqual(changes, [true, false]);
});
