const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const { createApi } = require('@reduxjs/toolkit/query');
const { configureStore } = require('@reduxjs/toolkit');
const nodes = node => Array.isArray(node) ? node.flatMap(nodes) : React.isValidElement(node)
  ? [node, ...nodes(node.props.children)] : [];
const native = Object.fromEntries(['View', 'Text', 'Pressable', 'FlatList', 'ActivityIndicator', 'TextInput', 'KeyboardAvoidingView'].map(type => [type, type]));
native.Platform = { OS: 'android' };
native.StyleSheet = { create: value => value, absoluteFill: {} };
const ui = { 'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' },
  'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 24, bottom: 20 }) },
  '@/features/navigation/RideModal': { RideModal: 'Modal' } };

test('driver choices are read only while visible and active; search waits for typing to settle', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const hooks = hookHarness(); t.after(() => hooks.unmount());
  const env = { active: true, online: true }, calls = [], selected = [];
  const item = { id: 'driver', name: 'Conducteur test', vehicle: 'Moto', vehicleType: 'motorcycle_2_wheels', distanceKm: '1.2',
    hasTransportedPassenger: true, sectorTripCount: 7 };
  let slotReads = 0;
  const start = new Date(Date.now() + 86400000), end = new Date(start.getTime() + 3600000);
  const props = { departure: { latitude: -4.3, longitude: 15.31 }, seats: 1, vehicleType: 'car', vehicleTypes: ['car', 'motorcycle_2_wheels'], selected: null,
    onSelect: value => selected.push(value), getDepartureWindow: () => { slotReads++; return { min: start, max: end }; } };
  const { RequestDriverPicker } = loader({ ...ui, react: hooks.react,
    '@/hooks/useAppIsActive': { useScreenIsActive: () => env.active },
    '@/hooks/useDisplayReads': { useDisplayReadsEnabled: active => active && env.online, displayReadOptions: enabled => ({ skip: !enabled }) },
    '@/store/api/requestDriverApi': { useRequestDriverChoicesQuery: (args, options) => {
      calls.push({ args, options }); return { currentData: [item], isError: false, isFetching: false };
    } },
  })('components/trip-request/RequestDriverPicker.tsx');
  const render = () => nodes(hooks.render(() => RequestDriverPicker(props)));
  let tree = render(); assert.equal(calls.at(-1).options.skip, true);
  tree.find(n => n.props.accessibilityLabel === 'Choisir un conducteur, facultatif').props.onPress();
  tree = render(); assert.equal(calls.at(-1).options.skip, false);
  assert.equal(calls.at(-1).args.departureDateMin, start.toISOString());
  assert.equal(calls.at(-1).args.departureDateMax, end.toISOString());
  render(); render(); assert.equal(slotReads, 1, 'now-window snapshots must not refresh the API every render');
  const list = tree.find(n => n.type === 'FlatList'); assert.deepEqual(list.props.data, [item]);
  assert.ok(nodes(list.props.renderItem({ item })).some(n => n.props.children === 'Vous a déjà transporté'));
  assert.ok(nodes(list.props.renderItem({ item })).some(n => Array.isArray(n.props.children) && n.props.children[0] === 7));
  assert.equal(nodes(list.props.renderItem({ item: { ...item, hasTransportedPassenger: undefined, sectorTripCount: undefined } }))
    .some(n => n.props.children === 'Vous a déjà transporté'), false, 'old servers cannot imply a past ride');
  list.props.renderItem({ item }).props.onPress();
  assert.deepEqual(selected, [item]); // Preserve the actual vehicle type, not the pricing reference.
  assert.deepEqual(calls.at(-1).args.vehicleTypes, ['car', 'motorcycle_2_wheels']);
  tree = render(); assert.equal(calls.at(-1).options.skip, true);
  tree.find(n => n.props.accessibilityLabel === 'Choisir un conducteur, facultatif').props.onPress();
  tree = render(); tree.filter(n => n.props.accessibilityRole === 'tab')[1].props.onPress();
  tree = render(); assert.equal(calls.at(-1).options.skip, true);
  tree.find(n => n.type === 'TextInput').props.onChangeText('Conducteur');
  render(); assert.equal(calls.at(-1).options.skip, true);
  t.mock.timers.tick(350); tree = render();
  assert.equal(calls.at(-1).args.search, 'Conducteur'); assert.equal(calls.at(-1).options.skip, false);
  env.online = false; tree = render();
  assert.deepEqual(tree.find(n => n.type === 'FlatList').props.data, []);
  assert.equal(calls.at(-1).options.skip, true);
  env.active = false; tree = render(); assert.equal(tree.find(n => n.type === 'Modal').props.visible, false);
});

test('driver search and explicit audience expansion use their dedicated RTK Query endpoints', async t => {
  const calls = [];
  const baseApi = createApi({ reducerPath: 'api', tagTypes: ['TripRequest', 'MyTripRequests', 'AccountActivity', 'Notification'],
    baseQuery: async args => { calls.push(args); return { data: args.method ? { id: 'request' } : [] }; }, endpoints: () => ({}) });
  const { requestDriverApi: api } = loader({ './baseApi': { baseApi },
    './trip-request/requestMapper': { mapServerTripRequestToClient: value => value },
  })('store/api/requestDriverApi.ts');
  const store = configureStore({ reducer: { api: api.reducer }, middleware: defaults => defaults().concat(api.middleware) });
  t.after(() => store.dispatch(api.util.resetApiState()));
  const args = { latitude: -4.3, longitude: 15.31, vehicleType: 'car', seats: 1, search: 'Test',
    departureDateMin: '2030-01-01T10:00:00.000Z', departureDateMax: '2030-01-01T11:00:00.000Z' };
  await store.dispatch(api.endpoints.requestDriverChoices.initiate(args)).unwrap();
  await store.dispatch(api.endpoints.openRequestToNearbyDrivers.initiate('request')).unwrap();
  await store.dispatch(api.endpoints.targetRequestMapDriver.initiate({ id: 'request', markerId: 'a'.repeat(64), expectedUpdatedAt: 'date' })).unwrap();
  await store.dispatch(api.endpoints.changeRequestDriver.initiate({ id: 'request', selectedDriverId: 'driver', selectedAt: 'date' })).unwrap();
  await store.dispatch(api.endpoints.withdrawRequestDriver.initiate({ id: 'request', selectedAt: 'date' })).unwrap();
  assert.deepEqual(calls, [{ url: '/trip-requests/driver-choices', params: args, timeout: 10000 },
    { url: '/trip-requests/request/open-search', method: 'POST', timeout: 10000 },
    { url: '/trip-requests/request/target-map-driver', method: 'POST', body: { markerId: 'a'.repeat(64), expectedUpdatedAt: 'date' }, timeout: 15000 },
    { url: '/trip-requests/request/change-driver', method: 'PUT', body: { selectedDriverId: 'driver', selectedAt: 'date' }, timeout: 15000 },
    { url: '/trip-requests/request/withdraw-driver', method: 'PUT', body: { selectedAt: 'date' }, timeout: 15000 }]);
});

test('declined exclusive orders ask before widening; dismissal and stale confirmation cannot mutate', async t => {
  const hooks = hookHarness(); t.after(() => hooks.unmount()); const calls = [];
  const request = { id: 'request', status: 'pending', targetDriverId: 'driver', targetDriverDeclined: true };
  const { RequestTargetDriver } = loader({ ...ui, react: hooks.react,
    '@/store/api/requestDriverApi': { useOpenRequestToNearbyDriversMutation: () => [id => {
      calls.push(id); return { unwrap: async () => ({}) };
    }, { isLoading: false }] },
  })('features/request-detail/RequestTargetDriver.tsx');
  const render = () => nodes(hooks.render(() => RequestTargetDriver({ request })));
  const button = (tree, label) => tree.find(n => n.type === 'Pressable' && nodes(n).some(c => c.props.children === label));
  let tree = render(); const oldYes = button(tree, 'Oui, chercher'); assert.ok(oldYes); assert.deepEqual(calls, []);
  button(tree, 'Pas maintenant').props.onPress(); tree = render(); assert.equal(button(tree, 'Oui, chercher'), undefined);
  assert.deepEqual(calls, []); assert.equal(request.targetDriverId, 'driver');
  request.selectedDriverId = 'driver'; render(); oldYes.props.onPress(); assert.deepEqual(calls, []);
});

test('driver search serializes all accepted types into one bounded query', async t => {
  const calls = [];
  const baseApi = createApi({ reducerPath: 'api', baseQuery: async args => { calls.push(args); return { data: [] }; }, endpoints: () => ({}) });
  const { requestDriverApi: api } = loader({ './baseApi': { baseApi },
    './trip-request/requestMapper': { mapServerTripRequestToClient: value => value },
  })('store/api/requestDriverApi.ts');
  const store = configureStore({ reducer: { api: api.reducer }, middleware: defaults => defaults().concat(api.middleware) });
  t.after(() => store.dispatch(api.util.resetApiState()));
  await store.dispatch(api.endpoints.requestDriverChoices.initiate({ latitude: -4.3, longitude: 15.31, seats: 1,
    vehicleType: 'car', vehicleTypes: ['car', 'motorcycle_2_wheels'] })).unwrap();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].params.vehicleTypes, 'car,motorcycle_2_wheels');
});

test('targeted passenger card broadens only on explicit action, guards double taps and displays a failed send', async t => {
  const hooks = hookHarness(); t.after(() => hooks.unmount());
  let calls = 0, reject;
  const request = { id: 'request', targetDriverId: 'driver', targetDriverName: 'Conducteur test', status: 'pending' };
  const { RequestTargetDriver } = loader({ ...ui, react: hooks.react,
    '@/services/tokenSession': { getTokenSessionVersion: () => 1 },
    '@/utils/errorHelpers': { getApiErrorMessage: (_error, fallback) => fallback },
    '@/store/api/requestDriverApi': { useOpenRequestToNearbyDriversMutation: () => [() => {
      calls++; return { unwrap: () => new Promise((_resolve, fail) => { reject = fail; }) };
    }, { isLoading: false }] },
  })('features/request-detail/RequestTargetDriver.tsx');
  const render = () => hooks.render(() => RequestTargetDriver({ request }));
  let tree = nodes(render()); assert.equal(calls, 0);
  const button = tree.find(n => n.type === 'Pressable');
  button.props.onPress(); assert.equal(calls, 0, 'opening the confirmation cannot broaden the audience');
  tree = nodes(render());
  const yes = tree.find(n => n.type === 'Pressable' && nodes(n).some(c => c.props.children === 'Oui, chercher'));
  yes.props.onPress(); yes.props.onPress(); assert.equal(calls, 1);
  reject(new Error('offline')); await new Promise(resolve => setImmediate(resolve));
  tree = nodes(render()); assert.ok(tree.some(n => n.type === 'Text' && String(n.props.children).includes('Envoi non confirmé')));
  request.targetDriverId = null; assert.equal(render(), null);
});
