const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

const tick = () => new Promise(resolve => setImmediate(resolve));
// The screen's own state component has no hooks: render it in place.
const resolve = node => node && typeof node === 'object' && typeof node.type === 'function' ? resolve(node.type(node.props)) : node;
const parts = node => [node.props?.children, node.props?.ListHeaderComponent, node.props?.ListEmptyComponent, node.props?.ListFooterComponent];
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

const order = (patch = {}) => ({ id: 'r1', passengerName: 'Sarah', passengerGender: 'female', numberOfSeats: 2, maxPricePerSeat: 2500,
  departureDateMin: new Date().toISOString(), departureDateMax: new Date(Date.now() + 3_600_000).toISOString(),
  departure: { name: 'Rond-point Ngaba', lat: -4.39, lng: 15.31 }, arrival: { name: 'Gare centrale' }, offers: [], ...patch });
const passenger = (patch = {}) => ({ request: order(patch), coordinate: { latitude: -4.39, longitude: 15.31 }, distanceMeters: 1200 });

function fixture() {
  const hooks = hookHarness(), calls = [];
  const state = { active: true, user: { id: 'driver', role: 'driver' }, hookActive: null,
    model: { online: true, data: zones(), refreshing: false, loading: false, failed: false, positionRequired: false, error: null,
      coordinates: { latitude: -4.4, longitude: 15.25 }, delivery: 'sent', positionTransmitted: true, refresh: async () => { calls.push('refresh'); } },
    nearby: { passengers: [], userId: 'driver', failed: false, refusingId: null, refusalError: null, refresh: () => calls.push('refresh-orders'),
      refuse: async id => { calls.push(['refuse', id]); }, clearRefusalError: () => {} },
    journey: { route: null, loadingZoneId: null, error: null, start: async zone => { calls.push(['route', zone.id]); }, clear: () => calls.push('clear-route') } };
  const Screen = loader({ react: { ...React, ...hooks.react, memo: component => component },
    'react-native': { View: 'View', Text: 'Text', TouchableOpacity: 'Button', ScrollView: 'Scroll', ActivityIndicator: 'Spinner',
      StyleSheet: { create: value => value } },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    'react-native-safe-area-context': { SafeAreaView: 'SafeArea' },
    'expo-router': { useRouter: () => ({ canGoBack: () => false, back: () => calls.push('back'), replace: route => calls.push(['replace', route]),
      push: route => calls.push(['push', route]) }) },
    '@/features/demand-zones/DemandZonesMap': { DemandZonesMap: 'Map' },
    '@/hooks/demand-zones/useDemandZones': { useDemandZones: active => { state.hookActive = active; return state.model; } },
    '@/hooks/demand-zones/useNearbyPassengers': { useNearbyPassengers: () => state.nearby },
    '@/hooks/demand-zones/useDemandRoute': { useDemandRoute: () => state.journey },
    '@/hooks/useAppIsActive': { useScreenIsActive: () => state.active },
    '@/store/hooks': { useAppSelector: select => select({ auth: { user: state.user } }) },
  })('app/driver-demand-zones.tsx').default;
  const render = () => hooks.render(Screen);
  const button = (tree, label) => all(tree).find(node => node.type === 'Button' && (label instanceof RegExp
    ? label.test(node.props.accessibilityLabel || plain(node)) : plain(node).trim() === label || node.props.accessibilityLabel === label));
  const map = tree => all(tree).find(node => node.type === 'Map');
  return { hooks, calls, state, render, button, map };
}

test('under the map, one zone at a time: the strongest first, and a number to switch without scrolling a list', () => {
  const f = fixture(); let tree = f.render();
  assert.equal(f.state.hookActive, true);
  assert.match(plain(tree), /Zones de forte demande/);
  assert.deepEqual(f.map(tree).props.zones.map(item => item.id), ['z1', 'z2']);
  assert.match(plain(tree), /MEILLEURE ZONE 2 commandes en attente/);
  assert.match(plain(tree), /à 7,4 km/); assert.match(plain(tree), /Rapprochez-vous de 2,4 km/);
  assert.doesNotMatch(plain(tree), /à 900 m/, 'only the chosen zone is described');
  assert.match(plain(tree), /Mis à jour à \d{2}:\d{2}\. Vous recevez les commandes à moins de 5 km\..*environ 3 minutes/);
  assert.match(plain(tree), /Aucun passager à moins de 5 km pour le moment/);
  f.button(tree, /^Zone 2/).props.onPress(); tree = f.render();
  assert.equal(f.map(tree).props.focusedZoneId, 'z2');
  assert.match(plain(tree), /Demande faible · à 900 m/); assert.match(plain(tree), /Vous recevez ses commandes/);
  assert.doesNotMatch(plain(tree), /MEILLEURE/);
  f.hooks.unmount();
});

test('« Y aller » draws the way on the in-app map, with its distance and duration, and it can be stopped', () => {
  const f = fixture(); let tree = f.render();
  f.button(tree, /^Voir sur la carte/).props.onPress(); tree = f.render();
  assert.equal(f.map(tree).props.focusedZoneId, 'z1');
  assert.equal(f.map(tree).props.route, null);
  f.button(tree, /^Y aller/).props.onPress();
  assert.deepEqual(f.calls.at(-1), ['route', 'z1']);
  f.state.journey.loadingZoneId = 'z1'; tree = f.render();
  assert.equal(f.button(tree, /^Y aller/).props.disabled, true);
  Object.assign(f.state.journey, { loadingZoneId: null, route: { zoneId: 'z1', coordinates: [], distanceMeters: 9800, durationSeconds: 1440 } });
  tree = f.render();
  assert.match(plain(tree), /Itinéraire · 9,8 km · environ 24 min/);
  assert.equal(f.map(tree).props.route, f.state.journey.route);
  f.button(tree, 'Arrêter l’itinéraire').props.onPress();
  assert.equal(f.calls.at(-1), 'clear-route');
  Object.assign(f.state.journey, { route: null, error: 'Itinéraire indisponible pour le moment. Réessayez.' });
  assert.match(plain(f.render()), /Itinéraire indisponible/);
  f.map(f.render()).props.onSelectZone(f.map(f.render()).props.zones[1]);
  assert.equal(f.map(f.render()).props.focusedZoneId, 'z2');
  f.hooks.unmount();
});

test('the route is a real road route from the current position, and a failure never draws a straight line', async () => {
  const hooks = hookHarness(), requests = [];
  let fix = { coords: { latitude: -4.31, longitude: 15.31 } }, answer = { coordinates: [{ latitude: 1, longitude: 1 }, { latitude: 2, longitude: 2 }], distance: 9800, duration: 1440 };
  const { useDemandRoute } = loader({ react: hooks.react,
    '@/services/currentLocationRequest': { requestCurrentLocation: async () => fix },
    '@/services/nearbyDriverLocationPolicy': { isUsableNearbyDriverPosition: () => true },
    '@/utils/routeApi': { getRouteInfo: async (origin, destination, options) => { requests.push([origin, destination, options]); return answer; } },
  })('hooks/demand-zones/useDemandRoute.ts');
  let position = { latitude: -4.4, longitude: 15.25 }, active = true;
  const render = () => hooks.render(() => useDemandRoute(active, position));
  await render().start(zone());
  let model = render();
  assert.deepEqual(requests[0], [{ latitude: -4.31, longitude: 15.31 }, { latitude: -4.325, longitude: 15.315 }, { requireDetailedRoute: true }]);
  assert.deepEqual([model.route.zoneId, model.route.distanceMeters, model.route.durationSeconds, model.loadingZoneId], ['z1', 9800, 1440, null]);

  fix = null; answer = { coordinates: [], distance: 0, duration: 0 };
  await model.start(zone()); model = render();
  assert.deepEqual(requests[1][0], position, 'the known position is used when no fresh fix is available');
  assert.equal(model.route, null); assert.match(model.error, /Itinéraire indisponible/);

  position = null; model = render(); await model.start(zone()); model = render();
  assert.match(model.error, /Position introuvable/); assert.equal(requests.length, 2);
  model.clear(); assert.equal(render().error, null);
  active = false; model = render(); await model.start(zone()); assert.equal(requests.length, 2, 'nothing is computed while hidden');
  hooks.unmount();
});

test('a passenger touched on the map opens the order, which can be answered, refused or simply closed', () => {
  const f = fixture(); f.state.nearby.passengers = [passenger()];
  let tree = f.render();
  assert.match(plain(tree), /1 passager près de vous · touchez pour répondre/);
  assert.deepEqual(f.map(tree).props.passengers.map(item => item.request.id), ['r1']);
  f.map(tree).props.onSelectPassenger('r1'); tree = f.render();
  assert.equal(f.map(tree).props.selectedPassengerId, 'r1');
  for (const expected of [/Sarah/, /FC|CDF/, /à 1,2 km/, /Rond-point Ngaba/, /Gare centrale/]) assert.match(plain(tree), expected);
  assert.equal(f.button(tree, /^Y aller/), undefined, 'the order replaces the zone, so nothing has to be scrolled');
  f.button(tree, 'Voir et répondre').props.onPress();
  assert.deepEqual(f.calls.at(-1), ['push', '/request/r1']);
  f.button(tree, 'Refuser').props.onPress();
  assert.deepEqual(f.calls.at(-1), ['refuse', 'r1']);
  f.state.nearby.refusalError = 'Refus non enregistré.';
  assert.match(plain(f.render()), /Refus non enregistré\./);

  f.button(f.render(), 'Fermer sans répondre').props.onPress(); tree = f.render();
  assert.equal(f.map(tree).props.selectedPassengerId, null);
  assert.equal(f.calls.filter(call => call[0] === 'refuse').length, 1, 'closing is not a refusal');

  f.button(tree, /passager près de vous/).props.onPress(); tree = f.render();
  f.state.nearby.passengers = []; tree = f.render();
  assert.equal(f.button(tree, 'Voir et répondre'), undefined, 'an order that left the list closes its card');

  f.state.nearby.passengers = [passenger({ offers: [{ driverId: 'driver', status: 'pending' }] })];
  f.map(f.render()).props.onSelectPassenger('r1'); tree = f.render();
  assert.ok(f.button(tree, 'Voir ma proposition'));
  assert.equal(f.button(tree, 'Refuser'), undefined, 'a sent proposal is withdrawn from the order screen only');
  f.hooks.unmount();
});

test('a driver who is not receiving orders is invited to go online, and manual refresh reads zones and orders', () => {
  const f = fixture(); f.state.model.data = zones({ receivingOrders: false });
  const tree = f.render();
  assert.match(plain(tree), /Vous ne recevez pas les commandes pour le moment/);
  assert.doesNotMatch(plain(tree), /Vous recevez ses commandes/);
  f.button(tree, 'Me mettre en ligne').props.onPress();
  assert.deepEqual(f.calls.at(-1), ['push', '/driver-availability']);
  f.button(tree, 'Actualiser les zones').props.onPress();
  assert.deepEqual(f.calls.slice(-2), ['refresh', 'refresh-orders']);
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
  f.button(tree, 'Réessayer').props.onPress(); assert.equal(f.calls.at(-2), 'refresh');

  Object.assign(f.state.model, { data: zones(), failed: true });
  f.state.nearby.failed = true;
  tree = f.render();
  assert.match(plain(tree), /Actualisation impossible\. Les dernières zones chargées restent affichées\./);
  assert.match(plain(tree), /Commandes proches indisponibles/);
  assert.ok(f.button(tree, /^Y aller/));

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
  f.button(tree, 'Actualiser').props.onPress(); assert.equal(f.calls.at(-2), 'refresh');

  f.state.model.delivery = 'gps';
  tree = f.render();
  assert.match(plain(tree), /Vérifiez que le GPS est activé/);
  assert.equal(f.button(tree, 'Localisation et alertes'), undefined);
  f.hooks.unmount();
});

test('only orders that can still be answered reach the map, nearest first', () => {
  const { demandPassengers } = loader()('features/demand-zones/demandPassengers.ts');
  const soon = new Date(Date.now() + 3_600_000).toISOString();
  const base = patch => order({ status: 'pending', departureDateMax: soon, passengerId: 'p', ...patch });
  const list = demandPassengers([
    base({ id: 'far', departure: { lat: -4.36, lng: 15.31 } }), base({ id: 'near', departure: { lat: -4.399, lng: 15.31 } }),
    base({ id: 'mine', passengerId: 'driver' }), base({ id: 'taken', selectedDriverId: 'other' }),
    base({ id: 'old', departureDateMin: '2020-01-01T00:00:00.000Z', departureDateMax: '2020-01-01T01:00:00.000Z' }),
    base({ id: 'nowhere', departure: { name: 'x', hasCoordinates: false } }),
  ], 'driver', { latitude: -4.4, longitude: 15.31 });
  assert.deepEqual(list.map(item => item.request.id), ['near', 'far']);
  assert.ok(list[0].distanceMeters < list[1].distanceMeters);
  assert.equal(demandPassengers([base({})], 'driver', null)[0].distanceMeters, null);
});

test('a refusal is sent once, silences the alert, and stays retryable when it fails', async () => {
  const hooks = hookHarness(), calls = [];
  let fail = true, options;
  const { useNearbyPassengers } = loader({ react: hooks.react,
    '@/features/demand-zones/demandPassengers': { demandPassengers: () => [] },
    '@/hooks/useDisplayReads': { displayReadOptions: (enabled, interval) => ({ skip: !enabled, pollingInterval: interval }) },
    '@/services/nearbyRequestRefusal': { reportNearbyRequestRefusal: async (user, id) => { calls.push(['refuse', user, id]); if (fail) throw new Error('offline'); } },
    '@/services/rideAlertSession': { acknowledgeRideAlerts: () => calls.push('silenced') },
    '@/services/driverNotifications': { dismissDriverDecision: async () => {} },
    '@/store/api/tripRequestApi': { useGetHomeTripRequestsQuery: (_args, value) => { options = value;
      return { currentData: [], isError: false, isUninitialized: false, refetch: () => calls.push('refetch') }; } },
    '@/store/hooks': { useAppSelector: select => select({ zwangaApi: { config: { online: true } }, auth: { user: { id: 'driver' } } }) },
    '@/utils/errorHelpers': { getApiErrorMessage: () => 'Refus non enregistré.' },
  })('hooks/demand-zones/useNearbyPassengers.ts');
  let position = null;
  const render = (active = true) => hooks.render(() => useNearbyPassengers(active, position));
  let model = render();
  assert.equal(options.skip, false); assert.equal(options.pollingInterval, 60_000);
  await Promise.all([model.refuse('r1'), model.refuse('r1')]); model = render();
  assert.deepEqual(calls, [['refuse', 'driver', 'r1']]);
  assert.equal(model.refusalError, 'Refus non enregistré.'); assert.equal(model.refusingId, null);
  fail = false; await model.refuse('r1'); model = render();
  assert.equal(model.refusalError, null); assert.equal(calls.at(-1), 'silenced');
  position = { latitude: -4.4, longitude: 15.3 }; render();
  assert.equal(calls.at(-1), 'refetch', 'a new position reads the nearby orders again');
  render(false); assert.equal(options.skip, true);
  hooks.unmount();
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
    '@/components/home/DriverAvailabilitySwitch': { DriverAvailabilitySwitch: 'DriverSwitch' },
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
  const hooks = hookHarness(), commands = [], selected = [];
  const passengerImages = { '@/features/home/homeMapAssets': { getTripRequestMarkerImage: gender => `passenger-${gender}` } };
  const rankImages = Object.fromEntries([1, 2, 3, 4, 5].map(rank => [`@/assets/images/map-markers/demand-zone-rank-${rank}.png`, 10 + rank]));
  const lifecycle = { shouldRenderMap: true, isMapReady: true, options: null, onMapReady() {}, onMapLayout() {},
    runMapCommand: command => command({ animateToRegion: (region, duration) => commands.push([region, duration]),
      fitToCoordinates: (coordinates, options) => commands.push([coordinates, options]) }) };
  const { DemandZonesMap } = loader({ react: { ...React, ...hooks.react, memo: component => component },
    'react-native': { View: 'View', Text: 'Text', Platform: { OS: 'android' }, StyleSheet: { create: value => value, absoluteFill: {} } },
    'react-native-maps': { __esModule: true, default: 'MapView', Marker: 'Marker', Polyline: 'Polyline', PROVIDER_GOOGLE: 'google' },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/assets/images/map-markers/user-location-marker.png': 1, ...rankImages, ...passengerImages,
    '@/hooks/navigation/useNavigationMapLifecycle': { useNavigationMapLifecycle: options => { lifecycle.options = options; return lifecycle; } },
  })('features/demand-zones/DemandZonesMap.tsx');
  const props = { active: true, zones: zones().zones, position: { latitude: -4.4, longitude: 15.25 }, focusedZoneId: null,
    onSelectZone: zone => selected.push(zone.id), passengers: [], selectedPassengerId: null, onSelectPassenger: id => selected.push(id), route: null };
  const render = () => hooks.render(() => DemandZonesMap(props));
  let tree = render();
  assert.deepEqual([lifecycle.options.screenKey, lifecycle.options.enabled], ['demand-zones', true]);
  const map = all(tree).find(node => node.type === 'MapView');
  assert.equal(map.props.provider, 'google'); assert.equal(map.props.showsUserLocation, false);
  const rings = all(tree).filter(node => node.type === 'Polyline');
  assert.deepEqual(rings.map(ring => ring.props.strokeColor), ['#DC2626', '#2980B9']);
  assert.ok(rings.every(ring => ring.props.coordinates.length === 37 && ring.props.strokeWidth === 5));
  const markers = () => all(tree).filter(node => node.type === 'Marker');
  assert.deepEqual(markers().find(node => node.props.title === 'Votre position').props.coordinate, props.position);
  const numbered = markers().filter(node => node.props.identifier);
  assert.deepEqual(numbered.map(node => [node.props.identifier, node.props.image]), [['z1', 11], ['z2', 12]], 'numbered in list order');
  numbered[1].props.onPress(); assert.deepEqual(selected, ['z2']);
  assert.match(plain(tree), /Demande : Forte Moyenne Faible/);
  assert.deepEqual(commands, [], 'periodic refreshes never move the camera');

  props.focusedZoneId = 'z2'; tree = render();
  assert.deepEqual(commands, [[{ latitude: -4.325, longitude: 15.315, latitudeDelta: 0.03, longitudeDelta: 0.03 }, 300]]);
  assert.deepEqual(all(tree).filter(node => node.type === 'Polyline').map(ring => ring.props.strokeWidth), [5, 8]);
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
  assert.equal(all(render()).find(node => node.type === 'Marker' && node.props.title === 'Votre position'), undefined);
  props.position = { latitude: -4.4, longitude: 15.25 };
  render();
  const before = commands.length;
  props.passengers = [passenger()]; render();
  assert.equal(commands.length, before + 1, 'a passenger who appears is brought into view');
  const icon = all(render()).find(node => node.type === 'Marker' && node.props.identifier === 'passenger:r1');
  assert.equal(icon.props.image, 'passenger-female');
  icon.props.onPress(); assert.equal(selected.at(-1), 'r1');
  props.selectedPassengerId = 'r1'; render();
  assert.deepEqual(commands.at(-1)[0], { latitude: -4.39, longitude: 15.31, latitudeDelta: 0.03, longitudeDelta: 0.03 });
  props.passengers = []; props.selectedPassengerId = null; props.position = null;

  props.route = { zoneId: 'z1', coordinates: [{ latitude: -4.4, longitude: 15.25 }, { latitude: -4.325, longitude: 15.315 }] };
  props.position = { latitude: -4.4, longitude: 15.25 };
  tree = render(); tree = render();
  assert.deepEqual(commands.at(-1)[0], props.route.coordinates, 'the whole route is framed');
  assert.equal(all(tree).filter(node => node.type === 'Polyline' && node.props.coordinates === props.route.coordinates).length, 2);
  assert.equal(all(tree).find(node => node.type === 'MapView').props.showsUserLocation, true);
  assert.equal(all(tree).find(node => node.type === 'Marker' && node.props.title === 'Votre position'), undefined);
  props.route = null; props.position = null;

  lifecycle.shouldRenderMap = false;
  tree = render();
  assert.equal(all(tree).find(node => node.type === 'MapView'), undefined, 'the native map is not mounted while the lifecycle forbids it');
  assert.match(plain(tree), /Ouverture de la carte/);
  hooks.unmount();

  const empty = hookHarness();
  const Empty = loader({ react: { ...React, ...empty.react, memo: component => component },
    'react-native': { View: 'View', Text: 'Text', Platform: { OS: 'ios' }, StyleSheet: { create: value => value, absoluteFill: {} } },
    'react-native-maps': { __esModule: true, default: 'MapView', Marker: 'Marker', Polyline: 'Polyline', PROVIDER_GOOGLE: 'google' },
    '@expo/vector-icons': { Ionicons: 'Icon' }, '@/assets/images/map-markers/user-location-marker.png': 1, ...rankImages, ...passengerImages,
    '@/hooks/navigation/useNavigationMapLifecycle': { useNavigationMapLifecycle: options => ({ ...lifecycle, shouldRenderMap: options.enabled }) },
  })('features/demand-zones/DemandZonesMap.tsx').DemandZonesMap;
  tree = empty.render(() => Empty({ active: true, zones: [], position: null, focusedZoneId: null, passengers: [], selectedPassengerId: null, route: null }));
  assert.equal(all(tree).find(node => node.type === 'MapView'), undefined);
  assert.match(plain(tree), /La carte s’affiche dès qu’une zone est signalée\./);
  empty.unmount();
});
