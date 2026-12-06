const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

const tick = () => new Promise(resolve => setImmediate(resolve));
// The screen's own state component has no hooks: render it in place.
const resolve = node => node && typeof node === 'object' && typeof node.type === 'function' ? resolve(node.type(node.props)) : node;
const parts = node => [node.props?.children, node.props?.ListHeaderComponent, node.props?.ListEmptyComponent];
const all = value => { const node = resolve(value);
  return !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(all) : [node, ...parts(node).flatMap(all)]; };
const words = value => { const node = resolve(value);
  return node == null || typeof node === 'boolean' ? '' : Array.isArray(node) ? node.map(words).join('')
    : typeof node === 'object' ? parts(node).map(words).join(' ') : String(node); };
const plain = node => words(node).replace(/\s+/g, ' ');
const zone = (patch = {}) => ({ id: 'z1', latitude: -4.325, longitude: 15.315, radiusMeters: 700, level: 'high', recentRequests: 6,
  waitingRequests: 2, nearbyDrivers: 1, distanceMeters: 7400, withinReceptionRadius: false, approachMeters: 2400, ...patch });
const zones = (patch = {}) => ({ generatedAt: '2026-12-04T10:00:00.000Z', windowMinutes: 60, receptionRadiusMeters: 5000,
  searchRadiusMeters: 30000, receivingOrders: true, zones: [zone(), zone({ id: 'z2', level: 'low', withinReceptionRadius: true, approachMeters: 0, distanceMeters: 900 })], ...patch });

function fixture() {
  const hooks = hookHarness(), calls = [];
  const state = { active: true, user: { id: 'driver', role: 'driver' }, hookActive: null, openUrl: async () => {},
    model: { online: true, data: zones(), refreshing: false, loading: false, failed: false, positionRequired: false, error: null,
      coordinates: { latitude: -4.4, longitude: 15.25 }, delivery: 'sent', positionTransmitted: true, refresh: async () => { calls.push('refresh'); } } };
  const Screen = loader({ react: { ...React, ...hooks.react, memo: component => component },
    'react-native': { View: 'View', Text: 'Text', TouchableOpacity: 'Button', FlatList: 'List', ActivityIndicator: 'Spinner', RefreshControl: 'Refresh',
      StyleSheet: { create: value => value }, Linking: { openURL: url => { calls.push(url); return state.openUrl(); } } },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    'react-native-safe-area-context': { SafeAreaView: 'SafeArea' },
    'expo-router': { useRouter: () => ({ canGoBack: () => false, back: () => calls.push('back'), replace: route => calls.push(['replace', route]),
      push: route => calls.push(['push', route]) }) },
    '@/features/demand-zones/DemandZonesMap': { DemandZonesMap: 'Map' },
    '@/hooks/demand-zones/useDemandZones': { useDemandZones: active => { state.hookActive = active; return state.model; } },
    '@/hooks/useAppIsActive': { useScreenIsActive: () => state.active },
    '@/store/hooks': { useAppSelector: select => select({ auth: { user: state.user } }) },
  })('app/driver-demand-zones.tsx').default;
  const render = () => hooks.render(Screen);
  const button = (tree, label) => all(tree).find(node => node.type === 'Button' && (plain(node).trim() === label || node.props.accessibilityLabel === label));
  const rows = tree => { const list = all(tree).find(node => node.type === 'List');
    return list.props.data.map(item => { const element = list.props.renderItem({ item }); return element.type(element.props); }); };
  return { hooks, calls, state, render, button, rows, list: tree => all(tree).find(node => node.type === 'List') };
}

test('the screen shows the map, then every zone with its demand, its distance and what it takes to receive its orders', () => {
  const f = fixture(), tree = f.render();
  assert.equal(f.state.hookActive, true);
  assert.match(plain(tree), /Zones de forte demande/);
  const map = all(tree).find(node => node.type === 'Map');
  assert.deepEqual(map.props.zones.map(item => item.id), ['z1', 'z2']);
  assert.deepEqual(map.props.position, { latitude: -4.4, longitude: 15.25 });
  assert.match(plain(tree), /Mis à jour à \d{2}:\d{2} · commandes des 60 dernières minutes · vous recevez les commandes à moins de 5 km\./);
  const [far, near] = f.rows(tree).map(plain);
  assert.match(far, /Forte demande/); assert.match(far, /à 7,4 km/); assert.match(far, /2 commandes en attente/);
  assert.match(far, /Approchez-vous de 2,4 km.*environ 3 minutes/);
  assert.match(near, /Demande faible/); assert.match(near, /Vous recevez déjà les commandes de cette zone\./);
  assert.doesNotMatch(plain(tree), /Vous ne recevez pas les commandes/);
  f.hooks.unmount();
});

test('a zone can be shown on the map or opened in the maps application, and a failure to open is said', async () => {
  const f = fixture(); let tree = f.render();
  const row = () => f.rows(tree)[0];
  all(row()).find(node => node.type === 'Button' && /Voir sur la carte/.test(plain(node))).props.onPress();
  tree = f.render();
  assert.equal(all(tree).find(node => node.type === 'Map').props.focusedZoneId, 'z1');
  all(row()).find(node => node.type === 'Button' && /Itinéraire/.test(plain(node))).props.onPress();
  assert.equal(f.calls.at(-1), 'https://www.google.com/maps/dir/?api=1&destination=-4.325,15.315&travelmode=driving');
  f.state.openUrl = async () => { throw new Error('no application'); };
  all(row()).find(node => node.type === 'Button' && /Itinéraire/.test(plain(node))).props.onPress();
  await tick(); tree = f.render();
  assert.match(plain(tree), /Impossible d’ouvrir l’itinéraire sur ce téléphone\./);
  f.hooks.unmount();
});

test('a driver who is not receiving orders is invited to go online, and manual refresh is available', () => {
  const f = fixture(); f.state.model.data = zones({ receivingOrders: false });
  const tree = f.render();
  assert.match(plain(tree), /Vous ne recevez pas les commandes pour le moment/);
  assert.doesNotMatch(f.rows(tree).map(plain).join(' '), /recevez déjà/);
  f.button(tree, 'Me mettre en ligne').props.onPress();
  assert.deepEqual(f.calls.at(-1), ['push', '/driver-availability']);
  f.button(tree, 'Actualiser les zones').props.onPress();
  f.list(tree).props.refreshControl.props.onRefresh();
  assert.deepEqual(f.calls.filter(call => call === 'refresh'), ['refresh', 'refresh']);
  f.button(tree, 'Retour').props.onPress();
  assert.deepEqual(f.calls.at(-1), ['replace', '/(tabs)']);
  f.hooks.unmount();
});

test('empty, loading, offline, failed and non-driver states are distinct and never look like an empty map', () => {
  const f = fixture();
  f.state.model.data = zones({ zones: [] });
  assert.match(plain(f.render()), /Aucune zone de forte demande autour de vous.*à moins de 30 km/);

  Object.assign(f.state.model, { data: null, loading: true });
  assert.match(plain(f.render()), /Recherche des zones où les passagers commandent/);
  assert.equal(f.button(f.render(), 'Actualiser les zones').props.disabled, true);

  Object.assign(f.state.model, { loading: false, failed: true, error: null });
  let tree = f.render();
  assert.match(plain(tree), /Zones indisponibles/);
  assert.doesNotMatch(plain(tree), /Recherche des zones/);
  f.button(tree, 'Réessayer').props.onPress(); assert.equal(f.calls.at(-1), 'refresh');

  Object.assign(f.state.model, { data: zones(), failed: true });
  tree = f.render();
  assert.match(plain(tree), /Actualisation impossible\. Les dernières zones chargées restent affichées\./);
  assert.equal(f.rows(tree).length, 2);

  Object.assign(f.state.model, { online: false, failed: false });
  assert.match(plain(f.render()), /Connexion nécessaire/);

  f.state.model.online = true; f.state.user = { id: 'passenger', role: 'passenger' };
  tree = f.render();
  assert.match(plain(tree), /Réservé aux conducteurs/);
  assert.equal(f.state.hookActive, false, 'a passenger account never locates or reads the zones');
  f.state.user = { id: 'driver', role: 'driver' }; f.state.active = false; f.render();
  assert.equal(f.state.hookActive, false, 'nothing runs while the screen is not visible');
  f.hooks.unmount();
});

test('a missing position explains why and where to fix it, without asking for a permission from this screen', () => {
  const f = fixture();
  Object.assign(f.state.model, { data: null, failed: true, positionRequired: true, delivery: 'permission', coordinates: null,
    error: { status: 400, data: { statusCode: 400, code: 'DRIVER_POSITION_REQUIRED', message: 'Activez la localisation pour voir les zones où les passagers commandent.' } } });
  let tree = f.render();
  assert.match(plain(tree), /Position requise/);
  assert.match(plain(tree), /Activez la localisation pour voir les zones où les passagers commandent\. La localisation n’est pas autorisée pour Zwanga\./);
  f.button(tree, 'Localisation et alertes').props.onPress();
  assert.deepEqual(f.calls.at(-1), ['push', '/driver-availability']);
  f.button(tree, 'Actualiser').props.onPress(); assert.equal(f.calls.at(-1), 'refresh');

  f.state.model.delivery = 'gps';
  tree = f.render();
  assert.match(plain(tree), /Vérifiez que le GPS est activé/);
  assert.equal(f.button(tree, 'Localisation et alertes'), undefined);
  f.hooks.unmount();
});

test('the driver space leads to the zones: location settings and the nearby orders tab, never the passenger views', () => {
  const calls = [];
  const settingsHooks = hookHarness();
  const Settings = loader({ react: settingsHooks.react,
    'react-native': { View: 'View', Text: 'Text', TouchableOpacity: 'Button', ScrollView: 'Scroll', ActivityIndicator: 'Spinner', StyleSheet: { create: value => value } },
    '@expo/vector-icons': { Ionicons: 'Icon' }, 'react-native-safe-area-context': { SafeAreaView: 'SafeArea' },
    'expo-router': { useRouter: () => ({ canGoBack: () => true, back() {}, replace() {}, push: route => calls.push(route) }) },
    '@/hooks/useAppIsActive': { useScreenIsActive: () => true },
    '@/store/hooks': { useAppSelector: select => select({ zwangaApi: { config: { online: true } } }) },
    '@/store/api/driverDispatchApi': { useDriverDispatchStatusQuery: () => ({ data: { enabled: true, automatic: true, available: true }, isError: false, isFetching: false, refetch() {} }) },
    '@/components/profile/NearbyDriverLocationPermission': { NearbyDriverLocationPermission: 'Location' },
    '@/components/profile/DriverFullScreenPreference': { DriverFullScreenPreference: 'Fullscreen' },
    '@/services/driverAlertChannel': { openDriverAlertSettings: async () => {} },
  })('app/driver-availability.tsx').default;
  const settings = settingsHooks.render(Settings);
  const entry = all(settings).find(node => node.type === 'Button' && node.props.accessibilityLabel === 'Voir les zones de forte demande');
  assert.match(plain(entry), /Zones de forte demande/);
  entry.props.onPress();
  assert.deepEqual(calls, ['/driver-demand-zones']);
  settingsHooks.unmount();

  const requestsHooks = hookHarness();
  const data = { isDriver: true };
  const Requests = loader({ react: { ...React, ...requestsHooks.react },
    'react-native': { View: 'View', Text: 'Text', TouchableOpacity: 'Button', TextInput: 'Input', FlatList: 'List', ActivityIndicator: 'Spinner',
      RefreshControl: 'Refresh', StyleSheet: { create: value => value, hairlineWidth: 1 }, Keyboard: { dismiss() {} } },
    'expo-router': { useRouter: () => ({ push: route => calls.push(route), back() {} }), useLocalSearchParams: () => ({}) },
    '@expo/vector-icons': { Ionicons: 'Icon' }, 'react-native-safe-area-context': { SafeAreaView: 'SafeArea' },
    '@/features/requests/DriverOffersList': { DriverOffersList: 'OffersList' },
    '@/hooks/requests/useRequestsData': { useRequestsData: tab => ({ activeTab: data.isDriver ? tab : 'my-requests', requests: [], isDriver: data.isDriver,
      isLoading: false, isFetching: false, isError: false, hasData: true, proximityAvailable: true, refresh() {}, pagination: {} }) },
  })('app/requests.tsx').default;
  const link = tree => all(tree).find(node => node.type === 'Button' && /Voir les zones de forte demande/.test(plain(node)));
  let tree = requestsHooks.render(Requests);
  link(tree).props.onPress();
  assert.deepEqual(calls, ['/driver-demand-zones', '/driver-demand-zones']);
  all(tree).find(node => node.type === 'Button' && plain(node).trim() === 'Mes commandes').props.onPress();
  assert.equal(link(requestsHooks.render(Requests)), undefined, 'only on the tab of nearby orders');
  requestsHooks.unmount();
  const passengerHooks = hookHarness(); data.isDriver = false;
  const Passenger = loader({ react: { ...React, ...passengerHooks.react },
    'react-native': { View: 'View', Text: 'Text', TouchableOpacity: 'Button', TextInput: 'Input', FlatList: 'List', ActivityIndicator: 'Spinner',
      RefreshControl: 'Refresh', StyleSheet: { create: value => value, hairlineWidth: 1 }, Keyboard: { dismiss() {} } },
    'expo-router': { useRouter: () => ({ push() {}, back() {} }), useLocalSearchParams: () => ({}) },
    '@expo/vector-icons': { Ionicons: 'Icon' }, 'react-native-safe-area-context': { SafeAreaView: 'SafeArea' },
    '@/features/requests/DriverOffersList': { DriverOffersList: 'OffersList' },
    '@/hooks/requests/useRequestsData': { useRequestsData: () => ({ activeTab: 'my-requests', requests: [], isDriver: false,
      isLoading: false, isFetching: false, isError: false, hasData: true, proximityAvailable: false, refresh() {}, pagination: {} }) },
  })('app/requests.tsx').default;
  assert.equal(link(passengerHooks.render(Passenger)), undefined, 'a passenger never sees the driver link');
  passengerHooks.unmount();

  const stack = require('node:fs').readFileSync(require('node:path').join(__dirname, '../components/ProtectedAppStack.tsx'), 'utf8');
  assert.match(stack, /<Stack\.Screen name="driver-demand-zones" \/>/, 'the route is registered behind authentication');
});

test('the map outlines one ring per zone in its level colour, marks the driver, and only moves on an explicit choice', () => {
  const hooks = hookHarness(), commands = [];
  const lifecycle = { shouldRenderMap: true, isMapReady: true, options: null, onMapReady() {}, onMapLayout() {},
    runMapCommand: command => command({ animateToRegion: (region, duration) => commands.push([region, duration]) }) };
  const { DemandZonesMap } = loader({ react: { ...React, ...hooks.react, memo: component => component },
    'react-native': { View: 'View', Text: 'Text', Platform: { OS: 'android' }, StyleSheet: { create: value => value, absoluteFill: {} } },
    'react-native-maps': { __esModule: true, default: 'MapView', Marker: 'Marker', Polyline: 'Polyline', PROVIDER_GOOGLE: 'google' },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/assets/images/map-markers/user-location-marker.png': 1,
    '@/hooks/navigation/useNavigationMapLifecycle': { useNavigationMapLifecycle: options => { lifecycle.options = options; return lifecycle; } },
  })('features/demand-zones/DemandZonesMap.tsx');
  const props = { active: true, zones: zones().zones, position: { latitude: -4.4, longitude: 15.25 }, focusedZoneId: null };
  const render = () => hooks.render(() => DemandZonesMap(props));
  let tree = render();
  assert.deepEqual([lifecycle.options.screenKey, lifecycle.options.enabled], ['demand-zones', true]);
  const map = all(tree).find(node => node.type === 'MapView');
  assert.equal(map.props.provider, 'google'); assert.equal(map.props.showsUserLocation, false);
  const rings = all(tree).filter(node => node.type === 'Polyline');
  assert.deepEqual(rings.map(ring => ring.props.strokeColor), ['#DC2626', '#2980B9']);
  assert.ok(rings.every(ring => ring.props.coordinates.length === 37 && ring.props.strokeWidth === 3));
  assert.deepEqual(all(tree).find(node => node.type === 'Marker').props.coordinate, props.position);
  assert.match(plain(tree), /Forte demande.*Demande moyenne.*Demande faible/);
  assert.deepEqual(commands, [], 'periodic refreshes never move the camera');

  props.focusedZoneId = 'z2'; tree = render();
  assert.deepEqual(commands, [[{ latitude: -4.325, longitude: 15.315, latitudeDelta: 0.03, longitudeDelta: 0.03 }, 300]]);
  assert.deepEqual(all(tree).filter(node => node.type === 'Polyline').map(ring => ring.props.strokeWidth), [3, 5]);
  props.zones = zones().zones; render();
  assert.equal(commands.length, 1, 'new data for the same choice does not move the camera again');

  const farZone = { ...zones().zones[0], id: 'z-far', latitude: -4.47, longitude: 15.3 };
  props.zones = [...zones().zones, farZone]; render();
  assert.equal(commands.length, 1, 'a chosen zone stays in view when another zone appears');
  props.focusedZoneId = null; props.zones = zones().zones; render();
  props.zones = [...zones().zones, farZone]; render();
  assert.equal(commands.length, 2, 'a zone that appears outside the first frame is shown once');
  assert.ok(commands[1][0].latitudeDelta > 0.03 && commands[1][0].latitude < -4.3 && commands[1][1] === 300);
  props.zones = [...zones().zones, { ...farZone }]; render();
  props.zones = zones().zones; render();
  assert.equal(commands.length, 2, 'the same zones, or a zone that disappears, never move the camera');

  props.position = null; props.focusedZoneId = null;
  assert.equal(all(render()).find(node => node.type === 'Marker'), undefined);
  lifecycle.shouldRenderMap = false;
  tree = render();
  assert.equal(all(tree).find(node => node.type === 'MapView'), undefined, 'the native map is not mounted while the lifecycle forbids it');
  assert.match(plain(tree), /Ouverture de la carte/);
  hooks.unmount();

  const empty = hookHarness();
  const Empty = loader({ react: { ...React, ...empty.react, memo: component => component },
    'react-native': { View: 'View', Text: 'Text', Platform: { OS: 'ios' }, StyleSheet: { create: value => value, absoluteFill: {} } },
    'react-native-maps': { __esModule: true, default: 'MapView', Marker: 'Marker', Polyline: 'Polyline', PROVIDER_GOOGLE: 'google' },
    '@expo/vector-icons': { Ionicons: 'Icon' }, '@/assets/images/map-markers/user-location-marker.png': 1,
    '@/hooks/navigation/useNavigationMapLifecycle': { useNavigationMapLifecycle: options => ({ ...lifecycle, shouldRenderMap: options.enabled }) },
  })('features/demand-zones/DemandZonesMap.tsx').DemandZonesMap;
  tree = empty.render(() => Empty({ active: true, zones: [], position: null, focusedZoneId: null }));
  assert.equal(all(tree).find(node => node.type === 'MapView'), undefined);
  assert.match(plain(tree), /La carte s’affiche dès qu’une zone est signalée\./);
  empty.unmount();
});
