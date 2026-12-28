const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const { passengerPanelMocks } = require('./helpers/passengerPanelMocks.cjs');

const model = loader()('features/ride-waiting/rideWaitingModel.ts');
const tick = () => new Promise(resolve => setImmediate(resolve));
const all = node => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(all) : [node, ...all(node.props?.children)];
const words = node => node == null || typeof node === 'boolean' ? '' : Array.isArray(node) ? node.map(words).join('')
  : typeof node === 'object' ? `${words(node.props?.children)} ` : String(node);
const plain = node => words(node).replace(/\s+/g, ' ');
const button = (tree, label) => all(tree).find(node => node.type === 'Button' && (plain(node).trim() === label || node.props.accessibilityLabel === label));
const native = { View: 'View', Text: 'Text', TouchableOpacity: 'Button', ScrollView: 'Scroll', ActivityIndicator: 'Spinner',
  StyleSheet: { create: value => value } };
const TERMS = { freeMinutes: 5, ratePerMinute: 100, maxBillableMinutes: 55 };
const ago = seconds => new Date(Date.now() - seconds * 1000).toISOString();
const soon = () => new Date(Date.now() + 540_000).toISOString();
const stop = (patch = {}) => ({ id: 's1', status: 'active', note: null, requestedAt: ago(700), expiresAt: soon(), respondedAt: ago(600),
  startedAt: ago(600), endedAt: null, endReason: null, declineReason: null, freeMinutes: 5, ratePerMinute: 100, maxBillableMinutes: 55,
  billableMinutes: 0, feeAmount: 0, feeStatus: 'none', feeNotChargedReason: null, ...patch });
const waiting = (patch = {}) => model.normalizeBookingWaiting({ serverTime: new Date().toISOString(), terms: TERMS, totalFeeAmount: 0, pickup: null,
  stop: null, stops: [], canRequestStop: true, requestBlockedReason: null, ...patch }, Date.now());
const booking = (patch = {}) => ({ id: 'b1', tripId: 't1', status: 'accepted', pickedUp: true, droppedOff: false, passengerName: 'Passagère Test', ...patch });

function passengerFixture() {
  const hooks = hookHarness();
  const calls = [];
  // Read at each render, like the hook's one-second tick.
  const hook = { waiting: waiting(), get now() { return Date.now(); }, busy: null, error: null, pickup: null, stop: null, result: null, requestExpired: false,
    settledPickup: null, canRequest: true, confirming: false, statusUnavailable: false,
    ...Object.fromEntries(['openRequest', 'closeRequest', 'confirmRequest', 'cancelRequest', 'endStop', 'dismissResult', 'retryStatus']
      .map(name => [name, (...args) => { calls.push([name, ...args]); }])) };
  const { PassengerRideWaitingStatus, PassengerRideWaitingActions, PASSENGER_STOP_NOTES } = loader({ react: { ...React, ...hooks.react },
    'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' } })('features/ride-waiting/PassengerRideWaiting.tsx');
  // The ride screen places the two parts apart: what is open first, ordinary actions below.
  const status = () => PassengerRideWaitingStatus({ model: hook });
  const actions = () => hooks.render(() => PassengerRideWaitingActions({ model: hook }));
  return { calls, hook, notes: PASSENGER_STOP_NOTES, status, actions, render: () => [status(), actions()] };
}

test('one-tap stop shows the rate upfront and keeps an optional reason editor', () => {
  const f = passengerFixture(); let tree = f.render();
  assert.equal(f.status(), null, 'nothing open: no empty card above the actions');
  assert.match(plain(tree), /5 min offertes · 100 FC\/min · max. 5 500 FC/);
  assert.deepEqual(f.calls, []);
  const reason = all(tree).find(node => node.type === 'Button' && /Motif/.test(plain(node)));
  reason.props.onPress();
  assert.deepEqual(f.calls, [['openRequest']], 'opening the optional editor does not send a request');

  f.hook.confirming = true; tree = f.render();
  assert.match(plain(tree), /5 min gratuites, puis 100 FC\/min · max. 5 500 FC/);
  assert.match(plain(tree), /Le conducteur lance le compteur à l’arrêt/);
  assert.equal(button(tree, f.notes[0]), undefined);
  button(tree, 'Demander l’arrêt').props.onPress();
  assert.deepEqual(f.calls.at(-1), ['confirmRequest', undefined], 'the reason is optional');
  button(tree, 'Ajouter un motif (facultatif)').props.onPress();
  button(f.render(), f.notes[0]).props.onPress();
  tree = f.render();
  assert.equal(button(tree, 'Motif · ' + f.notes[0]).props.accessibilityState.expanded, false);
  button(tree, 'Demander l’arrêt').props.onPress();
  assert.deepEqual(f.calls.at(-1), ['confirmRequest', f.notes[0]]);
  button(tree, 'Motif · ' + f.notes[0]).props.onPress();
  assert.equal(button(f.render(), f.notes[0]).props.accessibilityState.checked, true);
  button(f.render(), f.notes[0]).props.onPress();
  assert.ok(button(f.render(), 'Ajouter un motif (facultatif)'));
  button(tree, 'Retour').props.onPress();
  assert.deepEqual(f.calls.at(-1), ['closeRequest']);

  f.hook.busy = 'request'; tree = f.render();
  assert.equal(button(tree, 'Envoyer la demande d’arrêt au conducteur').props.disabled, true);
  f.hook.busy = null; f.hook.canRequest = false; tree = f.render();
  assert.equal(button(tree, 'Demander l’arrêt'), undefined, 'hidden when the server would refuse it');
  assert.equal(f.actions(), null, 'no empty block among the actions');
});

test('compact stop shows server terms, including zero fees, and clears an old reason on reopening', () => {
  const f = passengerFixture();
  f.hook.confirming = true;
  f.hook.waiting = waiting({ terms: { freeMinutes: 0, ratePerMinute: 250, maxBillableMinutes: 8 } });
  assert.match(plain(f.render()), /250 FC\/min · max. 2 000 FC/);
  button(f.render(), 'Ajouter un motif (facultatif)').props.onPress();
  button(f.render(), f.notes[1]).props.onPress();
  f.hook.confirming = false; f.render();
  f.hook.confirming = true;
  f.hook.waiting = waiting({ terms: { ...TERMS, maxBillableMinutes: 0 } });
  assert.match(plain(f.render()), /Sans frais d’attente/);
  button(f.render(), 'Demander l’arrêt').props.onPress();
  assert.deepEqual(f.calls, [['confirmRequest', undefined]]);
});

test('the passenger sees the request waiting, then the running stop with its timer, fee and the way back', () => {
  const f = passengerFixture();
  f.hook.canRequest = false;
  f.hook.stop = model.normalizeBookingStop(stop({ status: 'requested', startedAt: null }));
  let tree = f.render();
  assert.match(plain(tree), /Arrêt demandé · en attente du conducteur/);
  assert.equal(f.actions(), null, 'an open stop lives in the status part only');
  assert.match(plain(f.status()), /Arrêt demandé · en attente du conducteur/, 'shown above the ordinary actions');
  assert.match(plain(tree), /Le compteur ne démarre que lorsque le conducteur arrête le véhicule/);
  button(tree, 'Annuler ma demande d’arrêt').props.onPress();
  assert.deepEqual(f.calls.at(-1), ['cancelRequest']);
  assert.equal(button(tree, 'Je suis de retour dans le véhicule'), undefined);
  f.hook.requestExpired = true;
  assert.match(plain(f.render()), /Délai écoulé\. Vérification de la réponse/);

  f.hook.requestExpired = false;
  f.hook.stop = model.normalizeBookingStop(stop({ startedAt: ago(125) }));
  tree = f.render();
  assert.match(plain(tree), /Arrêt en cours · 2:0\d/);
  assert.match(plain(tree), /Gratuit encore 2:5\d, puis 100 FC par minute/);
  f.hook.stop = model.normalizeBookingStop(stop({ startedAt: ago(8 * 60 + 2) }));
  tree = f.render();
  assert.match(plain(tree), /Arrêt en cours · 8:0\d/);
  assert.match(plain(tree), /Attente payante : 100 FC par minute · 300 FC ajoutés à votre prix/);
  button(tree, 'Je suis de retour dans le véhicule').props.onPress();
  assert.deepEqual(f.calls.at(-1), ['endStop']);
  f.hook.busy = 'end'; f.hook.error = 'Vous semblez encore loin du véhicule.';
  tree = f.render();
  assert.equal(button(tree, 'Je suis de retour dans le véhicule').props.disabled, true);
  assert.equal(all(tree).find(node => node.props?.accessibilityRole === 'alert').props.children, 'Vous semblez encore loin du véhicule.');
});

test('waiting at the pickup point, its settled fee, outcomes and the total are stated in plain words', () => {
  const f = passengerFixture();
  f.hook.canRequest = false;
  f.hook.pickup = { status: 'waiting', startedAt: ago(7 * 60 + 3), terms: TERMS };
  let tree = f.render();
  assert.match(plain(f.status()), /Votre conducteur vous attend · 7:0\d/);
  assert.equal(all(f.status()).some(node => node.props?.accessibilityLiveRegion && /\d:\d\d/.test(plain(node))), false, 'no live region around a running timer');
  assert.match(plain(tree), /Attente payante : 100 FC par minute · 200 FC ajoutés à votre prix/);
  assert.match(plain(tree), /Le compteur s’arrête dès que votre embarquement est validé/);

  f.hook.pickup = null;
  f.hook.settledPickup = { billableMinutes: 8, feeAmount: 800, feeStatus: 'charged', feeNotChargedReason: null };
  f.hook.waiting = waiting({ totalFeeAmount: '1500.00' });
  f.hook.result = { stop: { id: 's1' }, tone: 'success', title: 'Arrêt terminé · Passager de retour', message: '7 minutes payantes : 700 FC ajoutés au prix du trajet.' };
  tree = f.render();
  assert.match(plain(tree), /Attente à l’embarquement · 8 minutes payantes : 800 FC ajoutés au prix du trajet/);
  assert.match(plain(tree), /Arrêt terminé · Passager de retour/);
  assert.match(plain(f.actions()), /Frais d’attente inclus dans votre prix : 1 500 FC/);
  button(tree, 'Compris').props.onPress();
  assert.deepEqual(f.calls.at(-1), ['dismissResult']);

  f.hook.result = null; f.hook.settledPickup = null; f.hook.waiting = null; f.hook.statusUnavailable = true;
  tree = f.render();
  assert.doesNotMatch(plain(tree), /Frais d’attente inclus/);
  all(tree).find(node => node.type === 'Button' && /Réessayer/.test(plain(node))).props.onPress();
  assert.deepEqual(f.calls.at(-1), ['retryStatus']);
});

function driverFixture() {
  // The list and each card keep their own hook state, as they do under React.
  const harnesses = { list: hookHarness(), card: hookHarness() };
  let current = harnesses.list;
  const react = { ...React, ...Object.fromEntries(['useState', 'useRef', 'useMemo', 'useCallback', 'useEffect']
    .map(name => [name, (...args) => current.react[name](...args)])) };
  const calls = [], reports = [];
  const state = { data: waiting(), isError: false, queries: [], fail: null };
  const mutation = name => () => [input => { calls.push([name, input]);
    return { unwrap: async () => { if (state.fail) throw state.fail; return stop(); } }; }];
  const { DriverRideWaiting } = loader({ react, 'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/hooks/useDisplayReads': { useDisplayReadsEnabled: value => value,
      displayReadOptions: (enabled, pollingInterval) => ({ skip: !enabled, pollingInterval }) },
    '@/services/tokenSession': { getTokenSessionVersion: () => 1 },
    '@/utils/errorHelpers': { getApiErrorMessage: (error, fallback) => error?.data?.message ?? fallback },
    '@/store/api/rideWaitingApi': {
      useGetBookingWaitingQuery: (id, options) => { state.queries.push({ id, ...options }); return { currentData: state.data, isError: state.isError }; },
      useStartBookingStopMutation: mutation('start'), useDeclineBookingStopMutation: mutation('decline'), useEndBookingStopMutation: mutation('end'),
    },
  })('features/ride-waiting/DriverRideWaiting.tsx');
  const props = { bookings: [booking(), booking({ id: 'b2', droppedOff: true, passengerName: 'Déjà arrivé' })], trip: { id: 't1', status: 'ongoing' },
    active: true, onPendingChange: value => reports.push(value) };
  const list = () => { current = harnesses.list; return harnesses.list.render(() => DriverRideWaiting(props)); };
  const cards = () => all(list()).filter(node => typeof node.type === 'function');
  const card = () => { const element = cards()[0]; current = harnesses.card; return harnesses.card.render(() => element.type(element.props)); };
  // Effects of one render set state read by the next one.
  const settled = async () => { await tick(); card(); list(); return card(); };
  return { state, calls, reports, props, list, cards, card, settled,
    unmount: () => { harnesses.card.unmount(); harnesses.list.unmount(); } };
}

test('a grouped stop opens the same controls without individual polling', async t => {
  const f = driverFixture();
  t.after(f.unmount);
  f.props.actions = { b1: { waiting: waiting({ stop: stop({ status: 'requested', startedAt: null }) }), destinationChange: null } };
  await f.settled();
  assert.equal(f.state.queries.at(-1).skip, true);
  assert.equal(f.reports.at(-1), true);
});

test('the driver watches every passenger still in the ride, at a pace the server allows, and never off screen', async () => {
  const f = driverFixture();
  assert.deepEqual(f.cards().map(node => node.props.booking.id), ['b1']);
  assert.equal(f.card(), null, 'nothing to show without waiting or stop');
  assert.deepEqual(f.state.queries.at(-1), { id: 'b1', skip: false, pollingInterval: 30_000 });
  f.state.data = waiting({ canRequestStop: false, stop: stop({ status: 'requested', startedAt: null, note: 'Achat rapide' }) });
  await f.settled();
  assert.equal(f.state.queries.at(-1).pollingInterval, 15_000, 'an open stop is read more often');
  assert.equal(f.reports.at(-1), true, 'the panel makes room for the request');
  f.props.active = false;
  assert.equal(f.list(), null);
  f.props.active = true; f.props.trip = { id: 't1', status: 'completed' };
  assert.equal(f.list(), null);
  f.unmount();
  assert.equal(f.reports.at(-1), false);
});

test('a stop request is started or refused by the driver; the running stop shows the fee and resumes the trip', async () => {
  const f = driverFixture();
  f.state.data = waiting({ canRequestStop: false, stop: stop({ status: 'requested', startedAt: null, note: 'Achat rapide' }) });
  let tree = await f.settled();
  assert.match(plain(tree), /Arrêt demandé/); assert.match(plain(tree), /Passagère Test/); assert.match(plain(tree), /Motif : Achat rapide/);
  assert.match(plain(tree), /5 minutes gratuites, puis 100 FC par minute à la charge du passager/);
  assert.match(plain(tree), /8:5\d|9:00/, 'time left to answer');

  button(tree, 'Refuser l’arrêt demandé').props.onPress();
  tree = f.card();
  assert.equal(button(tree, 'Démarrer l’arrêt'), undefined, 'a refusal is confirmed, never sent by the first tap');
  all(tree).find(node => node.type === 'Button' && /Arrêt impossible ici/.test(plain(node))).props.onPress();
  tree = f.card();
  f.state.fail = { status: 409, data: { message: 'Cet arrêt a déjà été traité. Actualisez le trajet.' } };
  await button(tree, 'Confirmer le refus de l’arrêt').props.onPress(); await tick();
  assert.deepEqual(f.calls.at(-1), ['decline', { bookingId: 'b1', stopId: 's1', reason: 'Arrêt impossible ici' }]);
  tree = f.card();
  assert.match(plain(tree), /Cet arrêt a déjà été traité/, 'a failure keeps the request and explains itself');
  button(tree, 'Revenir à la demande sans refuser').props.onPress();
  tree = f.card();

  f.state.fail = null;
  await all(tree).find(node => node.type === 'Button' && /Démarrer l’arrêt/.test(plain(node))).props.onPress(); await tick();
  assert.deepEqual(f.calls.at(-1), ['start', { bookingId: 'b1', stopId: 's1' }]);

  f.state.data = waiting({ canRequestStop: false, stop: stop({ startedAt: ago(8 * 60 + 2) }) });
  tree = await f.settled();
  assert.match(plain(tree), /Arrêt en cours · Passagère Test/); assert.match(plain(tree), /8:0\d/);
  assert.match(plain(tree), /300 FC à la charge du passager/);
  await all(tree).find(node => node.type === 'Button' && /Reprendre le trajet/.test(plain(node))).props.onPress(); await tick();
  assert.deepEqual(f.calls.at(-1), ['end', { bookingId: 'b1', stopId: 's1', tripId: 't1' }]);
  assert.equal(f.card()?.type === 'View', false, 'hidden at once after the answer, without waiting for the next read');

  f.state.data = waiting({ totalFeeAmount: 300, stops: [stop({ status: 'ended', endedAt: ago(3), endReason: 'driver_resumed',
    billableMinutes: 3, feeAmount: 300, feeStatus: 'charged' })] });
  tree = await f.settled();
  assert.match(plain(tree), /Passagère Test · Arrêt terminé · Trajet repris par le conducteur 3 minutes payantes : 300 FC ajoutés au prix du passager/);
  assert.equal(f.reports.at(-1), false);
  f.unmount();
});

test('while waiting at a pickup point the driver sees the timer and who pays, without any action to take', async () => {
  const f = driverFixture();
  f.props.bookings = [booking({ pickedUp: false })];
  f.state.data = waiting({ canRequestStop: false, pickup: { status: 'waiting', startedAt: ago(6 * 60 + 30) } });
  const tree = await f.settled();
  assert.match(plain(tree), /Attente de Passagère Test 6:3\d Attente payante : 100 FC par minute · 100 FC à la charge du passager/);
  assert.match(tree.props.accessibilityLabel, /Attente de Passagère Test : 6:3\d\. Attente payante/, 'read as one sentence by a screen reader');
  assert.equal(tree.props.accessibilityLiveRegion, undefined, 'a timer that changes every second is read on focus, never announced continuously');
  assert.equal(all(tree).filter(node => node.type === 'Button').length, 0);
  assert.notEqual(f.reports.at(-1), true, 'no extra room is taken for a one-line timer');
  f.state.isError = true;
  assert.equal(f.card(), null, 'an unreadable state shows nothing rather than a wrong timer');
  f.unmount();
});

test('both ride screens mount the feature only on a live ongoing trip', () => {
  const hooks = hookHarness();
  const base = { react: { ...React, ...hooks.react }, '@expo/vector-icons': { Ionicons: 'Icon' } };
  const { PassengerNavigationInfoCard } = loader({ ...passengerPanelMocks(), ...base,
    'react-native': { ...native, useWindowDimensions: () => ({ width: 360, height: 720 }) },
    '@/utils/reanimated': { default: { View: 'Animated' }, FadeInUp: { duration: () => ({ delay: () => null }) } },
    '../screen-styles/app/booking/navigate/detail/index': { styles: {} },
    '@/features/ride-recovery/RideRecoveryControl': { RideRecoveryControl: 'Recovery' },
    '@/components/trip/PausedPassengerRideNotice': { PausedPassengerRideNotice: 'Paused' },
    '../request-detail/ChangeRequestDriverButton': { PickupDriverChange: 'ChangeDriver' },
    '@/features/destination-change/PassengerDestinationChange': { PassengerDestinationChange: 'DestinationChange' },
    '@/features/ride-waiting/PassengerRideWaiting': { PassengerRideWaitingStatus: 'RideWaitingStatus', PassengerRideWaitingActions: 'RideWaitingActions' },
    '@/hooks/ride-waiting/usePassengerRideWaiting': { usePassengerRideWaiting: params => ({ params }) },
  })('features/passenger-navigation/PassengerNavigationInfoCard.tsx');
  const refetchBooking = () => {};
  const data = { tripId: 't', trip: { id: 't', status: 'ongoing' }, isTripOngoing: true, insets: { bottom: 24 }, isScreenActive: true, isOnline: true,
    booking: { id: 'b', tripId: 't', status: 'accepted', passengerOrigin: 'Départ', passengerDestination: 'Arrivée', pickedUp: false },
    refetchBooking, refetchTrip: () => {} };
  const mounted = patch => all(hooks.render(() => PassengerNavigationInfoCard({ data: { ...data, ...patch }, state: {}, presentation: {}, interruption: {},
    tripActions: {} })));
  const part = (patch, type = 'RideWaitingStatus') => mounted(patch).find(node => node.type === type);
  const live = part({}).props.model.params;
  assert.equal(live.active, true, 'also before boarding: the driver may be waiting at the pickup point');
  assert.equal(live.booking.id, 'b'); assert.equal(live.trip.id, 't'); assert.equal(live.refetchBooking, refetchBooking);
  const once = mounted({});
  assert.equal(once.find(node => node.type === 'RideWaitingActions').props.model, once.find(node => node.type === 'RideWaitingStatus').props.model,
    'one read and one state for both parts');
  const order = once.map(node => node.type).filter(type => ['RideWaitingStatus', 'Recovery', 'RideWaitingActions', 'DestinationChange'].includes(type));
  assert.deepEqual(order, ['RideWaitingStatus', 'DestinationChange', 'Recovery', 'RideWaitingActions'],
    'what is open or costs money comes before the confirmation, ordinary actions after it');
  assert.equal(part({ isOnline: false }).props.model.params.active, false);
  assert.equal(part({ isScreenActive: false }).props.model.params.active, false);
  assert.equal(part({ offlineBooking: true }).props.model.params.active, false, 'never acts on a booking restored from the offline cache');
  assert.equal(part({ offlineTrip: true }).props.model.params.active, false);
  assert.equal(part({ trip: { id: 't', status: 'upcoming' } }), undefined, 'only while the trip is ongoing');
  assert.equal(part({ trip: { id: 't', status: 'upcoming' } }, 'RideWaitingActions'), undefined);
  hooks.unmount();
});
