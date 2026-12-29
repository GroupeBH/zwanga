const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const { passengerPanelMocks } = require('./helpers/passengerPanelMocks.cjs');
const all = n => !n || typeof n !== 'object' ? [] : Array.isArray(n) ? n.flatMap(all) : [n, ...all(n.props?.children)];
const words = n => typeof n === 'string' ? n : Array.isArray(n) ? n.map(words).join(' ') : n?.props ? words(n.props.children) : '';
const flat = value => Object.assign({}, ...[value].flat(Infinity).filter(Boolean));
const native = { View: 'View', Text: 'Text', ScrollView: 'Scroll', TouchableOpacity: 'Button', ActivityIndicator: 'Spinner',
  StyleSheet: { create: s => s }, useWindowDimensions: () => ({ width: 320, height: 640 }) };

function fixture(waiting = {}, destination = {}) {
  const hooks = hookHarness(), calls = [];
  const Component = loader({ ...passengerPanelMocks(destination), react: { ...React, ...hooks.react }, 'react-native': native,
    '@expo/vector-icons': { Ionicons: 'Icon' }, '@/utils/reanimated': { default: { View: 'Animated' }, FadeInUp: { duration: () => ({ delay: () => null }) } },
    '../screen-styles/app/booking/navigate/detail/index': { styles: { infoCard: { position: 'absolute', padding: 24 } } },
    '@/features/ride-recovery/RideRecoveryControl': { RideRecoveryControl: 'Recovery' },
    '@/components/trip/PausedPassengerRideNotice': { PausedPassengerRideNotice: 'Paused' },
    '../request-detail/ChangeRequestDriverButton': { PickupDriverChange: 'ChangeDriver' },
    './PassengerPickupEstimateBanner': { PassengerPickupEstimateBanner: 'PickupEstimate' },
    '@/features/destination-change/PassengerDestinationChange': { PassengerDestinationChange: 'DestinationChange' }, '@/features/ride-waiting/PassengerRideWaiting': { PassengerRideWaitingStatus: 'RideWaitingStatus', PassengerRideWaitingActions: 'RideWaitingActions' },
    '@/hooks/ride-waiting/usePassengerRideWaiting': { usePassengerRideWaiting: params => ({ params, ...waiting }) },
  })('features/passenger-navigation/PassengerNavigationInfoCard.tsx').PassengerNavigationInfoCard;
  const props = { data: { tripId: 't', trip: { id: 't', status: 'ongoing' },
    booking: { id: 'b', tripId: 't', status: 'accepted', passengerOrigin: 'Point de départ complet', passengerDestination: 'Destination longue', pickedUp: false },
    isTripOngoing: true, insets: { bottom: 24 } }, state: {}, presentation: { canCancelPassengerTrip: true },
    interruption: {}, tripActions: { confirmCancelPassengerTrip: () => calls.push('cancel') } };
  return { props, hooks, calls, render: () => hooks.render(() => Component(props)) };
}

test('early dropoff uses the ride panel scroll area and reserves one action for the fare and reason chosen', () => {
  const f = fixture(); Object.assign(f.props.data, { isScreenActive: true, isOnline: true, isRequestingPassengerInterruption: false });
  f.props.data.booking.pickedUp = true;
  f.props.interruption.exitPreview = { content: React.createElement('Estimate'),
    close: () => f.calls.push('close'), send: () => f.calls.push('request') };
  const tree = f.render();
  const scroll = all(tree).find(n => n.type === 'Scroll');
  assert.ok(all(scroll).some(n => n.type === 'Estimate'));
  assert.equal(all(tree).some(n => n.type === 'RideDetails' || n.type === 'QuickAction'), false);
  const send = all(scroll).find(n => n.type === 'Button' && words(n) === 'Demander l’arrêt');
  assert.equal(send.props.disabled, false);
  send.props.onPress(); assert.deepEqual(f.calls, ['request']);
  f.props.data.isRequestingPassengerInterruption = true;
  assert.equal(all(f.render()).find(n => n.type === 'Button' && words(n) === 'Envoi…').props.disabled, true);
  f.hooks.unmount();
});

test('pending early dropoff exposes one compact withdrawal action, disabled offline or while saving, hidden after arrival', () => {
  const f = fixture();
  Object.assign(f.props.data, { isScreenActive: true, isOnline: true });
  Object.assign(f.props.interruption, { pendingPassengerInterruptionRequest: { id: 'stop', status: 'pending' },
    canCancelPassengerInterruption: true, openCancelPassengerInterruptionDialog: () => f.calls.push('withdraw') });
  const button = () => all(f.render()).find(n => n.props.accessibilityLabel === 'Annuler ma demande d’arrêt');
  assert.ok(flat(button().props.style).minHeight >= 44);
  assert.equal(button().props.disabled, false); button().props.onPress(); assert.deepEqual(f.calls, ['withdraw']);
  f.props.data.isOnline = false; assert.equal(button().props.disabled, true);
  f.props.data.isOnline = true; f.props.interruption.canCancelPassengerInterruption = false;
  f.props.interruption.isCancellingPassengerInterruption = true;
  assert.equal(button().props.disabled, true); assert.equal(button().props.accessibilityState.busy, true);
  f.props.data.booking.droppedOff = true; assert.equal(button(), undefined); f.hooks.unmount();
});

test('completed passenger no longer sees ongoing actions or a not-started badge, even if shared trip continues', () => {
  const f = fixture({ canRequest: true }, { canRequest: true });
  Object.assign(f.props.data.booking, { status: 'completed', pickedUp: true, interruptionFareLocked: true });
  f.props.interruption.canRequestPassengerInterruption = true;
  for (const status of ['ongoing', 'completed']) {
    f.props.data.trip.status = status; const tree = f.render();
    assert.equal(all(tree).find(n => n.type === 'RideSteps').props.step, 2);
    assert.ok(all(tree).find(n => n.type === 'DestinationChange'));
    assert.match(words(tree), /Votre arrêt est confirmé/);
    assert.doesNotMatch(words(tree), /En route vers|pas encore démarré/);
    assert.equal(all(tree).some(n => n.type === 'RideWaitingActions' || n.type === 'RideWaitingStatus' || n.type === 'Tile'), false);
  }
  f.hooks.unmount();
});

const quick = tree => all(tree).filter(n => n.type === 'QuickAction').map(n => n.props.option);
const rows = tree => all(tree).filter(n => n.type === 'OptionRow').map(n => n.props.option);
const details = tree => all(tree).find(n => n.type === 'RideDetails');

test('at rest the panel fits without scrolling; the route and cancellation open in the ride details, the confirmation stays', () => {
  const f = fixture(); let tree = f.render();
  assert.equal(flat(tree.props.style).position, 'relative');
  assert.equal(flat(tree.props.style).maxHeight, 640 * 0.5);
  assert.ok(all(tree).some(n => n.type === 'Scroll'), 'large text or several pending answers can still be scrolled');
  assert.equal(all(tree).find(n => n.type === 'Recovery').props.condensed, true);
  assert.doesNotMatch(words(tree), /Point de départ complet|Annuler ma place|Tracking|Détection automatique/);
  assert.equal(details(tree), undefined, 'the details are not mounted while closed');
  assert.deepEqual(quick(tree).map(o => o.key), ['share', 'details'], 'one row of equal actions, never a stack');
  const more = quick(tree).at(-1);
  assert.equal(more.label, 'Plus'); assert.equal(more.accessibilityLabel, 'Plus d’options et détails du trajet'); assert.equal(more.expanded, false);
  more.onPress(); tree = f.render();
  assert.equal(flat(tree.props.style).maxHeight, 640 * 0.5, 'the details are a sheet: the panel keeps its size');
  assert.equal(quick(tree).at(-1).expanded, true);
  assert.match(words(details(tree)), /Point de départ complet.*Destination longue/);
  assert.equal(all(details(tree)).find(n => n.type === 'PaymentNotice').props.compact, undefined, 'the full payment notice is in the details');
  assert.equal(all(details(tree)).find(n => n.type === 'PaymentNotice').props.warningsOnly, undefined, 'the details always show the payment');
  assert.equal(all(details(tree)).some(n => n.type === 'DriverCard'), false, 'before boarding the driver is already in the panel');
  assert.ok(all(tree).some(n => n.type === 'Recovery'), 'the confirmation never depends on the details');
  const cancel = rows(tree).find(o => o.key === 'cancel');
  assert.equal(cancel.title, 'Annuler ma place'); assert.equal(cancel.danger, true);
  cancel.onPress(); tree = f.render();
  assert.deepEqual(f.calls, ['cancel']); assert.equal(details(tree), undefined, 'the dialog takes the screen, not a sheet behind it');
  f.props.data.isCancellingBooking = true; quick(f.render()).at(-1).onPress();
  const busy = rows(f.render()).find(o => o.key === 'cancel');
  assert.equal(busy.title, 'Annulation…'); assert.equal(busy.disabled, true); assert.equal(busy.busy, true);
  details(f.render()).props.onClose(); assert.equal(details(f.render()), undefined);
  f.hooks.unmount();
});

test('the ride details close when another sheet opens, the screen leaves or the ride moves to its next step', () => {
  const f = fixture();
  const open = () => { quick(f.render()).at(-1).onPress(); assert.ok(details(f.render())); };
  open(); f.props.overlayOpen = true; f.render(); assert.equal(details(f.render()), undefined);
  f.props.overlayOpen = false; f.render(); open();
  f.props.data.isScreenActive = false; f.render(); assert.equal(details(f.render()), undefined);
  f.props.data.isScreenActive = true; f.render(); open();
  f.props.data.booking.pickedUp = true; f.render(); assert.equal(details(f.render()), undefined, 'boarding changes what the details say');
  f.hooks.unmount();
});

test('the stop-request form gets room and is scrolled into view; closing it returns to the ride summary', () => {
  const waiting = {}, f = fixture(waiting), scrolled = [];
  f.props.data.booking.pickedUp = true; f.props.data.isOnline = true; f.props.data.isScreenActive = true;
  let tree = f.render();
  const scroll = () => all(tree).find(n => n.type === 'Scroll');
  const ref = scroll().props.ref;
  ref.current = { scrollTo: target => scrolled.push(target) };
  const actions = all(tree).find(n => n.type === 'View' && all(n.props.children).some(c => c.type === 'RideWaitingActions') && n.props.onLayout);
  assert.equal(all(actions).find(n => n.type === 'RideWaitingActions').props.model, all(tree).find(n => n.type === 'RideWaitingStatus').props.model);
  actions.props.onLayout({ nativeEvent: { layout: { y: 180 } } });
  assert.equal(flat(tree.props.style).maxHeight, 640 * 0.5);
  waiting.confirming = { note: 'purchase' }; tree = f.render();
  assert.equal(flat(tree.props.style).maxHeight, 640 * 0.6, 'the conditions and both buttons fit without scrolling blind');
  assert.deepEqual(scrolled.at(-1), { y: 180, animated: true });
  waiting.confirming = null; tree = f.render();
  assert.equal(flat(tree.props.style).maxHeight, 640 * 0.5);
  assert.deepEqual(scrolled.at(-1), { y: 0, animated: true });
  f.hooks.unmount();
});

test('before boarding the panel reads: the driver’s status, who is coming and in which vehicle, the confirmation, one row of actions, the payment line', () => {
  const f = fixture(); const estimate = { status: 'ready', value: '4 min', detail: '1,2 km' };
  Object.assign(f.props, { pickupEstimate: estimate, onContact: () => f.calls.push('contact'), contactDisabled: false });
  const blocks = tree => all(tree).find(n => n.type === 'Scroll').props.children.flat(Infinity).filter(Boolean)
    .map(n => typeof n.type === 'string' && n.type !== 'View' ? n.type
      : all(n).some(c => c.type === 'Recovery') ? 'Confirmation' : all(n).some(c => c.type === 'QuickAction') ? 'Actions'
      : all(n).some(c => c.props?.accessibilityLabel === 'Détails du trajet') ? 'Summary' : all(n).some(c => c.type === 'Paused') ? 'Urgent' : 'Other');
  let tree = f.render();
  assert.deepEqual(blocks(tree), ['RideSteps', 'PickupEstimate', 'Urgent', 'DriverCard', 'Confirmation', 'Actions', 'PaymentNotice'],
    'the destination waits in the details until the passenger is onboard');
  assert.equal(all(tree).find(n => n.type === 'RideSteps').props.step, 0);
  assert.equal(all(tree).find(n => n.type === 'PaymentNotice').props.compact, true, 'one line at rest; a warning keeps its detail');
  assert.equal(all(tree).find(n => n.type === 'PaymentNotice').props.warningsOnly, true, 'before boarding only a payment problem takes room');
  const headline = all(tree).find(n => n.type === 'PickupEstimate');
  assert.equal(headline.props.headline, true); assert.equal(headline.props.estimate, estimate);
  const driver = all(tree).find(n => n.type === 'DriverCard');
  assert.equal(driver.props.beforeBoarding, true); assert.equal(driver.props.trip, f.props.data.trip);
  driver.props.onContact(); assert.deepEqual(f.calls, ['contact']);
  assert.equal(all(tree).find(n => n.type === 'Recovery').props.subdued, true, 'no main button while the driver is still on the way');
  assert.doesNotMatch(words(tree), /pas encore démarré/);
  f.props.data.booking.driverPickupArrivedAt = '2026-12-05T10:00:00.000Z'; tree = f.render();
  assert.equal(all(tree).find(n => n.type === 'Recovery').props.subdued, false, 'the vehicle is there: boarding becomes the main action');
  // A request-based ride keeps the driver change, now one compact button under the actions.
  f.props.data.trip = { ...f.props.data.trip, tripRequestId: 'request' }; tree = f.render();
  const change = all(tree).find(n => n.type === 'ChangeDriver');
  assert.equal(change.props.compact, true); assert.equal(change.props.requestId, 'request');
  assert.ok(all(all(tree).find(n => n.type === 'View' && n.props.onLayout)).includes(change), 'among the actions, below the ride status');
  // The paid waiting banner says the driver is there: the estimate no longer repeats it.
  f.hooks.unmount();
  const waiting = fixture({ pickup: { startedAt: '2026-12-05T10:00:00.000Z' } });
  waiting.props.pickupEstimate = estimate;
  assert.equal(all(waiting.render()).find(n => n.type === 'PickupEstimate'), undefined);
  assert.equal(all(waiting.render()).find(n => n.type === 'Recovery').props.subdued, false, 'the driver is waiting: boarding is the main action even before the booking is re-read');
  waiting.hooks.unmount();
});

test('onboard: time left and destination, what awaits an answer, the confirmation, then three actions and « Plus »; nothing is lost', () => {
  const waiting = { canRequest: true, confirmRequest: () => f.calls.push('stop'), openRequest: () => f.calls.push('editor') };
  const destination = { canRequest: true, openPicker: () => f.calls.push('destination') };
  const f = fixture(waiting, destination);
  Object.assign(f.props.data, { isOnline: true, isScreenActive: true, passengerId: 'p', bookingId: 'b' });
  Object.assign(f.props.data.trip, { driverId: 'd' });
  Object.assign(f.props.data.booking, { pickedUp: true, passengerId: 'p' });
  f.props.presentation = { ...f.props.presentation, displayedRouteDuration: '12 min', displayedRouteDistance: '5 km', remainingDistanceMeters: 5000, isRoadRouteAvailable: true };
  f.props.interruption = { canRequestPassengerInterruption: true, openPassengerExit: () => f.calls.push('leave') };
  f.props.tripActions.handleShareTrip = () => f.calls.push('share');
  f.props.onContact = () => f.calls.push('contact');
  let tree = f.render();
  assert.equal(all(tree).find(n => n.type === 'RideSteps').props.step, 1);
  assert.doesNotMatch(words(tree), /En route vers/, 'the header and the steps already say it');
  assert.match(words(tree), /Environ 12 min.*5 km\s+restants\s+Destination Destination longue/);
  assert.doesNotMatch(words(tree), /Itinéraire indisponible/);
  assert.equal(all(tree).find(n => n.type === 'DriverCard'), undefined, 'onboard the driver card moves to the details');
  assert.equal(all(tree).find(n => n.type === 'PaymentNotice').props.warningsOnly, false, 'onboard the expected payment line is always shown');
  assert.equal(all(tree).find(n => n.type === 'Recovery').props.subdued, true, 'far from the destination the arrival confirmation stays quiet');
  assert.deepEqual(quick(tree).map(o => o.label), ['Arrêt', 'Destination', 'Descendre', 'Plus']);
  assert.deepEqual(quick(tree).map(o => o.accessibilityLabel),
    ['Demander un arrêt temporaire', 'Modifier ma destination', 'Je veux descendre ici', 'Plus d’options et détails du trajet']);
  assert.deepEqual(quick(tree).map(o => Boolean(o.danger)), [false, false, true, false], 'only leaving the ride is marked, with the same size as its neighbours');
  assert.ok(quick(tree).every(o => o.description.length > 20), 'each action says what it does to a screen reader');
  for (const option of quick(tree).slice(0, 3)) option.onPress();
  assert.deepEqual(f.calls, ['stop', 'destination', 'leave']);
  assert.equal(all(tree).find(n => n.type === 'DestinationChange').props.model.openPicker, destination.openPicker, 'one hook instance feeds the action and the cards');
  // The destination row and « Plus » open the same details, with the actions that did not fit in the row.
  all(tree).find(n => n.props.accessibilityLabel === 'Détails du trajet').props.onPress(); tree = f.render();
  assert.equal(all(tree).find(n => n.props.accessibilityLabel === 'Détails du trajet').props.accessibilityState.expanded, true);
  assert.deepEqual(rows(tree).map(o => o.title), ['Partager mon trajet', 'Autres passagers', 'Annuler ma place']);
  assert.equal(all(details(tree)).find(n => n.type === 'DriverCard').props.beforeBoarding, false);
  assert.match(words(details(tree)), /La détection automatique reste active/);
  all(details(tree)).find(n => n.type === 'DriverCard').props.onContact(); tree = f.render();
  assert.equal(f.calls.at(-1), 'contact'); assert.equal(details(tree), undefined, 'the contact sheet is not hidden behind the details');
  quick(tree).at(-1).onPress(); rows(f.render()).find(o => o.key === 'share').onPress(); tree = f.render();
  assert.equal(f.calls.at(-1), 'share'); assert.equal(details(tree), undefined);
  // The passenger list is owned by the panel, opened from the details, and closed by it like before.
  let list = all(tree).find(n => n.type === 'CoPassengers');
  assert.equal(list.props.open, false); assert.equal(list.props.active, true); assert.equal(list.props.blocked, false);
  quick(tree).at(-1).onPress(); rows(f.render()).find(o => o.key === 'passengers').onPress(); tree = f.render();
  list = all(tree).find(n => n.type === 'CoPassengers');
  assert.equal(details(tree), undefined); assert.equal(list.props.open, true);
  list.props.onOpenChange(false); assert.equal(all(f.render()).find(n => n.type === 'CoPassengers').props.open, false);
  // The stop form replaces its own action; the others move up into the row.
  waiting.confirming = {}; tree = f.render();
  assert.deepEqual(quick(tree).map(o => o.key), ['destination', 'leave', 'share', 'details']);
  waiting.confirming = null;
  // Another sheet keeps the passenger list closed; nothing that changes the ride is offered once arrived.
  f.props.overlayOpen = true; tree = f.render();
  assert.equal(all(tree).find(n => n.type === 'CoPassengers').props.blocked, true);
  f.props.overlayOpen = false;
  f.props.data.booking.droppedOff = true; f.props.data.trip = { ...f.props.data.trip, status: 'completed' };
  tree = f.render();
  assert.equal(all(tree).find(n => n.type === 'RideSteps').props.step, 2);
  assert.deepEqual(quick(tree).map(o => o.key), ['share', 'passengers', 'details']);
  f.hooks.unmount();
});

test('driver interruption response and paused-ride recovery do not depend on expanded details', () => {
  const f = fixture(); f.props.interruption = { pendingDriverInterruptionRequest: { reason: 'other' },
    canRespondToDriverInterruption: true, handleConfirmDriverInterruption: () => f.calls.push('confirm'), handleRejectDriverInterruption: () => f.calls.push('reject') };
  let tree = f.render();
  assert.match(words(tree), /Le conducteur veut arrêter/);
  all(tree).find(n => n.type === 'Button' && words(n).trim() === 'Confirmer').props.onPress();
  all(tree).find(n => n.type === 'Button' && words(n).trim() === 'Refuser').props.onPress();
  assert.deepEqual(f.calls, ['confirm', 'reject']);
  f.props.data.trip = { ...f.props.data.trip, status: 'upcoming', interruptionRequest: { status: 'confirmed' } };
  tree = f.render(); assert.ok(all(tree).some(n => n.type === 'Paused')); assert.match(words(tree), /en pause/);
  f.hooks.unmount();
});

test('map tools keep three primary controls and expose centering/refresh only on demand', () => {
  const hooks = hookHarness(), calls = [];
  const Component = loader({ react: { ...React, ...hooks.react }, 'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' } })('features/passenger-navigation/PassengerMapControls.tsx').PassengerMapControls;
  const model = { data: { insets: { right: 0, bottom: 34 } }, presentation: { canCenterOnPassenger: true },
    state: { isMapExpanded: false, driverLocation: null, isLoadingRoute: false, routeFetchedRef: { current: true }, lastRouteFetchRef: { current: 10 },
      setIsMapExpanded: fn => { model.state.isMapExpanded = fn(model.state.isMapExpanded); } },
    camera: { fitToRoute: () => calls.push('fit'), centerOnDriver: () => calls.push('driver'), centerOnPassenger: () => calls.push('me') },
    route: { fetchRoute: () => calls.push('refresh') } };
  const render = () => hooks.render(() => Component({ model }));
  const button = label => all(render()).find(n => n.props.accessibilityLabel === label);
  assert.equal(all(render()).filter(n => n.type === 'Button').length, 3);
  button('Voir tout l’itinéraire').props.onPress(); button('Agrandir la carte').props.onPress();
  assert.equal(flat(render().props.style).bottom, 34);
  button('Outils de la carte').props.onPress();
  assert.equal(button('Centrer sur le conducteur').props.disabled, true);
  button('Centrer sur ma position').props.onPress(); button('Actualiser l’itinéraire').props.onPress();
  assert.equal(model.state.routeFetchedRef.current, false); assert.equal(model.state.lastRouteFetchRef.current, 0);
  assert.deepEqual(calls, ['fit', 'me', 'refresh']);
  model.state.isLoadingRoute = true; assert.equal(button('Actualiser l’itinéraire').props.disabled, true);
  button('Outils de la carte').props.onPress(); assert.equal(all(render()).filter(n => n.type === 'Button').length, 3);
  hooks.unmount();
});

test('the ride details are an in-app sheet below decisions, payment and SOS, bounded on a short screen and easy to close', () => {
  const hooks = hookHarness(); let closed = 0;
  const { PassengerRideOptionsSheet } = loader({ react: { ...React, ...hooks.react },
    'react-native': { ...native, StyleSheet: { create: s => s, hairlineWidth: 1, absoluteFill: {} } },
    'react-native-safe-area-context': { SafeAreaView: 'SafeArea' }, '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/features/navigation/RideModal': { RideModal: 'RideModal' } })('features/passenger-navigation/PassengerRideOptionsSheet.tsx');
  const { RIDE_OVERLAY_PRIORITY: priority } = loader()('features/navigation/rideOverlayStore.ts');
  const tree = hooks.render(() => PassengerRideOptionsSheet({ onClose: () => { closed++; }, children: 'Contenu du trajet' }));
  assert.equal(tree.type, 'RideModal'); assert.equal(tree.props.inApp, true); assert.equal(tree.props.visible, true);
  assert.equal(tree.props.priority, priority.information);
  assert.ok(tree.props.priority < priority.confirmation && tree.props.priority < priority.payment && tree.props.priority < priority.sos);
  assert.match(words(tree), /Mon trajet.*Contenu du trajet/);
  const sheet = all(tree).find(n => n.type === 'SafeArea');
  assert.equal(flat(sheet.props.style).maxHeight, 640 * 0.82); assert.deepEqual(sheet.props.edges, ['bottom', 'left', 'right']);
  assert.equal(flat(all(tree).find(n => n.type === 'Scroll').props.style).flexShrink, 1, 'long content scrolls inside the sheet');
  const closes = all(tree).filter(n => n.props.accessibilityLabel === 'Fermer les détails du trajet');
  assert.equal(closes.length, 2, 'the backdrop and a visible button');
  assert.ok(flat(closes.at(-1).props.style).width >= 44);
  for (const close of closes) close.props.onPress();
  tree.props.onRequestClose(); assert.equal(closed, 3, 'Android back closes it too');
  hooks.unmount();
});
