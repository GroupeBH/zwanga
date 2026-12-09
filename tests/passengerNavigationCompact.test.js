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

test('panel is bounded in normal flow; details reveal the route and cancellation without hiding confirmation', () => {
  const f = fixture(); let tree = f.render();
  assert.equal(flat(tree.props.style).position, 'relative');
  assert.equal(flat(tree.props.style).maxHeight, 640 * 0.44);
  assert.ok(all(tree).some(n => n.type === 'Scroll'));
  assert.equal(all(tree).find(n => n.type === 'Recovery').props.condensed, true);
  assert.doesNotMatch(words(tree), /Point de départ complet|Annuler ma place|Tracking|Détection automatique/);
  let toggle = all(tree).find(n => n.props.accessibilityLabel === 'Détails du trajet');
  assert.equal(toggle.props.accessibilityState.expanded, false);
  assert.ok(flat(toggle.props.style).minHeight >= 44);
  toggle.props.onPress(); tree = f.render();
  assert.equal(flat(tree.props.style).maxHeight, 640 * 0.6);
  assert.match(words(tree), /Point de départ complet/);
  const cancel = all(tree).find(n => n.type === 'Button' && words(n).includes('Annuler ma place'));
  cancel.props.onPress(); assert.deepEqual(f.calls, ['cancel']);
  assert.ok(all(tree).some(n => n.type === 'Recovery'));
  f.props.data.isCancellingBooking = true;
  assert.equal(all(f.render()).find(n => n.type === 'Button' && words(n).includes('Annulation')).props.disabled, true);
  toggle = all(f.render()).find(n => n.props.accessibilityLabel === 'Détails du trajet'); toggle.props.onPress();
  assert.doesNotMatch(words(f.render()), /Point de départ complet/);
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
  assert.equal(flat(tree.props.style).maxHeight, 640 * 0.44);
  waiting.confirming = { note: 'purchase' }; tree = f.render();
  assert.equal(flat(tree.props.style).maxHeight, 640 * 0.6, 'the conditions and both buttons fit without scrolling blind');
  assert.deepEqual(scrolled.at(-1), { y: 180, animated: true });
  waiting.confirming = null; tree = f.render();
  assert.equal(flat(tree.props.style).maxHeight, 640 * 0.44);
  assert.deepEqual(scrolled.at(-1), { y: 0, animated: true });
  f.hooks.unmount();
});

test('before boarding the panel reads: the driver’s status, who is coming and in which vehicle, the confirmation, actions, then the route', () => {
  const f = fixture(); const estimate = { status: 'ready', value: '4 min', detail: '1,2 km' };
  Object.assign(f.props, { pickupEstimate: estimate, onContact: () => f.calls.push('contact'), contactDisabled: false });
  const blocks = tree => all(tree).find(n => n.type === 'Scroll').props.children.flat(Infinity).filter(Boolean)
    .map(n => typeof n.type === 'string' && n.type !== 'View' ? n.type
      : all(n).some(c => c.type === 'Recovery') ? 'Confirmation' : all(n).some(c => c.type === 'Share') ? 'Actions'
      : all(n).some(c => c.props?.accessibilityLabel === 'Détails du trajet') ? 'Summary' : all(n).some(c => c.type === 'Paused') ? 'Urgent' : 'Other');
  let tree = f.render();
  assert.deepEqual(blocks(tree), ['RideSteps', 'PickupEstimate', 'Urgent', 'DriverCard', 'Confirmation', 'Actions', 'Summary', 'PaymentNotice']);
  assert.equal(all(tree).find(n => n.type === 'RideSteps').props.step, 0);
  const headline = all(tree).find(n => n.type === 'PickupEstimate');
  assert.equal(headline.props.headline, true); assert.equal(headline.props.estimate, estimate);
  const driver = all(tree).find(n => n.type === 'DriverCard');
  assert.equal(driver.props.beforeBoarding, true); assert.equal(driver.props.trip, f.props.data.trip);
  driver.props.onContact(); assert.deepEqual(f.calls, ['contact']);
  assert.equal(all(tree).find(n => n.type === 'Recovery').props.subdued, true, 'no main button while the driver is still on the way');
  assert.doesNotMatch(words(tree), /pas encore démarré/);
  f.props.data.booking.driverPickupArrivedAt = '2026-12-05T10:00:00.000Z'; tree = f.render();
  assert.equal(all(tree).find(n => n.type === 'Recovery').props.subdued, false, 'the vehicle is there: boarding becomes the main action');
  // The paid waiting banner says the driver is there: the estimate no longer repeats it.
  f.hooks.unmount();
  const waiting = fixture({ pickup: { startedAt: '2026-12-05T10:00:00.000Z' } });
  waiting.props.pickupEstimate = estimate;
  assert.equal(all(waiting.render()).find(n => n.type === 'PickupEstimate'), undefined);
  assert.equal(all(waiting.render()).find(n => n.type === 'Recovery').props.subdued, false, 'the driver is waiting: boarding is the main action even before the booking is re-read');
  waiting.hooks.unmount();
});

test('onboard the panel reads: time left and destination, what awaits an answer, the confirmation, then equal action tiles', () => {
  const waiting = { canRequest: true, openRequest: () => f.calls.push('stop') };
  const destination = { canRequest: true, openPicker: () => f.calls.push('destination') };
  const f = fixture(waiting, destination);
  Object.assign(f.props.data, { isOnline: true, isScreenActive: true, passengerId: 'p', bookingId: 'b' });
  f.props.data.booking.pickedUp = true;
  f.props.presentation = { ...f.props.presentation, displayedRouteDuration: '12 min', displayedRouteDistance: '5 km', remainingDistanceMeters: 5000 };
  f.props.interruption = { canRequestPassengerInterruption: true, openPassengerInterruptionDialog: () => f.calls.push('leave') };
  f.props.tripActions.handleShareTrip = () => f.calls.push('share');
  let tree = f.render();
  assert.equal(all(tree).find(n => n.type === 'RideSteps').props.step, 1);
  assert.equal(all(tree).find(n => n.type === 'DriverCard'), undefined, 'onboard the driver card moves to the details');
  assert.equal(all(tree).find(n => n.type === 'Recovery').props.subdued, true, 'far from the destination the arrival confirmation stays quiet');
  const tiles = () => all(tree).filter(n => ['Tile', 'Share', 'CoPassengers'].includes(n.type));
  assert.deepEqual(tiles().map(n => n.type === 'Tile' ? n.props.label : n.type), ['Faire un arrêt', 'Changer de destination', 'Descendre ici', 'Share', 'CoPassengers']);
  assert.deepEqual(tiles().filter(n => n.type === 'Tile').map(n => n.props.accessibilityLabel),
    ['Demander un arrêt temporaire', 'Modifier ma destination', 'Je veux descendre ici']);
  assert.deepEqual(tiles().map(n => Boolean(n.props.danger)), [false, false, true, false, false], 'only leaving the ride is marked, and it no longer dominates');
  for (const tile of tiles().slice(0, 3)) tile.props.onPress();
  tiles()[3].props.onShare();
  assert.deepEqual(f.calls, ['stop', 'destination', 'leave', 'share']);
  assert.equal(tiles()[3].props.tile, true); assert.equal(tiles()[4].props.tile, true);
  assert.equal(tiles()[4].props.active, true); assert.equal(tiles()[4].props.blocked, false);
  assert.equal(all(tree).find(n => n.type === 'DestinationChange').props.model.openPicker, destination.openPicker, 'one hook instance feeds the tile and the cards');
  // The stop form replaces its own tile; the other actions stay.
  waiting.confirming = {}; tree = f.render();
  assert.deepEqual(tiles().filter(n => n.type === 'Tile').map(n => n.props.label), ['Changer de destination', 'Descendre ici']);
  waiting.confirming = null;
  // Details bring the driver and vehicle back; another sheet keeps the passenger list closed; nothing is offered once arrived.
  f.props.overlayOpen = true; tree = f.render();
  all(tree).find(n => n.props.accessibilityLabel === 'Détails du trajet').props.onPress(); tree = f.render();
  assert.equal(all(tree).find(n => n.type === 'DriverCard').props.beforeBoarding, false);
  assert.equal(tiles().at(-1).props.blocked, true);
  f.props.data.booking.droppedOff = true; f.props.data.trip = { ...f.props.data.trip, status: 'completed' };
  tree = f.render();
  assert.equal(all(tree).find(n => n.type === 'RideSteps').props.step, 2);
  assert.deepEqual(tiles().map(n => n.type), ['Share', 'CoPassengers']);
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
