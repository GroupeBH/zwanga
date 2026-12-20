const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const { passengerPanelMocks } = require('./helpers/passengerPanelMocks.cjs');

// Components without hooks of their own are rendered in place.
const resolve = node => node && typeof node === 'object' && typeof node.type === 'function' ? resolve(node.type(node.props)) : node;
const all = value => { const node = resolve(value);
  return !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(all) : [node, ...all(node.props?.children)]; };
const words = value => { const node = resolve(value);
  return node == null || typeof node === 'boolean' ? '' : Array.isArray(node) ? node.map(words).join('')
    : typeof node === 'object' ? `${words(node.props?.children)} ` : String(node); };
const plain = node => words(node).replace(/\s+/g, ' ');
const button = (tree, label) => all(tree).find(node => node.type === 'Button' && (plain(node).trim() === label || node.props.accessibilityLabel === label));
const NOW = Date.parse('2026-12-04T10:00:00.000Z');
const quote = { bookingId: 'b1', currency: 'CDF', currentPassengerAmount: 5000, passengerAmount: 7500, passengerAdjustmentAmount: 2500,
  grossAmount: 7500, travelledRouteMeters: 2400, newRemainingRouteMeters: 5100, newRouteMeters: 7500, pricePerKilometer: 1000,
  proposedDestination: 'Marché Gambela', expiresAt: '2026-12-04T10:03:00.000Z' };
const change = { id: 'c1', bookingId: 'b1', tripId: 't1', status: 'pending_driver', proposedDestination: 'Marché Gambela',
  proposedPassengerAmount: 7500, previousPassengerAmount: 5000, expiresAt: '2026-12-04T10:03:00.000Z' };
const native = { View: 'View', Text: 'Text', TouchableOpacity: 'Button', ScrollView: 'Scroll', ActivityIndicator: 'Spinner',
  StyleSheet: { create: value => value } };

function fixture() {
  const calls = [];
  const model = { canRequest: true, statusUnavailable: false, view: { kind: 'none' }, now: NOW, busy: null, pickerVisible: false, draft: null,
    cancelError: null, ...Object.fromEntries(['retryStatus', 'openPicker', 'closePicker', 'selectDestination', 'requote', 'closeDraft', 'confirm',
      'cancelRequest', 'dismissResult'].map(name => [name, (...args) => { calls.push([name, ...args]); }])) };
  const { PassengerDestinationChange } = loader({ 'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' },
    'expo-router': { useRouter: () => ({ push: (...args) => calls.push(['navigate', ...args]) }) },
    '@/components/LocationPickerModal': { __esModule: true, default: 'Picker' },
    '@/features/navigation/RideModal': { RideModal: 'Modal' },
  })('features/destination-change/PassengerDestinationChange.tsx');
  const props = { booking: { id: 'b1', passengerDestination: 'Rond-point Victoire', passengerDestinationCoordinates: { latitude: -4.34, longitude: 15.31 } },
    trip: { id: 't1', status: 'ongoing', arrival: { address: 'Arrivée du trajet' } }, active: true, bottomInset: 24, model };
  return { calls, model, props, render: () => PassengerDestinationChange(props) };
}

test('the existing address picker opens on the current destination and asks for the price first; nothing is laid out meanwhile', () => {
  const f = fixture(); const tree = f.render();
  // The request starts from the action tile of the ride panel (model.openPicker): this part only shows what follows.
  assert.equal(all(tree).some(node => node.props?.testID === 'passenger-destination-change'), false, 'no empty block while nothing is open');
  assert.equal(button(tree, 'Modifier ma destination'), undefined);
  const picker = all(tree).find(node => node.type === 'Picker');
  assert.equal(picker.props.visible, false);
  assert.equal(picker.props.title, 'Nouvelle destination');
  assert.equal(picker.props.confirmLabel, 'Voir le nouveau prix');
  assert.equal(picker.props.autoLocateOnOpen, false);
  assert.deepEqual(picker.props.initialLocation, { latitude: -4.34, longitude: 15.31, title: 'Rond-point Victoire', address: 'Rond-point Victoire' });
  assert.equal(picker.props.onSelect, f.model.selectDestination);
  assert.equal(all(tree).find(node => node.type === 'Modal').props.visible, false, 'no confirmation without an estimate');

  f.model.statusUnavailable = true;
  const unavailable = f.render();
  assert.match(plain(unavailable), /état indisponible/);
  all(unavailable).find(node => node.type === 'Button' && /Réessayer/.test(plain(node))).props.onPress();
  assert.deepEqual(f.calls.at(-1), ['retryStatus']);
});

test('the estimate shows current price, new price, difference and distances, and only a tap on Confirmer commits', () => {
  const f = fixture();
  f.model.draft = { input: { bookingId: 'b1', destination: 'Marché Gambela, Avenue Gambela' }, quote, notice: null, error: null };
  let tree = f.render();
  const sheet = all(tree).find(node => node.type === 'Modal');
  assert.equal(sheet.props.visible, true);
  assert.match(plain(sheet), /Marché Gambela, Avenue Gambela/);
  assert.match(plain(sheet), /Prix actuel 5 000 FC/);
  assert.match(plain(sheet), /Nouveau prix 7 500 FC/);
  assert.match(plain(sheet), /Supplément de 2 500 FC/);
  assert.match(plain(sheet), /Déjà parcouru : 2,4 km/);
  assert.match(plain(sheet), /Reste jusqu’à la nouvelle destination : 5,1 km/);
  assert.match(plain(sheet), /Trajet total : 7,5 km · 1 000 FC par km/);
  assert.match(plain(sheet), /Rien ne change tant que le conducteur n’a pas accepté\./);
  assert.match(plain(sheet), /Estimation valable encore 3:00/);
  assert.equal(f.calls.length, 0);
  const confirm = all(sheet).find(node => node.type === 'Button' && /^Confirmer · 7 500 FC/.test(plain(node)));
  confirm.props.onPress();
  assert.deepEqual(f.calls, [['confirm']]);
  button(sheet, 'Garder ma destination').props.onPress();
  sheet.props.onRequestClose();
  button(sheet, 'Autre lieu').props.onPress();
  assert.deepEqual(f.calls.slice(1), [['closeDraft'], ['closeDraft'], ['openPicker']], 'closing sends nothing');

  f.model.pickerVisible = true;
  assert.equal(all(f.render()).find(node => node.type === 'Modal').props.visible, false, 'never two sheets at once');
  f.model.pickerVisible = false;

  // A changed price is announced, and the new amount is the one on the button.
  f.model.draft = { ...f.model.draft, quote: { ...quote, passengerAmount: 8000, passengerAdjustmentAmount: 3000 }, notice: 'Le prix estimé a changé. Vérifiez le nouveau montant puis confirmez à nouveau.' };
  tree = f.render();
  assert.ok(all(tree).some(node => node.props?.accessibilityRole === 'alert' && /Le prix estimé a changé/.test(plain(node))));
  assert.ok(all(tree).some(node => node.type === 'Button' && /^Confirmer · 8 000 FC/.test(plain(node))));
});

test('an expired, failed or pending estimate cannot be confirmed', () => {
  const f = fixture();
  const confirmable = tree => all(tree).some(node => node.type === 'Button' && /Confirmer/.test(plain(node)));
  f.model.draft = { input: { bookingId: 'b1', destination: 'Marché Gambela' }, quote, notice: null, error: null };
  f.model.now = NOW + 181_000;
  let tree = f.render();
  assert.equal(confirmable(tree), false);
  assert.match(plain(tree), /Estimation expirée/);
  button(tree, 'Recalculer le prix').props.onPress();
  assert.deepEqual(f.calls.at(-1), ['requote']);

  f.model.now = NOW; f.model.draft = { ...f.model.draft, quote: null, error: 'L’estimation n’a pas pu être calculée. La destination et le prix n’ont pas été modifiés.' };
  tree = f.render();
  assert.equal(confirmable(tree), false);
  assert.match(plain(tree), /n’ont pas été modifiés/);
  assert.ok(button(tree, 'Réessayer le calcul'));

  f.model.busy = 'quote'; f.model.draft = { ...f.model.draft, quote, error: null };
  tree = f.render();
  assert.equal(confirmable(tree), false);
  assert.match(plain(tree), /Calcul du nouveau prix/);

  f.model.busy = 'submit';
  tree = f.render();
  const sending = all(tree).find(node => node.type === 'Button' && /Envoi au conducteur/.test(plain(node)));
  assert.equal(sending.props.disabled, true);
  assert.equal(button(tree, 'Garder ma destination'), undefined, 'the sheet is not closed while the request is being sent');
});

test('waiting for the driver shows what was asked, a countdown and a cancellation; then the answer is displayed', () => {
  const f = fixture(); f.model.canRequest = false;
  f.model.view = { kind: 'pending', change, seconds: 125 };
  let tree = f.render();
  assert.match(plain(tree), /en attente du conducteur/);
  assert.match(plain(tree), /Marché Gambela/);
  assert.match(plain(tree), /Nouveau prix : 7 500 FC \(actuel : 5 000 FC\), à régler à l’arrivée\./);
  assert.match(plain(tree), /Réponse attendue avant 2:05\. Rien ne change tant que le conducteur n’a pas accepté\./);
  button(tree, 'Annuler ma demande de changement de destination').props.onPress();
  assert.deepEqual(f.calls, [['cancelRequest']]);
  f.model.busy = 'cancel'; f.model.cancelError = 'La demande n’a pas pu être annulée. Vérifiez son état puis réessayez.';
  tree = f.render();
  assert.equal(button(tree, 'Annuler ma demande de changement de destination').props.disabled, true);
  assert.ok(all(tree).some(node => node.props?.accessibilityRole === 'alert' && /n’a pas pu être annulée/.test(plain(node))));
  f.model.view = { kind: 'pending', change, seconds: 0 };
  assert.match(plain(f.render()), /Délai écoulé\. Vérification de la réponse/);

  f.model.busy = null; f.model.cancelError = null; f.model.canRequest = true;
  f.model.view = { kind: 'result', change, tone: 'warning', title: 'Changement de destination refusé',
    message: 'Motif : Trop loin de mon itinéraire. La destination et le prix initiaux restent inchangés.' };
  tree = f.render();
  assert.match(plain(tree), /Changement de destination refusé/);
  assert.match(plain(tree), /Motif : Trop loin de mon itinéraire/);
  button(tree, 'Compris').props.onPress();
  assert.deepEqual(f.calls.at(-1), ['dismissResult']);
});

test('the passenger ride screen preserves the recovery entry after dropoff, with live data', () => {
  const hooks = hookHarness();
  const destination = { canRequest: true, openPicker() {} };
  const { PassengerNavigationInfoCard } = loader({ ...passengerPanelMocks(destination), react: { ...React, ...hooks.react },
    'react-native': { ...native, useWindowDimensions: () => ({ width: 360, height: 720 }) }, '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/utils/reanimated': { default: { View: 'Animated' }, FadeInUp: { duration: () => ({ delay: () => null }) } },
    '../screen-styles/app/booking/navigate/detail/index': { styles: {} },
    '@/features/ride-recovery/RideRecoveryControl': { RideRecoveryControl: 'Recovery' },
    '@/components/trip/PausedPassengerRideNotice': { PausedPassengerRideNotice: 'Paused' },
    '../request-detail/ChangeRequestDriverButton': { PickupDriverChange: 'ChangeDriver' },
    '@/features/destination-change/PassengerDestinationChange': { PassengerDestinationChange: 'DestinationChange' }, '@/features/ride-waiting/PassengerRideWaiting': { PassengerRideWaitingStatus: 'RideWaitingStatus', PassengerRideWaitingActions: 'RideWaitingActions' },
    '@/hooks/ride-waiting/usePassengerRideWaiting': { usePassengerRideWaiting: params => ({ params }) },
  })('features/passenger-navigation/PassengerNavigationInfoCard.tsx');
  const data = { tripId: 't', trip: { id: 't', status: 'ongoing' }, isTripOngoing: true, insets: { bottom: 24 }, isScreenActive: true, isOnline: true,
    booking: { id: 'b', tripId: 't', status: 'accepted', passengerOrigin: 'Départ', passengerDestination: 'Arrivée', pickedUp: true, pickedUpConfirmedByPassenger: true },
    refetchBooking: () => {}, refetchTrip: () => {} };
  const panel = patch => all(hooks.render(() => PassengerNavigationInfoCard({ data: { ...data, ...patch }, state: {}, presentation: {}, interruption: {},
    tripActions: {} })));
  const mounted = patch => panel(patch).find(node => node.type === 'DestinationChange');
  const tile = patch => panel(patch).find(node => node.type === 'QuickAction' && node.props.option.accessibilityLabel === 'Modifier ma destination')?.props.option;
  const live = mounted({});
  assert.equal(live.props.active, true); assert.equal(live.props.booking.id, 'b'); assert.equal(live.props.bottomInset, 24);
  // One instance of the hook, owned by the panel, feeds the cards and the tile that starts a request.
  assert.equal(live.props.model.params.active, true); assert.equal(live.props.model.params.booking.id, 'b');
  assert.equal(live.props.model.params.refetchBooking, data.refetchBooking); assert.equal(live.props.model.params.refetchTrip, data.refetchTrip);
  assert.equal(tile({}).onPress, destination.openPicker); assert.equal(tile({}).label, 'Destination');
  assert.equal(tile({}).title, 'Changer de destination', 'its full name in the ride details');
  for (const patch of [{ isOnline: false }, { isScreenActive: false }, { offlineBooking: true }, { offlineTrip: true }]) {
    assert.equal(mounted(patch).props.active, false, 'never acts on a booking restored from the offline cache');
    assert.equal(mounted(patch).props.model.params.active, false);
  }
  assert.equal(mounted({ trip: { id: 't', status: 'upcoming' } }), undefined, 'only while the trip is ongoing');
  assert.ok(mounted({ trip: { id: 't', status: 'completed' }, booking: { ...data.booking, status: 'completed' } }), 'can resume the recovery after settling the previous ride');
  assert.equal(tile({ trip: { id: 't', status: 'upcoming' } }), undefined);
  destination.canRequest = false;
  assert.equal(tile({}), undefined, 'hidden when the server would refuse it');
  hooks.unmount();
});
