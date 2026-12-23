const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const { isUsableNearbyDriverPosition } = loader()('services/nearbyDriverLocationPolicy.ts');
const native = { View: 'View', Text: 'Text', TouchableOpacity: 'Button', ScrollView: 'ScrollView',
  ActivityIndicator: 'Spinner', StyleSheet: { create: value => value, hairlineWidth: 1 } };
const mocks = { 'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' } };
const tick = () => new Promise(resolve => setImmediate(resolve));
function nodes(tree) {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  return React.isValidElement(tree) ? [tree, ...nodes(tree.props.children)] : [];
}
function text(tree) {
  if (typeof tree === 'string' || typeof tree === 'number') return String(tree);
  if (Array.isArray(tree)) return tree.map(text).join('');
  return React.isValidElement(tree) ? text(tree.props.children) : '';
}

test('availability is a driver-only profile menu setting; existing menu navigation is preserved', () => {
  const { ProfileMenu } = loader({ ...mocks,
    './ProfileDriverAvailabilityEntry': { ProfileDriverAvailabilityEntry: 'Availability' },
    './ProfileStoreReviewButton': { ProfileStoreReviewButton: 'StoreReview' },
  })('components/profile/ProfileMenu.tsx');
  const calls = [];
  const props = { menuItems: [{ label: 'Notifications', icon: 'notifications-outline', route: '/notifications' }],
    router: { push: path => calls.push(path) } };
  for (const isDriver of [true, false]) {
    const tree = ProfileMenu({ ...props, isDriver });
    assert.equal(nodes(tree).some(node => node.type === 'Availability'), isDriver);
    const notifications = nodes(tree).find(node => node.type === 'Button' && text(node) === 'Notifications');
    assert.ok(notifications, 'the Notifications menu entry remains available for both roles');
    notifications.props.onPress();
  }
  assert.deepEqual(calls, ['/notifications', '/notifications']);
});

test('profile entry explains its purpose, honors the server flag and skips reads offscreen', () => {
  let enabled = true, active = true, options;
  const calls = [];
  const { ProfileDriverAvailabilityEntry } = loader({ ...mocks,
    'expo-router': { useRouter: () => ({ push: path => calls.push(path) }) },
    '@/hooks/useAppIsActive': { useScreenIsActive: () => active },
    '@/store/api/driverDispatchApi': { useDriverDispatchStatusQuery: (_arg, opts) => {
      options = opts; return { data: { enabled } };
    } },
  })('components/profile/ProfileDriverAvailabilityEntry.tsx');
  const tree = ProfileDriverAvailabilityEntry();
  assert.match(text(tree), /Localisation et alertes/);
  assert.match(text(tree), /Partage de position et réglages des notifications/);
  tree.props.onPress();
  assert.deepEqual(calls, ['/driver-availability']);
  assert.equal(options.skip, false);
  active = false; ProfileDriverAvailabilityEntry(); assert.equal(options.skip, true);
  enabled = false; assert.equal(ProfileDriverAvailabilityEntry(), null);
});


function coordinator({ authenticated = true, signingOut = false, role = 'driver', permission = async () => ({ granted: true }),
  nativeRunning = false, acknowledged = false, activeRide = false, nativeError = false,
  position = async () => ({ timestamp: Date.now(), coords: { latitude: 1, longitude: 2, accuracy: 20 } }) } = {}) {
  const hooks = hookHarness(), calls = [], routes = [];
  let active = true, online = true;
  let sentAt = acknowledged ? Date.now() : -Infinity;
  const user = { id: 'driver', role };
  const state = { enabled: true, automatic: true, pendingOfferId: null };
  const appState = { currentState: 'active' };
  const renew = body => ({ unwrap: async () => { calls.push(body); } });
  const refetch = () => ({ unwrap: async () => state });
  const Screen = loader({
    react: hooks.react, 'react-native': { AppState: appState },
    'expo-router': { useRouter: () => ({ navigate: path => routes.push(path) }) },
    'expo-location': { getForegroundPermissionsAsync: () => { calls.push('permission'); return permission(); } },
    '@/hooks/useAppIsActive': { useAppIsActive: () => active },
    '@/store/hooks': { useAppSelector: selector => selector({ auth: { isAuthenticated: authenticated,
      logoutRequestId: signingOut ? 'logout-request' : undefined }, zwangaApi: { config: { online } } }) },
    '@/store/selectors': { selectIsAuthenticated: state => state.auth.isAuthenticated },
    '@/utils/accountRole': { isDriverAccount: value => value?.role === 'driver' },
    '@/store/api/userApi': { useGetCurrentUserQuery: () => ({ data: user }) },
    '@/store/api/driverDispatchApi': {
      useDriverDispatchStatusQuery: () => ({ data: state, refetch }),
      useRecordDriverPositionMutation: () => [renew],
    },
    '@/services/currentLocationRequest': { requestCurrentLocation: (...args) => { calls.push('gps'); return position(...args); } },
    '@/services/nearbyDriverLocation': {
      hasActiveRideLocationSession: async () => activeRide,
      isNearbyDriverLocationEnabled: async () => true,
      ensureNearbyDriverLocation: async () => { if (nativeError) throw new Error('native unavailable'); return nativeRunning; },
      pauseNearbyDriverLocation: async () => {}, subscribeNearbyDriverLocation: () => () => {},
    },
    '@/services/nearbyDriverPositionDelivery': {
      needsNearbyDriverPosition: () => Date.now() - sentAt >= 180000,
      sendNearbyDriverPosition: async (_id, location) => {
      if (isUsableNearbyDriverPosition(location)) {
        await renew({ latitude: location.coords.latitude,
        longitude: location.coords.longitude, accuracy: location.coords.accuracy,
        recordedAt: new Date(location.timestamp).toISOString() }).unwrap();
        sentAt = Date.now();
      }
    } },
  })('components/DriverPresenceCoordinator.tsx').DriverPresenceCoordinator;
  return { hooks, state, calls, routes, render: () => hooks.render(Screen),
    setOnline: value => { online = value; },
    deactivate: () => { active = false; appState.currentState = 'background'; } };
}

test('presence never navigates on its own, even with a cached offer offline or an ongoing ride', async t => {
  for (const activeRide of [true, false]) {
    const app = coordinator({ activeRide }); t.after(() => app.hooks.unmount());
    app.state.pendingOfferId = 'offer'; app.setOnline(false); app.render(); await tick();
    app.setOnline(true); app.render(); await tick(); assert.deepEqual(app.routes, []);
  }
});

test('network reconnection cannot start discovery while the driver opted out', async t => {
  const app = coordinator(); t.after(() => app.hooks.unmount());
  app.state.driverOnline = false;
  for (const connected of [true, false, true]) {
    app.setOnline(connected); app.render(); await tick();
    assert.deepEqual(app.calls, []);
  }
  app.state.driverOnline = true; app.render(); await tick();
  assert.deepEqual(app.calls.slice(0, 2), ['permission', 'gps']);
});

test('fresh authorized GPS is sent automatically, without a vehicle selection or permission prompt', async () => {
  const app = coordinator(); app.render(); await tick();
  assert.deepEqual(app.calls.slice(0, 2), ['permission', 'gps']);
  assert.deepEqual(Object.keys(app.calls[2]).sort(), ['accuracy', 'latitude', 'longitude', 'recordedAt']);
  assert.equal(app.calls[2].accuracy, 20);
  app.hooks.unmount();
});

test('automatic discovery never runs for a passenger, logged-out session or disabled service', async () => {
  for (const options of [{ role: 'passenger' }, { authenticated: false }, { signingOut: true }, {}]) {
    const app = coordinator(options);
    if (!Object.keys(options).length) app.state.enabled = false;
    app.render(); await tick();
    assert.deepEqual(app.calls, []);
    app.hooks.unmount();
  }
});

test('foreground discovery never advertises an old cached fix as live', async () => {
  const timestamp = Date.now() - 86400000;
  const app = coordinator({ position: async () => ({ timestamp, coords: { latitude: 1, longitude: 2, accuracy: 20 } }) });
  app.render(); await tick();
  assert.deepEqual(app.calls, ['permission', 'gps']);
  app.hooks.unmount();
});

test('denied permission, missing coordinates and poor precision cannot update discovery', async () => {
  for (const options of [
    { permission: async () => ({ granted: false }) },
    { position: async () => ({ timestamp: Date.now(), coords: { accuracy: 10 } }) },
    { position: async () => ({ timestamp: Date.now(), coords: { latitude: 1, longitude: 2, accuracy: 300 } }) },
    { position: async () => { throw new Error('unavailable'); } },
  ]) {
    const app = coordinator(options); app.render(); await tick();
    assert.equal(app.calls.filter(value => typeof value === 'object').length, 0);
    app.hooks.unmount();
  }
});

test('foreground GPS is aborted on background and cannot publish a delayed fix', async () => {
  let complete, signal;
  const app = coordinator({ position: (_fresh, abortSignal) => {
    signal = abortSignal; return new Promise(resolve => { complete = resolve; });
  } });
  app.render(); await tick();
  app.deactivate(); app.render();
  assert.equal(signal.aborted, true);
  complete({ timestamp: Date.now(), coords: { accuracy: 10 } }); await tick();
  assert.deepEqual(app.calls, ['permission', 'gps']);
  app.hooks.unmount();
});

test('a missing signal backs off and never escalates periodic reads to high accuracy', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
  const options = [];
  const app = coordinator({ position: async (_, signal, opts) => { options.push(opts); return null; } });
  t.after(() => app.hooks.unmount());
  app.render(); await tick();
  for (let i = 0; i < 5; i++) { t.mock.timers.tick(15000); await tick(); }
  assert.equal(options.length, 2);
  assert.equal(options[0].allowHighAccuracyFallback, false);
});

test('foreground refreshes stop when the app leaves the foreground', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
  const app = coordinator(); app.render(); await tick();
  t.mock.timers.tick(180000); await tick();
  assert.equal(app.calls.filter(value => typeof value === 'object').length, 2);
  app.deactivate(); app.render();
  t.mock.timers.tick(360000); await tick();
  assert.equal(app.calls.filter(value => typeof value === 'object').length, 2);
  app.hooks.unmount();
});

test('recently acknowledged native discovery or an active ride never adds a foreground GPS reader', async () => {
  for (const options of [{ nativeRunning: true, acknowledged: true }, { activeRide: true }]) {
    const app = coordinator(options); app.render(); await tick();
    assert.deepEqual(app.calls, []); app.hooks.unmount();
  }
});

test('a failed native start preserves existing foreground discovery', async () => {
  const app = coordinator({ nativeError: true }); app.render(); await tick();
  assert.deepEqual(app.calls.slice(0, 2), ['permission', 'gps']);
  assert.equal(app.calls.filter(value => typeof value === 'object').length, 1);
  app.hooks.unmount();
});

test('presence does not poll offline and resumes once on reconnect', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const app = coordinator(); app.setOnline(false); app.render(); await tick();
  t.mock.timers.tick(135000); await tick(); assert.equal(app.calls.length, 0);
  app.setOnline(true); app.render(); await tick();
  assert.equal(app.calls.filter(value => typeof value === 'object').length, 1);
  app.setOnline(false); app.render(); t.mock.timers.tick(135000); await tick();
  assert.equal(app.calls.filter(value => typeof value === 'object').length, 1);
  app.hooks.unmount();
});

test('settings explain last-known positions while remaining compatible with legacy server expiry', () => {
  const calls = [], hooks = hookHarness();
  const status = { enabled: true, automatic: true, positionFreshSeconds: 300 };
  const Screen = loader({ ...mocks, react: hooks.react,
    '@/store/hooks': { useAppSelector: select => select({ zwangaApi: { config: { online: true } } }) },
    '@/components/home/DriverAvailabilitySwitch': { DriverAvailabilitySwitch: 'DriverSwitch' },
    '@/components/profile/NearbyDriverLocationPermission': { NearbyDriverLocationPermission: 'LocationPermission' },
    '@/services/driverAlertChannel': { openDriverAlertSettings: async () => calls.push('alert-settings') },
    'expo-router': { useRouter: () => ({ back() {} }) },
    'react-native-safe-area-context': { SafeAreaView: 'SafeArea' },
    '@/hooks/useAppIsActive': { useScreenIsActive: () => true },
    '@/store/api/driverDispatchApi': { useDriverDispatchStatusQuery: () => ({
      data: status,
    }) },
  })('app/driver-availability.tsx').default;
  let tree = hooks.render(Screen);
  assert.match(text(tree), /Son et notifications/);
  assert.doesNotMatch(text(tree), /5 minute|position trop ancienne/);
  assert.doesNotMatch(text(tree), /Places proposées|Avec quel véhicule|Me rendre disponible/);
  assert.doesNotMatch(text(tree), /dès la connexion/);
  nodes(tree).find(node => node.props.accessibilityLabel === 'Régler le son et les notifications').props.onPress();
  assert.deepEqual(calls, ['alert-settings']);
  nodes(tree).find(node => node.type === 'Button' && /Comprendre les alertes/.test(text(node))).props.onPress();
  tree = hooks.render(Screen);
  assert.match(text(tree), /Hors ligne, les nouvelles demandes sont suspendues/);
  assert.match(text(tree), /5 minute/);
  assert.match(text(tree), /position trop ancienne/);
  status.locationPolicy = 'last_known'; status.positionExpires = true;
  assert.match(text(hooks.render(Screen)), /5 minute/, 'legacy rows still expire until a new GPS update');
  status.positionExpires = false;
  tree = hooks.render(Screen);
  assert.match(text(tree), /Hors trajet, votre dernière position connue/);
  assert.match(text(tree), /même si elle est ancienne/);
  assert.match(text(tree), /pas forcément votre emplacement actuel/);
  assert.doesNotMatch(text(tree), /5 minute|position trop ancienne/);
  status.alertLocationMaxAgeSeconds = 48 * 3600; status.needsLocationRefresh = true;
  tree = hooks.render(Screen);
  assert.match(text(tree), /Actualisez votre position pour recevoir les commandes proches/);
  assert.match(text(tree), /moins de 48 heures/);
  assert.doesNotMatch(text(tree), /utilisée même si elle est ancienne/);
  hooks.unmount();
});
