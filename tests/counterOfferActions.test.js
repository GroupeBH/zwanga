const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const flush = () => new Promise(resolve => setImmediate(resolve));
const nodes = tree => Array.isArray(tree) ? tree.flatMap(nodes) : React.isValidElement(tree)
  ? [tree, ...nodes(tree.props.children)] : [];
const words = tree => typeof tree === 'string' || typeof tree === 'number' ? String(tree) : Array.isArray(tree)
  ? tree.map(words).join(' ') : words(tree?.props?.children ?? '');
const press = (tree, label) => nodes(tree).find(node => node.type === 'Pressable' && words(node) === label);
const request = { id: 'request', passengerId: 'owner', status: 'offers_received', numberOfSeats: 2, maxPricePerSeat: 1000,
  offers: [{ id: 'offer', driverId: 'driver', driverName: 'Conducteur de test', status: 'pending', pricePerSeat: 1500 }] };
function fixture(t, identity = { checkIdentity: () => true }) {
  const hooks = hookHarness(), calls = [], acknowledged = [], routes = [];
  let resolve, reject, version = 0, refreshes = 0;
  const mutation = kind => args => { calls.push({ kind, args }); return { unwrap: () => new Promise((yes, no) => { resolve = yes; reject = no; }) }; };
  const load = loader({ react: { ...React, ...hooks.react },
    'react-native': { View: 'View', Text: 'Text', TextInput: 'TextInput', ScrollView: 'ScrollView', KeyboardAvoidingView: 'Keyboard',
      Pressable: 'Pressable', ActivityIndicator: 'Spinner', Platform: { OS: 'ios' }, StyleSheet: { create: s => s } },
    'expo-router': { useRouter: () => ({ push: route => routes.push(route) }) },
    '@/features/navigation/RideModal': { RideModal: 'Modal' },
    '@/hooks/useIdentityCheck': { useIdentityCheck: () => identity },
    '@/store/api/counterOfferApi': { useProposeCounterOfferMutation: () => [mutation('propose'), {}], useDeclineCounterOfferMutation: () => [mutation('decline'), {}] },
    '@/store/api/tripRequestApi': { useAcceptDriverOfferMutation: () => [mutation('accept'), {}] },
    '@/store/api/priceNegotiationApi': { useGetPriceAlternativesQuery: () => ({}), useNegotiateRequestPriceMutation: () => [mutation('negotiate'), {}], useAcceptPassengerPriceMutation: () => [mutation('accept-passenger'), {}] },
    '@/services/tokenSession': { getTokenSessionVersion: () => version },
    '@/services/rideAlertSession': { acknowledgeRideAlerts: filter => acknowledged.push(filter), dismissRideResponseNotice() {}, pendingRideResponseNotices: () => [] },
    '@/utils/errorHelpers': { getApiErrorMessage: (_cause, fallback) => fallback,
      isPassengerKycRequiredError: error => error?.data?.code === 'PASSENGER_KYC_REQUIRED' },
    './requestDetailModel': { formatCdfPrice: price => `${price} FC` },
  });
  t.after(() => hooks.unmount());
  return { hooks, load, calls, acknowledged, routes, resolve: value => resolve(value), reject: () => reject(Error('offline')),
    changeSession: () => { version++; }, refresh: () => { refreshes++; }, refreshes: () => refreshes };
}

test('driver sends the selected vehicle and price once; server success stops only its own request ring', async t => {
  const f = fixture(t), { RequestCounterOffer } = f.load('features/request-detail/RequestCounterOffer.tsx');
  const model = { tripRequest: request, userId: 'driver', isScreenActive: true, isIdentityVerified: true,
    canAcceptDirectly: true, directAcceptVehicle: { id: 'vehicle' }, refetch: f.refresh };
  const render = () => f.hooks.render(() => RequestCounterOffer({ model, disabled: false }));
  press(render(), 'Négocier le prix').props.onPress();
  nodes(render()).find(node => node.type === 'TextInput').props.onChangeText('3000');
  const tree = render(); assert.match(words(tree).replace(/\s+/g, ' '), /Total du trajet : 3000 FC pour 2 passager\(s\)/);
  const send = press(tree, 'Envoyer mon prix au passager'); send.props.onPress(); send.props.onPress();
  assert.deepEqual(f.calls, [{ kind: 'propose', args: { requestId: 'request', vehicleId: 'vehicle', pricePerSeat: 1500 } }]);
  f.resolve({ id: 'offer' }); await flush();
  assert.equal(f.acknowledged.length, 1); assert.equal(f.refreshes(), 1);
  assert.equal(nodes(render()).find(node => node.type === 'Modal').props.visible, false);
  const match = f.acknowledged[0]; assert.equal(match({ recipientId: 'driver', kind: 'nearby', id: 'request' }), true);
  assert.equal(match({ recipientId: 'other-driver', kind: 'nearby', id: 'request' }), false);
});

function passengerPanel(f, Component, tripRequest = request) {
  const child = nodes(Component({ request: tripRequest, enabled: true, refresh: f.refresh })).find(node => typeof node.type === 'function');
  return f.hooks.render(() => child.type(child.props));
}

test('KYC condition blocks acceptance while unverified, permits refusal, and resumes after approval', async t => {
  let verified = false; const checks = [];
  const f = fixture(t, { checkIdentity: action => { checks.push(action); return verified; } });
  const { PassengerPriceOffers } = f.load('features/request-detail/PassengerPriceOffers.tsx');
  const conditional = { ...request, offers: [{ ...request.offers[0], requiresPassengerKyc: true }] };
  const render = () => passengerPanel(f, PassengerPriceOffers, conditional);
  press(render(), 'Accepter ce prix').props.onPress(); await flush();
  assert.deepEqual(checks, ['driver_requirement']); assert.deepEqual(f.calls, []);
  press(render(), 'Chercher un autre conducteur').props.onPress();
  press(render(), 'Refuser et chercher un autre').props.onPress();
  assert.equal(f.calls[0].kind, 'decline'); f.reject(); await flush();
  verified = true;
  press(render(), 'Accepter ce prix').props.onPress();
  assert.equal(f.calls[1].kind, 'accept'); f.resolve(conditional); await flush();
});

test('negotiating a price never silently removes the driver KYC requirement', async t => {
  const f = fixture(t), { RequestCounterOffer } = f.load('features/request-detail/RequestCounterOffer.tsx');
  const model = { tripRequest: request, userId: 'driver', isScreenActive: true, isIdentityVerified: true,
    canAcceptDirectly: true, directAcceptRequiresPassengerKyc: true, directAcceptVehicle: { id: 'vehicle' }, refetch: f.refresh };
  const render = () => f.hooks.render(() => RequestCounterOffer({ model, disabled: false }));
  press(render(), 'Négocier le prix').props.onPress();
  nodes(render()).find(node => node.type === 'TextInput').props.onChangeText('6000');
  press(render(), 'Envoyer mon prix au passager').props.onPress();
  assert.equal(f.calls[0].args.requiresPassengerKyc, true);
  f.resolve({ id: 'offer' }); await flush();
});
for (const accept of [true, false]) test(`passenger ${accept ? 'acceptance' : 'refusal'} is explicit and serializes double taps`, async t => {
  const f = fixture(t), { PassengerPriceOffers } = f.load('features/request-detail/PassengerPriceOffers.tsx');
  let tree = passengerPanel(f, PassengerPriceOffers);
  assert.match(words(tree).replace(/\s+/g, ' '), /Conducteur de test propose un prix.*3 000 FC pour le trajet.*Pour 2 passager\(s\)/);
  if (!accept) { press(tree, 'Chercher un autre conducteur').props.onPress(); tree = passengerPanel(f, PassengerPriceOffers); assert.match(words(tree), /Disponibilité des autres conducteurs inconnue/); }
  const action = press(tree, accept ? 'Accepter ce prix' : 'Refuser et chercher un autre'); action.props.onPress(); action.props.onPress();
  assert.equal(f.calls.length, 1); assert.equal(f.calls[0].kind, accept ? 'accept' : 'decline');
  f.resolve(request); await flush();
  assert.equal(f.refreshes(), 1); assert.equal(f.acknowledged.length, 1);
  press(tree, 'Voir le conducteur').props.onPress();
  assert.equal(f.routes[0].params.viewOnly, 'true', 'consultation must not start a duplicate request');
});

test('the global price card accepts the verified offer directly and blocks late and duplicate taps', async t => {
  const f = fixture(t, { checkIdentity: assert.fail });
  const { PassengerPriceOffer } = f.load('features/request-detail/PassengerPriceOffers.tsx');
  let current = true, silenced = 0;
  const panel = { canRespond: () => current, silence: () => { silenced++; }, open: assert.fail };
  const render = () => f.hooks.render(() => PassengerPriceOffer({
    request, offer: request.offers[0], panel, enabled: true, refresh: f.refresh,
  }));
  const action = press(render(), 'Accepter ce prix');
  current = false; action.props.onPress(); assert.equal(f.calls.length, 0);
  current = true; action.props.onPress(); action.props.onPress();
  assert.equal(silenced, 1);
  assert.deepEqual(f.calls, [{ kind: 'accept', args: { tripRequestId: 'request', payload: { offerId: 'offer' } } }]);
  f.resolve(request); await flush();
  assert.equal(f.refreshes(), 1);
  assert.deepEqual(f.routes, []);
});

test('editing a home counteroffer silences the ring and hides competing actions without accepting', t => {
  const f = fixture(t);
  const { PassengerPriceOffer } = f.load('features/request-detail/PassengerPriceOffers.tsx');
  let silenced = 0;
  const panel = { canRespond: () => true, silence: () => { silenced++; }, open: assert.fail };
  const render = () => f.hooks.render(() => PassengerPriceOffer({
    request, panel, offer: { ...request.offers[0], negotiationStage: 'driver_initial' }, enabled: true, refresh: f.refresh,
  }));
  const input = nodes(render()).find(node => node.props.onEditingChange);
  input.props.onEditingChange(true);
  assert.equal(silenced, 1);
  assert.equal(press(render(), 'Accepter ce prix'), undefined);
  assert.equal(press(render(), 'Chercher un autre conducteur'), undefined);
  input.props.onEditingChange(false);
  assert.ok(press(render(), 'Accepter ce prix'));
  assert.deepEqual(f.calls, []);
});

test('network failure retains a readable error and a new session cannot acknowledge an old price decision', async t => {
  const f = fixture(t), { PassengerPriceOffers } = f.load('features/request-detail/PassengerPriceOffers.tsx');
  const render = () => passengerPanel(f, PassengerPriceOffers);
  press(render(), 'Accepter ce prix').props.onPress(); f.reject(); await flush();
  assert.match(words(render()), /Réponse non confirmée/); assert.equal(f.acknowledged.length, 0);
  press(render(), 'Accepter ce prix').props.onPress(); f.changeSession(); f.resolve(request); await flush();
  assert.equal(f.acknowledged.length, 0); assert.equal(f.refreshes(), 1);
});

test('driver total input keeps the server integer-unit constraint without rounding up', t => {
  const f = fixture(t), { RequestCounterOffer } = f.load('features/request-detail/RequestCounterOffer.tsx');
  const model = { tripRequest: { ...request, numberOfSeats: 3 }, userId: 'driver', isScreenActive: true,
    isIdentityVerified: true, canAcceptDirectly: true, directAcceptVehicle: { id: 'vehicle' }, refetch: f.refresh };
  const render = () => f.hooks.render(() => RequestCounterOffer({ model, disabled: false }));
  press(render(), 'Négocier le prix').props.onPress();
  assert.equal(nodes(render()).find(node => node.type === 'TextInput').props.value, '3000');
  nodes(render()).find(node => node.type === 'TextInput').props.onChangeText('5000');
  const button = press(render(), 'Envoyer mon prix au passager');
  assert.equal(button.props.disabled, true); button.props.onPress();
  assert.deepEqual(f.calls, []);
  assert.match(words(render()).replace(/[\u202f\u00a0]/g, ' '), /4 998 FC ou 5 001 FC/);
  nodes(render()).find(node => node.type === 'TextInput').props.onChangeText('5001');
  press(render(), 'Envoyer mon prix au passager').props.onPress();
  assert.equal(f.calls[0].args.pricePerSeat, 1667);
});
