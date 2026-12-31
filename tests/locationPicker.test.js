const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const flush = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const point = { latitude: -4.32, longitude: 15.32 };
const place = { ...point, title: 'Gombe', address: 'Gombe, Kinshasa' };
const suggestion = { id: 'gombe', name: 'Gombe', fullAddress: 'Gombe, Kinshasa', coordinates: point, placeType: [] };

function pickerApp(t, extra = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const hooks = hookHarness();
  const appState = { currentState: 'active' };
  const calls = { search: [], details: [], geocode: [], reverse: [], selected: [], closed: 0, permissions: 0, positions: 0 };
  const io = {
    search: async () => [suggestion], details: async () => suggestion,
    permission: async () => ({ status: 'granted', granted: true }), cached: async () => ({ coords: { ...point, accuracy: 20 }, timestamp: Date.now() }),
    position: async () => ({ coords: { ...point, accuracy: 20 }, timestamp: Date.now() }),
  };
  const mutation = name => args => {
    const task = deferred();
    const request = { args, ...task, aborted: false, abort() { this.aborted = true; }, unwrap: () => task.promise };
    calls[name].push(request);
    return request;
  };
  const geocode = mutation('geocode'), reverse = mutation('reverse');
  const load = loader({
    react: { ...React, ...hooks.react },
    'react-native': { AppState: appState, Platform: { OS: 'android' }, Keyboard: { dismiss() {} } },
    '@/store': { store: {} },
    'expo-location': {
      Accuracy: { Balanced: 3, High: 4 }, requestForegroundPermissionsAsync: () => { calls.permissions++; return io.permission(); },
      getForegroundPermissionsAsync: async () => ({ granted: false, canAskAgain: true }),
      hasServicesEnabledAsync: async () => true,
      getLastKnownPositionAsync: () => io.cached(), watchPositionAsync: async (_options, callback, error) => {
        calls.positions++; void io.position().then(callback, error); return { remove() {} };
      },
    },
    '@/utils/googleMapsPlaces': {
      searchGoogleMapsPlaces: (...args) => { calls.search.push(args); return io.search(...args); },
      getGoogleMapsPlaceDetails: (...args) => { calls.details.push(args); return io.details(...args); },
    },
    '@/store/api/googleMapsApi': { useGeocodeMutation: () => [geocode], useReverseGeocodeMutation: () => [reverse] },
  });
  const { useLocationPicker } = load('hooks/location-picker/useLocationPicker.ts');
  const props = { initialLocation: place, onSelect: value => calls.selected.push(value), onClose: () => calls.closed++, ...extra };
  const render = () => hooks.render(() => useLocationPicker(props));
  t.after(() => hooks.unmount());
  return { hooks, calls, io, props, render, load, appState };
}

test('typing is debounced, moving the map does not restart search and stale results are ignored', async t => {
  const app = pickerApp(t);
  const old = deferred();
  app.io.search = () => old.promise;
  app.render().setQuery('Gom'); app.render();
  t.mock.timers.tick(300);
  app.render().setQuery('Gombe'); app.render();
  t.mock.timers.tick(549);
  assert.equal(app.calls.search.length, 0);
  t.mock.timers.tick(1);
  assert.equal(app.calls.search.length, 1);
  app.render().setQuery('Lemba'); app.render();
  assert.equal(app.calls.search[0][3].aborted, true);
  old.resolve([suggestion]); await flush();
  assert.deepEqual(app.render().suggestions, []);
  app.render().choose({ ...place, latitude: -4.4 }); app.render();
  t.mock.timers.tick(1000);
  assert.equal(app.calls.search.length, 1, 'closing search after a selection cancels its next debounce');
});

test('a favorite or suggestion with coordinates is immediately usable without details or address requests', async t => {
  const app = pickerApp(t);
  await app.render().resolvePlace(suggestion);
  const state = app.render();
  assert.deepEqual(state.selection, { ...place, placeTypes: suggestion.placeType });
  assert.equal(state.resolving, false);
  assert.equal(state.searchOpen, false);
  assert.equal(app.calls.details.length, 0);
  assert.equal(app.calls.geocode.length, 0);
  assert.equal(app.calls.selected.length, 1, 'a single tap commits without confirmation');
  state.confirm(); state.confirm();
  assert.equal(app.calls.selected.length, 1);
  assert.equal(app.calls.closed, 1);
});

test('empty suggestions lead to a map choice without silently confirming the previous destination', async t => {
  const app = pickerApp(t);
  app.io.search = async () => [];
  app.render().setQuery('Test introuvable'); app.render();
  t.mock.timers.tick(550); await flush();
  const empty = app.render();
  assert.equal(empty.searchNotice, 'Lieu introuvable');
  assert.equal(empty.needsMapPoint, true);
  empty.chooseOnMap();
  const guide = app.render();
  assert.equal(guide.searchOpen, false);
  assert.equal(guide.query, 'Test introuvable', 'the text remains editable until the user chooses');
  guide.confirm();
  guide.startPanning(); app.render().settleMap(point);
  app.render().confirm();
  assert.equal(app.calls.selected.length, 0);
  app.render().startPanning();
  app.render().settleMap({ latitude: -4.42, longitude: 15.55 });
  const updated = app.render();
  assert.equal(updated.needsMapPoint, false);
  assert.equal(updated.query, '');
  assert.equal(app.calls.selected.length, 0);
  updated.confirm();
  assert.equal(app.calls.selected.length, 0);
  t.mock.timers.tick(400);
  app.calls.reverse[0].resolve({ formattedAddress: 'Avenue du Test' }); await flush();
  app.render().confirm();
  assert.equal(app.calls.selected[0].latitude, -4.42);
  assert.equal(app.calls.search.length, 1);
});

test('failed lookup can be corrected or replaced on the map and still checks the pickup distance', async t => {
  const app = pickerApp(t, { pickupLimitMeters: 100, routeStatus: 'ready',
    routeCoordinates: [{ latitude: -4.3, longitude: 15.3 }, { latitude: -4.3, longitude: 15.4 }] });
  app.io.search = async () => { throw Error('offline'); };
  app.render().setQuery('Une rue'); app.render();
  t.mock.timers.tick(550); await flush();
  assert.equal(app.render().searchNotice, 'Recherche indisponible');
  app.render().chooseOnMap(); app.render().choose(place, true); app.render().confirm();
  t.mock.timers.tick(8000);
  app.render().confirm();
  assert.match(app.render().notice, /100 m/);
  assert.equal(app.calls.selected.length, 0);
  app.io.search = async () => [{ ...suggestion, coordinates: { latitude: -4.3, longitude: 15.34 } }];
  app.render().setQuery('Autre lieu'); app.render();
  t.mock.timers.tick(550); await flush();
  assert.equal(app.render().searchNotice, null);
  await app.render().resolvePlace(app.render().suggestions[0]);
  assert.equal(app.calls.selected[0].longitude, 15.34);
});

test('failed keyboard submission cannot replace the manual selection with a late search response', async t => {
  const app = pickerApp(t);
  app.io.search = async () => [];
  app.render().setQuery('Lieu de test'); app.render();
  const submission = app.render().resolvePlace('Lieu de test');
  app.render(); await flush();
  app.calls.geocode[0].reject(Error('offline')); await submission;
  const late = deferred();
  app.io.search = () => late.promise;
  const failure = app.render();
  assert.equal(failure.needsMapPoint, true);
  assert.equal(failure.searchOpen, true);
  t.mock.timers.tick(550);
  failure.chooseOnMap();
  app.render().choose({ ...place, longitude: 15.7 }, true);
  late.resolve([suggestion]); await flush();
  const settled = app.render();
  assert.equal(settled.needsMapPoint, false);
  assert.equal(settled.searchOpen, false);
  assert.equal(settled.notice, null);
  settled.confirm();
  assert.equal(app.calls.selected.length, 0);
  t.mock.timers.tick(8000);
  app.render().confirm();
  assert.equal(app.calls.selected[0].longitude, 15.7);
});

test('a quick landmark resolves to a selection without launching another text search', async t => {
  const app = pickerApp(t);
  await app.render().selectLandmark({ id: 'gombe', name: 'Gombe', query: 'Gombe Kinshasa' });
  assert.equal(app.render().selection.title, 'Gombe');
  t.mock.timers.tick(1000);
  assert.equal(app.calls.search.length, 1);
  assert.equal(app.calls.details.length, 0);
});

test('a place lookup cannot replace a favorite selected while the network was slow', async t => {
  const app = pickerApp(t);
  const detail = deferred();
  app.io.details = () => detail.promise;
  const pending = app.render().resolvePlace({ ...suggestion, coordinates: { latitude: null, longitude: null } });
  assert.equal(app.render().resolving, true);
  app.render().choose({ ...place, title: 'Maison', latitude: -4.4 });
  assert.equal(app.calls.details[0][1].aborted, true);
  detail.resolve(suggestion); await pending;
  assert.equal(app.render().selection.title, 'Maison');
  assert.equal(app.calls.geocode.length, 0);
});

test('map selection waits for the address from the first gesture and can be confirmed explicitly offline', async t => {
  const app = pickerApp(t);
  const next = { latitude: -4.4, longitude: 15.4 };
  app.render().startPanning();
  app.render().confirm();
  assert.equal(app.calls.selected.length, 0);
  const before = app.render();
  before.settleMap(next); before.confirm();
  assert.equal(app.render().addressLoading, true);
  app.render().confirm();
  assert.equal(app.calls.selected.length, 0);
  t.mock.timers.tick(400);
  assert.equal(app.calls.reverse.length, 1);
  assert.equal(app.render().addressLoading, true);
  app.render().confirm();
  assert.equal(app.calls.selected.length, 0);
  app.calls.reverse[0].reject(Error('offline')); await flush();
  assert.equal(app.render().addressUnavailable, true);
  assert.equal(app.calls.selected.length, 0);
  app.render().confirm();
  assert.equal(app.calls.selected[0].latitude, next.latitude);
  assert.equal(app.calls.selected[0].address, 'Position exacte enregistrée sur la carte');
});

test('a stalled address lookup releases only the last point at the deadline without auto-confirmation', async t => {
  const app = pickerApp(t);
  const state = app.render();
  state.choose(place, true); state.confirm();
  app.render(); t.mock.timers.tick(400);
  app.render().choose(place, true); app.render();
  assert.equal(app.calls.reverse[0].aborted, true);
  app.calls.reverse[0].resolve({ formattedAddress: 'Trop tard' }); await flush();
  t.mock.timers.tick(7999);
  app.render().confirm();
  assert.equal(app.calls.selected.length, 0);
  assert.equal(app.render().addressLoading, true);
  t.mock.timers.tick(1);
  assert.equal(app.calls.reverse[1].aborted, true);
  app.calls.reverse[1].resolve({ formattedAddress: 'Ancien lieu' }); await flush();
  assert.equal(app.render().addressLoading, false);
  assert.equal(app.render().addressUnavailable, true);
  assert.equal(app.calls.selected.length, 0);
  app.render().confirm(); app.render().confirm();
  assert.deepEqual(app.calls.selected, [place]);
});

test('an old reverse-geocode result cannot move or rename a new selected point', async t => {
  const app = pickerApp(t);
  app.render().settleMap({ latitude: -4.4, longitude: 15.4 }); app.render();
  t.mock.timers.tick(400);
  const old = app.calls.reverse[0];
  app.render().startPanning(); app.render();
  assert.equal(old.aborted, true);
  app.render().settleMap({ latitude: -4.42, longitude: 15.42 }); app.render();
  old.resolve({ formattedAddress: 'Ancienne adresse' }); await flush();
  assert.notEqual(app.render().selection.title, 'Ancienne adresse');
  assert.equal(app.render().selection.latitude, -4.42);
});

test('tapping selects immediately, cancels slow GPS and resolves only the latest tapped address', async t => {
  const app = pickerApp(t);
  const { pointSelection } = app.load('features/location-picker/locationPickerModel.ts');
  const permission = deferred(); app.io.permission = () => permission.promise;
  const gps = app.render().locate();
  app.render().choose(pointSelection({ latitude: -4.4, longitude: 15.4 }), true);
  app.render(); t.mock.timers.tick(400);
  const old = app.calls.reverse[0], last = { latitude: -4.42, longitude: 15.42 };
  app.render().choose(pointSelection(last), true); app.render();
  assert.deepEqual(app.render().cameraTarget, last);
  assert.equal(app.render().locating, false);
  assert.equal(old.aborted, true);
  old.resolve({ formattedAddress: 'Ancienne adresse' });
  permission.resolve({ status: 'granted' }); await gps; await flush();
  assert.equal(app.render().selection.latitude, last.latitude);
  assert.notEqual(app.render().selection.title, 'Ancienne adresse');
  t.mock.timers.tick(400);
  app.render().confirm();
  assert.equal(app.calls.selected.length, 0);
  app.calls.reverse[1].reject(Error('offline')); await flush();
  app.render().confirm();
  assert.deepEqual(app.calls.selected[0], pointSelection(last));
});

test('taps retain route snapping and reject points outside RDC', t => {
  const route = [{ latitude: -4.3, longitude: 15.3 }, { latitude: -4.3, longitude: 15.4 }];
  const app = pickerApp(t, { routeCoordinates: route });
  const { pointSelection } = app.load('features/location-picker/locationPickerModel.ts');
  app.render().choose(pointSelection({ latitude: -4.5, longitude: 15.35 }), true);
  assert.equal(app.render().selection.latitude, -4.3);
  assert.equal(app.render().cameraTarget.latitude, -4.3);
  const selected = app.render().selection;
  app.render().choose(pointSelection({ latitude: 48, longitude: 2 }), true);
  assert.deepEqual(app.render().selection, selected);
  assert.match(app.render().notice, /République démocratique du Congo/);
});

test('reverse geocoding resolves a readable label, caches it and never moves the selected point', async t => {
  const app = pickerApp(t);
  const next = { latitude: -4.38, longitude: 15.32 };
  app.render().settleMap(next); app.render(); t.mock.timers.tick(400);
  assert.deepEqual(app.calls.reverse[0].args, { lat: next.latitude, lng: next.longitude, language: 'fr', region: 'cd' });
  app.calls.reverse[0].resolve({
    formattedAddress: 'J83F+5G4, Av. Bakole 1, Kinshasa', lat: -4.39, lng: 15.33,
    addressComponents: [{ longName: 'Av. Bakole 1', types: ['route'] }],
  });
  await flush();
  const expected = { ...next, title: 'Av. Bakole 1', address: 'Av. Bakole 1, Kinshasa',
    addressComponents: [{ longName: 'Av. Bakole 1', types: ['route'] }] };
  assert.deepEqual(app.render().selection, expected);
  app.render().settleMap(point); app.render();
  app.render().settleMap(next); app.render();
  t.mock.timers.tick(400);
  assert.equal(app.calls.reverse.length, 1, 'cached names need no further geocoding call');
  app.render().confirm();
  assert.deepEqual(app.calls.selected[0], expected);
});

test('historical selections and favorite labels are cleaned when entering the picker', t => {
  const app = pickerApp(t, { initialLocation: { ...point, title: 'J83F+5G4', address: 'J83F+5G4, Av. Bakole 1, Kinshasa' } });
  assert.equal(app.render().selection.title, 'Av. Bakole 1');
  app.render().choose({ ...point, title: 'Maison', address: 'HF6ZT7E, Av. Bakole 1, Kinshasa' });
  app.render().confirm();
  assert.deepEqual(app.calls.selected[0], { ...point, title: 'Maison', address: 'Av. Bakole 1, Kinshasa' });
  assert.equal(app.calls.reverse.length, 0);
});

test('a neighborhood-first reverse address submits the avenue to the parent form', async t => {
  const app = pickerApp(t);
  const next = { latitude: -4.45, longitude: 15.26 };
  app.render().settleMap(next); app.render(); t.mock.timers.tick(400);
  app.calls.reverse[0].resolve({
    formattedAddress: 'Q/Mazamba Domicile, 3b Av Matadi, Kinshasa, RDC',
    addressComponents: [{ longName: 'Q/Mazamba Domicile', types: ['premise'] }],
  });
  await flush();
  app.render().confirm();
  assert.deepEqual(app.calls.selected[0], {
    ...next, title: '3b Av Matadi', address: '3b Av Matadi, Q/Mazamba Domicile, Kinshasa, RDC',
    addressComponents: [{ longName: 'Q/Mazamba Domicile', types: ['premise'] }],
  });
  assert.equal(app.calls.reverse.length, 1);
});

test('a late address must not overwrite a favorite just selected at the same coordinate', async t => {
  const app = pickerApp(t);
  const next = { latitude: -4.38, longitude: 15.32 };
  app.render().settleMap(next); app.render(); t.mock.timers.tick(400);
  app.render().choose({ ...next, title: 'Maison', address: 'Av. Bakole 1, Kinshasa' });
  app.calls.reverse[0].resolve({ formattedAddress: 'J83F+5G4, Ancienne avenue, Kinshasa' });
  await flush();
  assert.equal(app.render().selection.title, 'Maison');
});

test('denied and slow GPS never block manual map selection; repeated taps make one location request', async t => {
  const app = pickerApp(t);
  app.io.permission = async () => ({ status: 'denied' });
  await app.render().locate();
  assert.match(app.render().notice, /non autorisée/);
  const pending = deferred();
  app.io.permission = () => pending.promise;
  const gps = app.render().locate();
  void app.render().locate();
  await flush(); assert.equal(app.calls.permissions, 2);
  t.mock.timers.tick(15_000);
  assert.equal(app.render().locating, true, 'the OS prompt must not expire while the user is deciding');
  app.render().choose({ ...place, title: 'Mon choix' });
  pending.resolve({ status: 'granted', granted: true }); await gps;
  assert.equal(app.render().selection.title, 'Mon choix');
});

test('Ma position survives a long native permission interruption and commits its GPS point on return', async t => {
  const app = pickerApp(t, { active: true });
  const permission = deferred(), gpsPoint = { latitude: -4.4, longitude: 15.4 };
  app.io.permission = () => permission.promise;
  app.io.cached = async () => ({ coords: { ...gpsPoint, accuracy: 20 }, timestamp: Date.now() });
  const locating = app.render().locate();
  await flush();
  assert.equal(app.calls.permissions, 1);
  app.appState.currentState = 'inactive'; app.props.active = false; app.render();
  t.mock.timers.tick(120_000);
  assert.equal(app.render().locating, true, 'human time in the prompt does not discard the GPS action');
  assert.equal(app.calls.closed, 0);
  app.appState.currentState = 'active';
  permission.resolve({ status: 'granted', granted: true }); await locating;
  assert.deepEqual(app.render().cameraTarget, gpsPoint);
  assert.equal(app.render().selection.title, 'Ma position');
  t.mock.timers.tick(8000);
  app.render().confirm(); assert.equal(app.calls.selected.length, 0, 'wait for the screen to become active');
  app.props.active = true; app.render().confirm();
  assert.equal(app.calls.selected.length, 1);
  assert.equal(app.calls.selected[0].latitude, gpsPoint.latitude);
  assert.equal(app.calls.selected[0].longitude, gpsPoint.longitude);
  assert.equal(app.calls.closed, 1);
});

test('a paused picker keeps the selected coordinates and restores the camera to the panned point', t => {
  const app = pickerApp(t), next = { latitude: -4.4, longitude: 15.4 };
  app.render().startPanning(); app.render().settleMap(next); app.render();
  app.props.active = false; app.render();
  assert.equal(app.render().selection.latitude, next.latitude);
  assert.equal(app.render().cameraTarget.latitude, next.latitude);
  t.mock.timers.tick(8000);
  app.render().confirm(); assert.equal(app.calls.selected.length, 0);
  app.props.active = true; app.render().confirm();
  assert.equal(app.calls.selected[0].latitude, next.latitude);
});

test('an explicit parent rejection keeps the selected draft open and permits retry', t => {
  const app = pickerApp(t); app.props.onSelect = () => false;
  app.render().choose({ ...place, title: 'Mon point' }); app.render().confirm();
  assert.equal(app.calls.closed, 0);
  app.props.onSelect = value => app.calls.selected.push(value);
  app.render().confirm();
  assert.equal(app.calls.selected[0].title, 'Mon point'); assert.equal(app.calls.closed, 1);
});

test('a recent cached GPS location avoids a new GPS fix and waits for the address', async t => {
  const app = pickerApp(t);
  await app.render().locate();
  assert.equal(app.calls.positions, 0);
  assert.equal(app.render().locating, false);
  assert.equal(app.render().selection.title, 'Ma position');
  app.render().confirm();
  assert.equal(app.calls.selected.length, 0);
  t.mock.timers.tick(400);
  app.calls.reverse[0].resolve({ formattedAddress: 'Avenue de test' }); await flush();
  assert.equal(app.calls.closed, 0);
  app.render().confirm();
  assert.equal(app.calls.selected[0].address, 'Avenue de test');
  assert.equal(app.calls.selected[0].latitude, point.latitude);
});

test('route restrictions preserve full-route snapping, including when the route arrives late', t => {
  const app = pickerApp(t);
  const route = [{ latitude: -4.3, longitude: 15.3 }, { latitude: -4.3, longitude: 15.4 }];
  app.render();
  app.props.routeCoordinates = route;
  app.render();
  assert.equal(app.render().selection.latitude, -4.3);
  app.render().choose({ ...place, latitude: -4.5, longitude: 15.35 });
  const state = app.render();
  assert.equal(state.selection.latitude, -4.3);
  state.confirm();
  assert.equal(app.calls.selected.length, 0);
  t.mock.timers.tick(8000);
  app.render().confirm();
  assert.equal(app.calls.selected[0].latitude, -4.3);
});

test('closing/unmounting invalidates in-flight work without committing a selection', async t => {
  const app = pickerApp(t);
  const pending = deferred();
  app.io.details = () => pending.promise;
  const job = app.render().resolvePlace({ ...suggestion, coordinates: { latitude: null, longitude: null } });
  app.render().close(); app.hooks.unmount();
  pending.resolve(suggestion); await job;
  assert.equal(app.calls.geocode.length, 0);
  assert.equal(app.calls.selected.length, 0);
});

test('a historical favorite with swapped coordinates keeps its name', t => {
  const app = pickerApp(t);
  app.render().choose({ ...place, title: 'Maison', latitude: point.longitude, longitude: point.latitude });
  assert.deepEqual(app.render().selection, { ...place, title: 'Maison' });
});

test('RDC bounds, swapped coordinates and render-only route limits remain enforced', () => {
  const model = loader()('features/location-picker/locationPickerModel.ts');
  assert.deepEqual(model.getPickerCoordinate(15.32, -4.32), point);
  for (const coords of [[NaN, 15], [0, 0], [48, 2]]) assert.equal(model.getPickerCoordinate(...coords), null);
  const route = Array.from({ length: 10_000 }, (_, i) => ({ latitude: -4.3, longitude: 15 + i / 10_000 }));
  const result = model.pickerDisplayRoute(route);
  assert.equal(result.length, 400);
  assert.equal(result[0], route[0]);
  assert.equal(result.at(-1), route.at(-1));
  assert.equal(route.length, 10_000);
});

const nodes = tree => {
  const result = [];
  const visit = node => { if (Array.isArray(node)) return node.forEach(visit); if (React.isValidElement(node)) { result.push(node); visit(node.props.children); } };
  visit(tree); return result;
};

test('memoized map waits for readiness and never reanimates intermediate programmatic callbacks', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const hooks = hookHarness();
  const pans = [], settled = [], animations = [];
  const load = loader({
    react: { ...React, ...hooks.react },
    'react-native': { Platform: { OS: 'android' }, StyleSheet: { create: x => x, absoluteFillObject: {} }, View: 'View', Text: 'Text', ActivityIndicator: 'Spinner', TouchableOpacity: 'Button' },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    'react-native-maps': { __esModule: true, default: 'Map', Polyline: 'Polyline', PROVIDER_GOOGLE: 'google' },
    '@/utils/reanimated': { __esModule: true, default: { View: 'AnimatedView' }, useSharedValue: value => hooks.react.useRef({ value }).current, useAnimatedStyle: fn => fn(), withTiming: value => value, cancelAnimation() {} },
  });
  const { LocationPickerMap } = load('components/location-picker/LocationPickerMap.tsx');
  assert.equal(LocationPickerMap.$$typeof, Symbol.for('react.memo'));
  const props = { enabled: false, target: point, route: [], restrictToRoute: false, onPanStart: () => pans.push(1), onSettle: value => settled.push(value), onPress() {} };
  const render = () => hooks.render(() => LocationPickerMap.type(props));
  const map = () => nodes(render()).find(node => node.type === 'Map');
  assert.equal(map(), undefined);
  props.enabled = true;
  const native = map();
  native.props.ref.current = { animateToRegion: value => animations.push(value) };
  props.target = { latitude: -4.4, longitude: 15.4 };
  render();
  assert.equal(animations.length, 0);
  map().props.onLayout({ nativeEvent: { layout: { width: 350, height: 400 } } });
  map().props.onMapReady(); render();
  assert.equal(animations.length, 1);
  for (let i = 0; i < 300; i++) map().props.onRegionChangeComplete({ ...point, latitudeDelta: 0.01, longitudeDelta: 0.01 });
  assert.equal(animations.length, 1);
  assert.equal(settled.length, 0);
  t.mock.timers.tick(700);
  const moved = { latitude: -4.5, longitude: 15.5, latitudeDelta: 0.01, longitudeDelta: 0.01 };
  map().props.onRegionChange(moved);
  map().props.onRegionChangeComplete(moved);
  assert.equal(pans.length, 1);
  assert.equal(settled.length, 1);
  hooks.unmount();
  t.mock.timers.tick(20_000);
});

test('the modal mounts its session only when visible and its map only after the opening animation', () => {
  const hooks = hookHarness();
  const load = loader({
    react: { ...React, ...hooks.react },
    'react-native': { Modal: 'Modal', StyleSheet: { create: x => x } },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    'react-native-safe-area-context': {},
    '@/store/api/googleMapsApi': {}, '@/store/api/userApi': {},
    '@/hooks/location-picker/useLocationPicker': {},
    '@/components/location-picker/LocationPickerMap': { LocationPickerMap: 'PickerMap' },
  });
  const Modal = load('components/LocationPickerModal.tsx').default;
  let dismissed = 0;
  const props = { visible: false, onClose() {}, onSelect() {}, onDismiss: () => dismissed++ };
  const render = () => hooks.render(() => Modal(props));
  assert.equal(render().props.children, false);
  render().props.onDismiss(); assert.equal(dismissed, 1, 'map dismissal is forwarded for safe follow-up navigation');
  props.visible = true;
  assert.equal(render().props.children.props.mapEnabled, false);
  render().props.onShow();
  assert.equal(render().props.children.props.mapEnabled, true);
  props.visible = false;
  assert.equal(render().props.children, false);
  props.visible = true;
  assert.equal(render().props.children.props.mapEnabled, false);
  hooks.unmount();
});

test('search overlays the map without resizing it and preserves its props; footer confirmation waits for a selected result', () => {
  let hooks = hookHarness();
  const mapSelections = [];
  const state = {
    selection: place, cameraTarget: point, route: [], query: '', searchOpen: false, suggestions: [],
    searching: false, resolving: false, locating: false, panning: false, addressLoading: false,
    recovery: { issue: null, error: '', busy: false, recover() {} },
    choose: (...args) => mapSelections.push(args), close() {}, locate() {}, resolvePlace() {}, startPanning() {}, settleMap() {}, confirm() {},
  };
  const react = { ...React, ...Object.fromEntries(Object.keys(hooks.react).map(key => [key, (...args) => hooks.react[key](...args)])) };
  const load = loader({
    react,
    'react-native': { Platform: { OS: 'android' }, StyleSheet: { create: x => x }, ActivityIndicator: 'Spinner', Modal: 'Modal', KeyboardAvoidingView: 'KeyboardAvoidingView', View: 'View', Text: 'Text', TextInput: 'TextInput', ScrollView: 'ScrollView', FlatList: 'FlatList', TouchableOpacity: 'Button' },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 24, bottom: 34 }) },
    '@/store/api/googleMapsApi': { useGetLandmarksQuery: () => ({ data: [] }) },
    '@/store/api/userApi': { useGetFavoriteLocationsQuery: () => ({ data: [] }) },
    '@/hooks/location-picker/useLocationPicker': { useLocationPicker: () => state },
    '@/components/location-picker/LocationPickerMap': { LocationPickerMap: 'PickerMap' },
  });
  const Modal = load('components/LocationPickerModal.tsx').default;
  const content = hooks.render(() => Modal({ visible: true, onClose() {}, onSelect() {} })).props.children;
  hooks = hookHarness();
  const render = () => hooks.render(() => content.type(content.props));
  const normal = render();
  const map = nodes(normal).find(node => node.type === 'PickerMap');
  map.props.onPress(point);
  assert.deepEqual(mapSelections, [[{ ...point, title: 'Point sélectionné', address: 'Position exacte enregistrée sur la carte' }, true]]);
  state.query = 'Gombe'; state.searchOpen = true;
  const searching = render();
  assert.equal(searching.type, 'KeyboardAvoidingView');
  const newMap = nodes(searching).find(node => node.type === 'PickerMap');
  for (const key of Object.keys(map.props)) assert.equal(newMap.props[key], map.props[key], `stable map prop: ${key}`);
  const list = nodes(searching).find(node => node.type === 'FlatList');
  assert.equal(list.props.keyboardShouldPersistTaps, 'handled');
  assert.equal(list.props.windowSize, 3);
  const confirm = nodes(searching).find(node => node.props.onPress === state.confirm);
  assert.equal(confirm.props.disabled, true);
  let guided = 0;
  Object.assign(state, { needsMapPoint: true, searchNotice: 'Lieu introuvable', notice: 'Lieu indisponible',
    chooseOnMap: () => { guided++; state.searchOpen = false; state.notice = null; } });
  const failed = nodes(render());
  const choice = failed.find(node => node.props.accessibilityLabel === 'Choisir sur la carte');
  assert.ok(choice);
  assert.equal(failed.some(node => node.type === 'FlatList' || node.props.onPress === state.confirm), false);
  assert.equal(failed.filter(node => node.type === 'Text' && /^Lieu /.test(node.props.children)).length, 1);
  choice.props.onPress();
  assert.equal(guided, 1);
  const guiding = nodes(render());
  assert.equal(guiding.find(node => node.type === 'PickerMap').props.guidePoint, true);
  assert.equal(guiding.some(node => node.props.onPress === state.confirm), false);
  state.needsMapPoint = false;
  state.searchOpen = false;
  state.addressLoading = true;
  const waiting = nodes(render());
  assert.equal(waiting.some(n => n.props.onPress === state.confirm || n.props.name === 'checkmark'), false);
  assert.equal(waiting.find(n => n.props.accessibilityRole === 'progressbar').props.accessibilityState.busy, true);
  assert.ok(waiting.some(n => n.type === 'Spinner'));
  state.addressLoading = false;
  state.addressUnavailable = true;
  assert.ok(nodes(render()).some(n => n.props.children === 'Utiliser ce point'));
  state.addressUnavailable = false;
  const custom = hooks.render(() => content.type({ ...content.props, confirmLabel: 'Confirmer ce départ' }));
  assert.ok(nodes(custom).some(node => node.type === 'Text' && node.props.children === 'Confirmer ce départ'));
  const styles = load('features/location-picker/LocationPicker.styles.ts').styles;
  assert.equal(styles.results.position, 'absolute');
  assert.equal(styles.workspace.flex, 1);
  assert.ok(styles.confirm.minHeight >= 44);
  assert.equal(styles.confirmText.flexShrink, 1, 'the departure label can wrap with larger fonts');
  assert.ok(require('./helpers/contrast.cjs').contrast(styles.confirm.backgroundColor, styles.confirmText.color) >= 4.5);
  let focuses = 0;
  nodes(custom).find(node => node.type === 'TextInput').props.ref.current = { focus: () => focuses++ };
  hooks.render(() => content.type({ ...content.props, focusSearchOnOpen: true, mapEnabled: false }));
  assert.equal(focuses, 0, 'wait for the native modal opening, not an arbitrary timeout');
  for (let i = 0; i < 3; i++) hooks.render(() => content.type({ ...content.props, focusSearchOnOpen: true, mapEnabled: true }));
  assert.equal(focuses, 1, 'only focus once; do not reopen the keyboard after map selection');
  hooks.unmount();
});

test('a resolved suggestion commits once and a stale response cannot replace it', async t => {
  const app = pickerApp(t);
  const slow = deferred();
  app.io.details = id => id === 'old' ? slow.promise : Promise.resolve(suggestion);
  const noPoint = { ...suggestion, coordinates: { latitude: null, longitude: null } };
  const pending = app.render().resolvePlace({ ...noPoint, id: 'old' });
  await app.render().resolvePlace(noPoint);
  slow.resolve({ ...suggestion, name: 'Obsolète' });
  await pending;
  assert.equal(app.calls.closed, 1);
  assert.equal(app.calls.selected.length, 1);
  assert.equal(app.calls.selected[0].title, 'Gombe');
});
const bookingRoad = [
  { latitude: -4.34, longitude: 15.3 },
  { latitude: -4.30, longitude: 15.3 },
  { latitude: -4.30, longitude: 15.38 },
];
const pickupOptions = { pickupLimitMeters: 100, routeStatus: 'ready', routeCoordinates: bookingRoad };

test('the first render with a delayed route already targets the suggestion without accepting it', t => {
  const app = pickerApp(t, { pickupLimitMeters: 100, routeStatus: 'loading', initialLocation: null });
  app.render();
  Object.assign(app.props, pickupOptions);
  const first = app.render();
  assert.equal(first.cameraTarget.latitude, bookingRoad[0].latitude);
  assert.equal(first.cameraTarget.longitude, bookingRoad[0].longitude);
  first.confirm();
  assert.equal(app.calls.selected.length, 0);
  assert.equal(app.render().addressLoading, true);
  t.mock.timers.tick(400);
  assert.equal(app.calls.reverse.length, 1);
});

test('a two metre correction across the booking limit invalidates the old pickup and can be reversed', async t => {
  const app = pickerApp(t, { ...pickupOptions, initialLocation: { ...place, latitude: -4.30, longitude: 15.34 } });
  const inside = { latitude: -4.30 + 0.00089, longitude: 15.34 };
  const outside = { ...inside, latitude: inside.latitude + 0.00002 };
  for (const target of [inside, outside]) {
    app.render().startPanning();
    app.render().settleMap(target);
    app.render().confirm();
    assert.equal(app.calls.selected.length, 0);
    t.mock.timers.tick(400);
    const request = app.calls.reverse.at(-1);
    assert.equal(request.args.lat, target.latitude);
    request.resolve({ formattedAddress: 'Avenue de test' });
    await flush();
  }
  app.render().confirm();
  assert.match(app.render().notice, /100 m/);
  assert.equal(app.calls.selected.length, 0);
  app.render().startPanning();
  app.render().settleMap(inside);
  app.render();
  app.render().confirm();
  assert.equal(app.calls.selected.length, 1);
  assert.equal(app.calls.selected[0].latitude, inside.latitude);
  assert.equal(app.calls.reverse.length, 2, 'the first address was cached');
});

test('booking opens on the closest street segment, resolves its own address, and waits for explicit confirmation', async t => {
  const initialLocation = { ...place, latitude: -4.309, longitude: 15.34, placeTypes: ['park'],
    addressComponents: [{ longName: 'Previous point', types: ['route'] }] };
  const app = pickerApp(t, { ...pickupOptions, initialLocation });
  const first = app.render();
  assert.equal(first.suggestedPickup, true);
  assert.equal(first.cameraTarget.latitude, -4.3);
  assert.equal(first.cameraTarget.longitude, 15.34);
  assert.equal(first.selection.latitude, first.cameraTarget.latitude);
  assert.equal(first.selection.placeTypes, undefined);
  assert.equal(first.selection.addressComponents, undefined);
  assert.notEqual(first.selection.address, initialLocation.address);
  assert.equal(first.addressLoading, true);
  first.confirm();
  assert.equal(app.calls.selected.length, 0);
  t.mock.timers.tick(400);
  assert.deepEqual(app.calls.reverse.map(r => r.args), [{ lat: -4.3, lng: 15.34, language: 'fr', region: 'cd' }]);
  app.calls.reverse[0].resolve({ formattedAddress: '12 Avenue du Marché', lat: -4.29, lng: 15.35 });
  await flush();
  const ready = app.render();
  assert.equal(ready.selection.address, '12 Avenue du Marché');
  assert.equal(app.calls.closed, 0);
  ready.confirm();
  assert.equal(app.calls.selected.length, 1);
  assert.equal(app.calls.selected[0].longitude, 15.34);
  assert.equal(app.calls.selected[0].latitude, -4.3);
  assert.equal(initialLocation.latitude, -4.309);
});

test('without a personal fix the pickup starts at the first road point, without a GPS prompt or implicit booking', t => {
  const app = pickerApp(t, { ...pickupOptions, initialLocation: null });
  const state = app.render();
  assert.equal(state.cameraTarget.latitude, bookingRoad[0].latitude);
  assert.equal(state.cameraTarget.longitude, bookingRoad[0].longitude);
  t.mock.timers.tick(8000);
  assert.equal(app.render().addressUnavailable, true);
  app.render().close();
  assert.equal(app.calls.positions, 0);
  assert.equal(app.calls.permissions, 0);
  assert.deepEqual(app.calls.selected, []);
});

test('a guest pickup already on the driver route keeps its original title and address', t => {
  const initialLocation = { ...bookingRoad[0], title: 'Gare', address: '12 Avenue de la Gare' };
  const app = pickerApp(t, { ...pickupOptions, initialLocation });
  const state = app.render();
  assert.equal(state.addressLoading, false);
  assert.equal(state.suggestedPickup, false);
  state.confirm();
  assert.equal(app.calls.selected[0].address, initialLocation.address);
  assert.equal(app.calls.reverse.length, 0);
});

test('retrying a missing road positions the untouched pickup once and never overrides a manual correction', async t => {
  const app = pickerApp(t, { ...pickupOptions, initialLocation: null, routeStatus: 'unavailable', routeCoordinates: undefined });
  app.render().confirm();
  app.props.routeStatus = 'loading';
  app.render().confirm();
  assert.equal(app.calls.selected.length, 0);
  Object.assign(app.props, pickupOptions);
  app.render();
  assert.equal(app.render().cameraTarget.latitude, -4.34);
  assert.equal(app.render().suggestedPickup, true);
  t.mock.timers.tick(400);
  const next = { latitude: -4.30045, longitude: 15.35 };
  app.render().settleMap(next); app.render();
  assert.equal(app.calls.reverse[0].aborted, true);
  app.calls.reverse[0].resolve({ formattedAddress: 'Ancien repère' }); await flush();
  app.props.routeCoordinates = [...bookingRoad];
  app.render();
  assert.equal(app.render().suggestedPickup, false);
  assert.deepEqual(app.render().cameraTarget, next, 'a retried map reopens on the manual selection');
  t.mock.timers.tick(400);
  app.calls.reverse[1].resolve({ formattedAddress: 'Rue du port' }); await flush();
  app.render().confirm();
  assert.equal(app.calls.selected[0].latitude, next.latitude);
  assert.equal(app.calls.selected[0].address, 'Rue du port');
});

test('a pickup chosen during loading is never silently snapped to a road that arrives later', t => {
  const app = pickerApp(t, { pickupLimitMeters: 100, routeStatus: 'loading' });
  app.render().choose({ ...place, latitude: -4.37 });
  Object.assign(app.props, pickupOptions);
  assert.equal(app.render().cameraTarget.latitude, -4.37);
  app.render().confirm();
  assert.equal(app.render().cameraTarget.latitude, -4.37);
  assert.equal(app.calls.selected.length, 0);
  assert.match(app.render().notice, /100 m/);
});

test('bad pickup geometry cannot project or confirm a point across a missing street', t => {
  const app = pickerApp(t, { ...pickupOptions, routeCoordinates: [bookingRoad[0], { latitude: NaN, longitude: 15 }, bookingRoad[2]] });
  assert.equal(app.render().suggestedPickup, false);
  assert.deepEqual(app.render().route, []);
  app.render().confirm();
  assert.equal(app.calls.selected.length, 0);
});

test('an original pickup outside 100 m cannot be moved onto the road; another choice can succeed', async t => {
  const app = pickerApp(t, { pickupLimitMeters: 100, routeStatus: 'ready',
    routeCoordinates: [{ latitude: -4.3, longitude: 15.3 }, { latitude: -4.3, longitude: 15.4 }] });
  await app.render().resolvePlace(suggestion);
  app.render().confirm();
  assert.equal(app.calls.closed, 0);
  assert.equal(app.render().selection.latitude, point.latitude);
  assert.match(app.render().notice, /100 m/);
  await app.render().resolvePlace({ ...suggestion, coordinates: { ...point, latitude: -4.30045 } });
  assert.equal(app.calls.closed, 1);
  assert.equal(app.calls.selected[0].latitude, -4.30045);
});
test('a parent rejection and a route still loading keep the picker available', async t => {
  let count = 0;
  const app = pickerApp(t, { routeStatus: 'loading', onSelect: () => ++count > 1 });
  await app.render().resolvePlace(suggestion);
  assert.equal(count, 0);
  app.props.routeStatus = 'ready';
  app.render().confirm();
  assert.equal(app.calls.closed, 0);
  app.render().confirm();
  assert.equal(app.calls.closed, 1);
});
test('an unresolved prediction keeps the typed address and cannot commit a previous point', async t => {
  const app = pickerApp(t);
  app.render().setQuery('Gombe avenue');
  app.io.details = async () => null;
  await app.render().resolvePlace({ ...suggestion, coordinates: undefined });
  assert.equal(app.render().searchOpen, true);
  assert.equal(app.render().query, 'Gombe avenue');
  assert.match(app.render().notice, /introuvable/);
  app.render().confirm();
  assert.equal(app.calls.geocode.length, 0);
  assert.equal(app.calls.selected.length, 0);
  await app.render().resolvePlace(suggestion);
  assert.equal(app.calls.selected.length, 1);
});
