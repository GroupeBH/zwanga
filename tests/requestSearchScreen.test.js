const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const elements = tree => Array.isArray(tree) ? tree.flatMap(elements) : React.isValidElement(tree)
  ? [tree, ...elements(tree.props.children)] : [];
const words = tree => typeof tree === 'string' || typeof tree === 'number' ? String(tree) : Array.isArray(tree)
  ? tree.map(words).join(' ') : words(tree?.props?.children ?? '');
const native = { View: 'View', Text: 'Text', Pressable: 'Pressable', ScrollView: 'ScrollView', StyleSheet: { create: x => x } };

function screenFixture() {
  const hooks = hookHarness(), reads = [], gps = [], routes = [];
  const now = Date.now();
  const model = { userId: 'owner', isScreenActive: true, tripRequest: { id: 'request', passengerId: 'owner', status: 'pending',
    vehicleType: 'car', numberOfSeats: 1, maxPricePerSeat: 2500, departureDateMin: new Date(now + 600000).toISOString(),
    departureDateMax: new Date(now + 1200000).toISOString() } };
  const state = { online: true, error: false, data: { requestId: 'request', searching: true, generatedAt: new Date(now).toISOString(),
    total: 3, vehicles: Array.from({ length: 3 }, (_, i) => ({ id: `vehicle-${i}`, latitude: -4.3, longitude: 15.3 + i / 10000,
      vehicleType: 'car', positionUpdatedAt: new Date(now).toISOString() })) } };
  const Screen = loader({ react: { ...React, ...hooks.react }, 'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' },
    'expo-router': { useRouter: () => ({ push: route => routes.push(route) }) },
    'react-native-safe-area-context': { SafeAreaView: 'SafeArea' },
    '@/store/hooks': { useAppSelector: fn => fn({ zwangaApi: { config: { online: state.online } } }) },
    '@/hooks/request-detail/useLiveRequestMap': { useLiveRequestMap: (id, enabled) =>
      enabled && state.frame?.snapshot.requestId === id ? state.frame : null },
    '@/hooks/useUserLocation': { useUserLocation: options => { gps.push(options); return { lastKnownLocation: null }; } },
    '@/store/api/requestSearchApi': { useGetRequestSearchMapQuery: (id, options) => { reads.push({ id, options });
      return { currentData: options.skip ? undefined : state.data, fulfilledTimeStamp: now, isError: state.error, refetch: async () => ({ data: state.data }) }; } },
    '@/hooks/useRouteLocationLabels': { useRouteLocationLabels: () => ({ departure: { title: 'Départ de test' }, arrival: { title: 'Arrivée de test' } }) },
    './RequestSearchMap': { RequestSearchMap: 'Map' }, './RequestOwnerModals': { RequestOwnerModals: 'Editor' },
    './PassengerPriceOffers': { PassengerPriceOffers: 'PriceOffers' },
    './RequestTargetDriver': { RequestTargetDriver: 'Target' }, './SharedTripPanel': { SharedTripPanel: 'Sharing' },
    './RequestPassengerTicket': { RequestPassengerActions: 'Actions', formatRequestDay: () => 'Aujourd’hui', formatRequestTime: () => '12:00' },
    '@/hooks/request-detail/useRequestResponseWindow': { useRequestResponseWindow: () => ({}) },
  })('features/request-detail/RequestSearchScreen.tsx').RequestSearchScreen;
  return { state, model, reads, gps, hooks, routes, render: () => hooks.render(() => Screen({ model, presentation: {
    requestRouteMapData: { departureCoordinate: { latitude: -4.3, longitude: 15.3 } } }, onLayout() {} })) };
}

test('search screen exposes real drivers, route, price and existing actions outside the scrolling panel', t => {
  const app = screenFixture(); t.after(() => app.hooks.unmount());
  const tree = app.render();
  assert.match(words(tree), /3 véhicules en ligne · 5 km/);
  assert.match(words(tree), /2 500 FC pour le trajet/);
  assert.doesNotMatch(words(tree), /Touchez une voiture/);
  assert.equal(elements(tree).find(node => node.type === 'Map').props.vehicles.length, 3);
  assert.equal(elements(tree).find(node => node.type === 'Map').props.searching, true);
  const scroll = elements(tree).find(node => node.type === 'ScrollView');
  assert.ok(elements(scroll).some(node => node.type === 'Sharing'), 'shared ride consent is still accessible');
  assert.equal(elements(scroll).some(node => node.type === 'Actions'), false);
  assert.ok(elements(tree).some(node => node.type === 'Actions'));
  assert.equal(app.reads.at(-1).options.pollingInterval, 30000);
});

test('live snapshots stop HTTP polling and an old HTTP cache cannot undo an opt-out', t => {
  const app = screenFixture(); t.after(() => app.hooks.unmount());
  const count = () => elements(app.render()).find(node => node.type === 'Map').props.vehicles.length;
  assert.equal(count(), 3);
  app.state.frame = { receivedAt: Date.now(), snapshot: { ...app.state.data,
    generatedAt: new Date(Date.now() + 1000).toISOString(), vehicles: [] } };
  assert.equal(count(), 0);
  assert.equal(app.reads.at(-1).options.pollingInterval, 0);
  app.state.frame = null;
  assert.equal(count(), 0);
  assert.equal(app.reads.at(-1).options.pollingInterval, 30000);
  app.state.data.generatedAt = new Date(Date.now() + 2000).toISOString();
  assert.equal(count(), 3);
});

test('offer and targeting siblings have distinct stable keys, reset only for a different request', t => {
  const app = screenFixture(); t.after(() => app.hooks.unmount());
  const keys = () => {
    const scroll = elements(app.render()).find(node => node.type === 'ScrollView');
    const children = scroll.props.children.filter(React.isValidElement);
    const keyed = children.filter(node => node.key !== null);
    assert.equal(new Set(keyed.map(node => node.key)).size, keyed.length, 'all sibling keys must be unique');
    return ['PriceOffers', 'Target'].map(type => children.find(node => node.type === type).key);
  };
  const initial = keys();
  assert.ok(initial.every(key => typeof key === 'string' && key.length > 0));
  app.model.tripRequest = { ...app.model.tripRequest, status: 'offers_received', offers: [{ id: 'new-offer', status: 'pending' }] };
  assert.deepEqual(keys(), initial, 'polling or an offer must not remount in-flight controls');
  app.model.tripRequest = { ...app.model.tripRequest, id: 'next-request' };
  const next = keys();
  assert.ok(next.every((key, index) => key !== initial[index]), 'switching request must reset both controls');
});

test('a guest label keeps price decisions first and hides the organizer position on the pickup map', t => {
  const app = screenFixture(); t.after(() => app.hooks.unmount());
  Object.assign(app.model.tripRequest, { isGuestRide: true, guestPassenger: { name: 'Invité Test', phone: '+243810000000' } });
  const tree = app.render(), list = elements(tree);
  assert.equal(list.find(node => node.type === 'ScrollView').props.children[0].type, 'PriceOffers');
  assert.equal(list.find(node => 'vehicles' in node.props && 'position' in node.props).props.position, null);
  assert.equal(app.gps.at(-1).autoRequest, false);
  app.model.tripRequest.isGuestRide = false;
  app.render();
  assert.equal(app.gps.at(-1).autoRequest, true);
  assert.match(words(tree), /Invité Test/);
});

test('a new price restores the top of the panel and exposes the decision instead of hiding below the map', t => {
  const app = screenFixture(); t.after(() => app.hooks.unmount());
  const scrolls = [];
  const initialScroll = elements(app.render()).find(node => node.type === 'ScrollView');
  initialScroll.props.ref.current = { scrollTo: value => scrolls.push(value) };
  app.model.tripRequest.status = 'offers_received';
  app.model.tripRequest.offers = [{ id: 'offer-1', status: 'pending' }];
  const tree = app.render();
  assert.match(words(tree), /Nouveau prix/);
  assert.match(words(tree), /Choisissez le prix qui vous convient/);
  const panel = elements(tree).find(node => node.props.testID === 'request-search-panel');
  assert.equal(panel.props.style[1].maxHeight, '48%');
  const scroll = elements(tree).find(node => node.type === 'ScrollView');
  assert.equal(scroll.key, initialScroll.key, 'do not remount decision controls or lose an in-flight mutation');
  assert.deepEqual(scrolls, [{ y: 0, animated: true }]);
  assert.equal(scroll.props.children[0].type, 'PriceOffers');
  const offer = app.model.tripRequest.offers[0];
  offer.negotiationStage = 'passenger_counter';
  assert.match(words(app.render()), /Prix envoyé/);
  app.model.tripRequest.offers.push({ id: 'offer-2', status: 'pending', negotiationStage: 'driver_initial' });
  assert.match(words(app.render()), /Nouveau prix/);
  const { pendingPriceOffers } = loader()('features/request-detail/counterOfferPolicy.ts');
  assert.equal(pendingPriceOffers(app.model.tripRequest)[0].id, 'offer-2');
  assert.equal(app.model.tripRequest.offers[0].id, 'offer-1');
  offer.negotiationStage = 'driver_final';
  const beforeFinal = scrolls.length;
  app.render();
  assert.equal(scrolls.length, beforeFinal + 1, 'new price on the same offer is visible');
  app.render(); assert.equal(scrolls.length, beforeFinal + 1, 'normal polling must not reset scrolling');
});

test('a map tap opens the scoped profile, while offline or priority searches cannot target another driver', t => {
  const app = screenFixture(); t.after(() => app.hooks.unmount());
  let tree = app.render();
  elements(tree).find(node => node.type === 'Map').props.onSelectVehicle('vehicle-1');
  assert.deepEqual(app.routes, [{ pathname: '/driver/[id]', params: { id: 'vehicle-1', requestId: 'request' } }]);
  app.model.tripRequest.targetDriverPriorityUntil = new Date(Date.now() + 180000).toISOString();
  tree = app.render(); elements(tree).find(node => node.type === 'Map').props.onSelectVehicle('vehicle-2');
  assert.equal(app.routes.length, 1);
  delete app.model.tripRequest.targetDriverPriorityUntil; app.state.online = false;
  tree = app.render(); elements(tree).find(node => node.type === 'Map').props.onSelectVehicle('vehicle-2');
  assert.equal(app.routes.length, 1);
});

test('older positions disappear while rendering limits remain explained', t => {
  const app = screenFixture(); t.after(() => app.hooks.unmount());
  app.state.data.vehicles[0].positionUpdatedAt = new Date(Date.now() - 3600000).toISOString();
  app.state.data.truncated = true;
  elements(app.render()).find(node => node.props.accessibilityLabel === 'Voir les détails de la recherche').props.onPress();
  const tree = app.render();
  assert.match(words(tree), /les plus proches/);
  assert.equal(elements(tree).find(node => node.type === 'Map').props.vehicles.length, 2);
});

test('old backend grid-only responses never fabricate individual vehicle positions', t => {
  const app = screenFixture(); t.after(() => app.hooks.unmount());
  app.state.data.vehicles = undefined;
  app.state.data.groups = [{ id: 'cell', latitude: -4.3, longitude: 15.3, count: 3 }];
  const tree = app.render();
  assert.match(words(tree), /Positions indisponibles/);
  assert.deepEqual(elements(tree).find(node => node.type === 'Map').props.vehicles, []);
  assert.ok(elements(tree).some(node => node.type === 'Actions'));
});

test('an overdue request guides editing instead of promising more driver invitations', t => {
  const app = screenFixture(); t.after(() => app.hooks.unmount());
  app.model.tripRequest.departureDateMax = new Date(Date.now() - 60000).toISOString();
  const tree = app.render();
  assert.match(words(tree), /L’heure de départ est dépassée/);
  assert.match(words(tree), /Modifiez l’heure de départ/);
  assert.doesNotMatch(words(tree), /Recherche en cours|Vous serez prévenu dès/);
  assert.deepEqual(elements(tree).find(node => node.type === 'Map').props.vehicles, []);
  assert.ok(elements(tree).some(node => node.type === 'Actions'));
  app.model.tripRequest.departureDateMax = new Date(Date.now() + 600000).toISOString();
  assert.equal(elements(tree).find(node => node.type === 'Map').props.searching, false);
  assert.match(words(app.render()), /Recherche en cours/);
});

test('a server-stopped search does not claim that drivers are being contacted', t => {
  const app = screenFixture(); t.after(() => app.hooks.unmount()); app.state.data.searching = false;
  assert.match(words(app.render()), /Votre commande a changé/);
  assert.doesNotMatch(words(app.render()), /Recherche en cours|Vous serez prévenu dès/);
  assert.equal(elements(app.render()).find(node => node.type === 'Map').props.searching, false);
});

test('search reads stop offline; GPS and native map stop when hidden or editing, without inventing drivers', t => {
  const app = screenFixture(); t.after(() => app.hooks.unmount()); app.render();
  app.state.data = undefined; app.state.error = true;
  assert.match(words(app.render()), /commande conservée/);
  app.state.online = false; app.render();
  assert.equal(app.reads.at(-1).options.skip, true);
  app.state.online = true; app.model.isScreenActive = false;
  let tree = app.render();
  assert.equal(app.reads.at(-1).options.pollingInterval, 0);
  assert.equal(app.gps.at(-1).autoRequest, false);
  assert.equal(elements(tree).find(node => node.type === 'Map').props.active, false);
  app.model.isScreenActive = true; app.model.showEditForm = true; tree = app.render();
  assert.equal(app.reads.at(-1).options.skip, true);
  assert.equal(elements(tree).find(node => node.type === 'Map').props.active, false);
});

test('compact search keeps essential facts and offers visible, with optional details and full addresses', t => {
  const app = screenFixture(); t.after(() => app.hooks.unmount());
  let tree = app.render();
  const panel = () => elements(tree).find(node => node.props.testID === 'request-search-panel');
  const style = () => Object.assign({}, ...panel().props.style.filter(Boolean));
  assert.equal(style().maxHeight, '34%');
  assert.match(words(tree), /Départ de test/); assert.match(words(tree), /Arrivée de test/);
  assert.match(words(tree), /Aujourd’hui/); assert.match(words(tree), /1\s+place/);
  assert.ok(elements(tree).some(node => node.type === 'Sharing'));
  const expand = elements(tree).find(node => node.props.accessibilityLabel === 'Voir les détails de la recherche');
  assert.equal(expand.props.accessibilityState.expanded, false);
  assert.ok(expand.props.style.minHeight >= 44);
  expand.props.onPress(); tree = app.render();
  assert.equal(style().maxHeight, '48%'); assert.match(words(tree), /Conducteurs en ligne/);
  assert.equal(elements(tree).find(node => node.props.accessibilityLabel === 'Départ : Départ de test').props.numberOfLines, undefined);
  elements(tree).find(node => node.props.accessibilityLabel === 'Réduire les détails de la recherche').props.onPress();
  tree = app.render(); assert.equal(style().maxHeight, '34%');
  assert.equal(elements(tree).find(node => node.props.accessibilityLabel === 'Départ : Départ de test').props.numberOfLines, 1);
  expand.props.onPress(); app.model.tripRequest.id = 'another-request'; tree = app.render();
  assert.equal(style().maxHeight, '34%', 'a different request starts compact');
});

test('no known positions produces one short status, never invented vehicles or a large empty-state paragraph', t => {
  const app = screenFixture(); t.after(() => app.hooks.unmount());
  app.state.data.vehicles = []; app.state.data.total = 0;
  const tree = app.render();
  assert.match(words(tree), /En attente d’un conducteur/);
  assert.doesNotMatch(words(tree), /Aucune position|Touchez un|5 km/);
  assert.deepEqual(elements(tree).find(node => node.type === 'Map').props.vehicles, []);
  assert.ok(elements(tree).some(node => node.type === 'Actions'));
});
