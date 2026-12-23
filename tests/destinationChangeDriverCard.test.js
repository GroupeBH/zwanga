const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

const tick = () => new Promise(resolve => setImmediate(resolve));
const all = node => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(all) : [node, ...all(node.props?.children)];
const words = node => node == null || typeof node === 'boolean' ? '' : Array.isArray(node) ? node.map(words).join('')
  : typeof node === 'object' ? words(node.props?.children) : String(node);
const plain = node => words(node).replace(/\s/g, ' ');
const soon = () => new Date(Date.now() + 180_000).toISOString();
const change = (patch = {}) => ({ id: 'c1', bookingId: 'b1', tripId: 't1', status: 'pending_driver', proposedDestination: 'Marché Gambela',
  proposedDestinationReference: 'Portail bleu', previousDestination: 'Rond-point Victoire', proposedPassengerAmount: 7500,
  previousPassengerAmount: 5000, currency: 'CDF', expiresAt: soon(), respondedAt: null, rejectionReason: null, ...patch });
const booking = (patch = {}) => ({ id: 'b1', status: 'accepted', pickedUp: true, droppedOff: false, passengerName: 'Passagère Test', ...patch });

function fixture() {
  // The list and each card keep their own hook state, as they do under React.
  const harnesses = { list: hookHarness(), card: hookHarness() };
  let current = harnesses.list;
  const react = { ...React, ...Object.fromEntries(['useState', 'useRef', 'useMemo', 'useCallback', 'useEffect']
    .map(name => [name, (...args) => current.react[name](...args)])) };
  const calls = [], reports = [];
  const state = { data: change(), isError: false, queries: [], decide: async () => ({ ...change(), status: 'accepted' }) };
  const { DriverDestinationChangeRequests } = loader({ react,
    'react-native': { View: 'View', Text: 'Text', TouchableOpacity: 'Button', ActivityIndicator: 'Spinner', StyleSheet: { create: value => value } },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/hooks/useDisplayReads': { useDisplayReadsEnabled: value => value,
      displayReadOptions: (enabled, pollingInterval) => ({ skip: !enabled, pollingInterval }) },
    '@/services/tokenSession': { getTokenSessionVersion: () => 1 },
    '@/store/api/destinationChangeApi': {
      useGetBookingDestinationChangeQuery: (id, options) => { state.queries.push({ id, ...options }); return { currentData: state.data, isError: state.isError }; },
      useDecideBookingDestinationChangeMutation: () => [input => { calls.push(input); return { unwrap: () => state.decide(input) }; }],
    },
  })('features/destination-change/DriverDestinationChangeRequests.tsx');
  const props = { bookings: [booking(), booking({ id: 'b2', pickedUp: false, passengerName: 'Pas encore à bord' })], active: true,
    onPendingChange: value => reports.push(value) };
  const list = () => { current = harnesses.list; return harnesses.list.render(() => DriverDestinationChangeRequests(props)); };
  const cards = () => all(list()).filter(node => typeof node.type === 'function');
  const card = () => {
    const element = cards()[0];
    current = harnesses.card;
    return harnesses.card.render(() => element.type(element.props));
  };
  // Effects of one render set state read by the next one.
  const settled = async () => { await tick(); card(); list(); return card(); };
  const button = (tree, label) => all(tree).find(node => node.type === 'Button' && (plain(node) === label || node.props.accessibilityLabel === label));
  return { state, calls, reports, props, list, cards, card, settled, button,
    unmount: () => { harnesses.card.unmount(); harnesses.list.unmount(); } };
}

test('only onboard passengers are watched, at a pace the server allows, and never off screen', () => {
  const f = fixture();
  assert.deepEqual(f.cards().map(node => node.props.booking.id), ['b1']);
  f.card();
  assert.deepEqual(f.state.queries.at(-1), { id: 'b1', skip: false, pollingInterval: 30_000 });
  f.props.active = false;
  assert.equal(f.list(), null);
  f.props.active = true; f.props.bookings = [];
  assert.equal(f.list(), null);
  f.unmount();
});

test('a grouped destination remains actionable without an individual subscription', async t => {
  const f = fixture();
  t.after(f.unmount);
  f.state.data = null;
  f.props.actions = { b1: { waiting: null, destinationChange: change() } };
  assert.match(plain(await f.settled()), /Marché Gambela/);
  assert.equal(f.state.queries.at(-1).skip, true);
  assert.equal(f.reports.at(-1), true);
});

test('the driver reads the new destination, the new price and the old price before answering', async () => {
  const f = fixture(); let tree = await f.settled();
  assert.match(plain(tree), /Changement de destination demandé/);
  assert.match(plain(tree), /Passagère Test/);
  assert.match(plain(tree), /Nouvelle destination : Marché Gambela/);
  assert.match(plain(tree), /Repère : Portail bleu/);
  assert.match(plain(tree), /Nouveau prix : 7 500 FC/);
  assert.match(plain(tree), /Ancien prix : 5 000 FC · Supplément de 2 500 FC/);
  assert.equal(f.reports.at(-1), true, 'the panel is told to make room for the decision');

  f.button(tree, 'Accepter').props.onPress();
  assert.deepEqual(f.calls, [{ bookingId: 'b1', accept: true }]);
  f.button(f.card(), 'Accepter').props.onPress();
  assert.equal(f.calls.length, 1, 'a second tap while sending is ignored');
  tree = await f.settled();
  assert.equal(f.button(tree, 'Accepter'), undefined, 'answered: hidden before the status is read again');
  assert.match(plain(tree), /Nouvelle destination acceptée\. Prix : 7 500 FC, à encaisser à l’arrivée\./);
  assert.equal(f.reports.at(-1), false);
  f.unmount();
});

test('a refusal is confirmed explicitly, with an optional reason', async () => {
  const f = fixture(); f.state.decide = async () => ({ ...change(), status: 'rejected' });
  let tree = await f.settled();
  f.button(tree, 'Refuser').props.onPress();
  assert.equal(f.calls.length, 0, 'the first tap only opens the confirmation');
  tree = f.card();
  const reasons = all(tree).filter(node => node.props?.accessibilityRole === 'radio');
  assert.equal(reasons.length, 3);
  reasons[0].props.onPress(); tree = f.card();
  assert.equal(all(tree).filter(node => node.props?.accessibilityRole === 'radio')[0].props.accessibilityState.checked, true);
  f.button(tree, 'Confirmer le refus').props.onPress();
  assert.deepEqual(f.calls, [{ bookingId: 'b1', accept: false, reason: 'Trop loin de mon itinéraire' }]);
  tree = await f.settled();
  assert.match(plain(tree), /Demande refusée\. La destination et le prix restent inchangés\./);
  f.unmount();

  const g = fixture(); tree = await g.settled();
  g.button(tree, 'Refuser').props.onPress(); tree = g.card();
  g.button(tree, 'Retour').props.onPress(); tree = g.card();
  assert.ok(g.button(tree, 'Accepter'), 'going back restores both choices');
  g.button(tree, 'Refuser').props.onPress();
  g.button(g.card(), 'Confirmer le refus').props.onPress();
  assert.deepEqual(g.calls, [{ bookingId: 'b1', accept: false }], 'no reason is invented');
  g.unmount();
});

test('an expired or failed answer is said plainly and never shown as an acceptance', async () => {
  const f = fixture(); f.state.decide = async () => ({ ...change(), status: 'expired' });
  let tree = await f.settled();
  f.button(tree, 'Accepter').props.onPress();
  tree = await f.settled();
  assert.match(plain(tree), /Cette demande a expiré/);
  assert.doesNotMatch(plain(tree), /acceptée/);
  f.unmount();

  const g = fixture(); g.state.decide = async () => { throw { status: 503, data: { message: 'Service momentanément indisponible.' } }; };
  tree = await g.settled();
  g.button(tree, 'Accepter').props.onPress();
  tree = await g.settled();
  assert.ok(g.button(tree, 'Accepter'), 'the request stays answerable after a failure');
  assert.ok(all(tree).some(node => node.props?.accessibilityRole === 'alert'));
  assert.doesNotMatch(plain(tree), /acceptée/);
  g.unmount();
});

test('nothing is displayed without a pending request, after its deadline, or when the status cannot be read', async () => {
  for (const patch of [null, { status: 'cancelled' }, { status: 'accepted' }, { expiresAt: new Date(Date.now() - 1000).toISOString() }, { bookingId: 'other' }]) {
    const f = fixture(); f.state.data = patch && change(patch);
    assert.equal(await f.settled(), null, JSON.stringify(patch));
    assert.notEqual(f.reports.at(-1), true);
    f.unmount();
  }
  const f = fixture(); f.state.isError = true;
  assert.equal(await f.settled(), null);
  f.unmount();
});

test('the driver ride panel watches requests only on a live ongoing trip, and makes room for a pending decision', () => {
  const hooks = hookHarness();
  const flat = style => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
  const { DriverNavigationTopPanel } = loader({ react: { ...React, ...hooks.react },
    'react-native': { View: 'View', Text: 'Text', ScrollView: 'Scroll', TouchableOpacity: 'Button', ActivityIndicator: 'Spinner',
      StyleSheet: { create: value => value }, useWindowDimensions: () => ({ width: 320, height: 700, fontScale: 1 }) },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/features/ride-payment/RidePaymentNotice': { RidePaymentNotice: 'PaymentNotice' },
    './DriverNearArrivalPaymentNotice': { DriverNearArrivalPaymentNotice: 'NearArrivalPayment' },
    '@/features/driver-payments/ConfirmCashReceipt': { ConfirmCashReceipt: 'CashReceipt' },
    '@/components/location/LocationAccessBanner': { LocationAccessBanner: 'LocationAccess' },
    '@/features/request-detail/WithdrawRequestDriverButton': { TripDriverWithdrawal: 'DriverWithdrawal' },
    '@/store/api/driverRideActionsApi': { useDriverRideActions: () => undefined },
    '@/features/destination-change/DriverDestinationChangeRequests': { DriverDestinationChangeRequests: 'DestinationChanges' }, '@/features/ride-waiting/DriverRideWaiting': { DriverRideWaiting: 'RideWaiting' },
    '@/components/trip/TripShareAction': { TripShareAction: 'ShareAction' },
    './DriverDropoffReceipts': { DriverDropoffReceipts: 'DropoffReceipts' },
    './DriverDropoffReceiptsSheet': { DriverDropoffReceiptsSheet: 'ReceiptsSheet' },
    '@/features/navigation/RideModal': { RideModal: 'Modal' },
    '@/features/ride-recovery/RideActionResult': { RideActionResult: 'RideResult' },
    '@/features/navigation/NavigationAssistanceButtons': { NavigationAssistanceButtons: 'AssistanceButtons' },
    '@/features/ride-recovery/RideRecoveryControl': { RideRecoveryControl: 'Recovery' },
    './DriverNavigationPassengersBar': { DriverNavigationPassengersBar: 'Passengers' },
  })('features/driver-navigation/DriverNavigationTopPanel.tsx');
  const data = { insets: { top: 47, bottom: 34, left: 0, right: 0 }, trip: { id: 'trip' }, tripId: 'trip', bookings: [booking()],
    isTripOngoing: true, isScreenActive: true, tripArrivalCoordinate: { latitude: -4.4, longitude: 15.3 } };
  const model = { session: { foundation: { data, mapState: { waypoints: [], steps: [], currentStepIndex: 0, currentLocation: null },
    passengers: { passengerMapLocations: [] }, refs: { currentLocationRef: { current: null } }, focusMapOnCoordinates() {}, exitActions: {} } },
    presentation: {}, passengerPresentation: {}, bookingActions: {}, tripActions: {}, interruptionActions: {}, pickupActions: {}, voice: {},
    routeFormatting: { getManeuverIcon: () => 'navigate' }, handleExitNavigation() {}, forceRecalculateRoute() {} };
  const assistance = { enabled: true, panel: null, isOpen: false, openContacts() {}, openContact() {}, openSos() {} };
  const render = () => hooks.render(() => DriverNavigationTopPanel({ model, assistance }));
  const watcher = tree => all(tree).find(node => node.type === 'DestinationChanges');
  let tree = render();
  assert.equal(watcher(tree).props.active, true);
  assert.equal(watcher(tree).props.bookings, data.bookings);
  const ordinary = flat(tree.props.style).maxHeight;
  watcher(tree).props.onPendingChange(true);
  tree = render();
  assert.ok(flat(tree.props.style).maxHeight > ordinary, 'both answers stay reachable above the map');
  watcher(tree).props.onPendingChange(false);
  assert.equal(flat(render().props.style).maxHeight, ordinary);

  for (const patch of [{ isTripOngoing: false }, { isScreenActive: false }, { offlineTrip: true }, { offlineBookings: true }]) {
    Object.assign(data, { isTripOngoing: true, isScreenActive: true, offlineTrip: false, offlineBookings: false }, patch);
    assert.equal(watcher(render()).props.active, false, JSON.stringify(patch));
  }
  hooks.unmount();
});
