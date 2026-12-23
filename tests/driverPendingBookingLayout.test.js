const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

const all = node => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(all) : [node, ...all(node.props?.children), ...all(node.props?.secondaryActions)];
const words = node => typeof node === 'string' ? node : typeof node === 'number' ? String(node) : Array.isArray(node) ? node.map(words).join('') : words(node?.props?.children ?? '');
const flat = style => Object.assign({}, ...(Array.isArray(style) ? style.flat(Infinity) : [style]).filter(Boolean));
const native = { View: 'View', Text: 'Text', TouchableOpacity: 'Button', ScrollView: 'Scroll', ActivityIndicator: 'Spinner',
  StyleSheet: { create: x => x }, useWindowDimensions: () => ({ width: 320, height: 640 }) };
const mocks = { 'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' },
  '@/components/location/LocationAccessBanner': { LocationAccessBanner: 'LocationAccess' },
  '@/features/request-detail/WithdrawRequestDriverButton': { TripDriverWithdrawal: 'DriverWithdrawal' },
  '@/store/api/driverRideActionsApi': { useDriverRideActions: () => undefined },
  '@/features/destination-change/DriverDestinationChangeRequests': { DriverDestinationChangeRequests: 'DestinationChanges' }, '@/features/ride-waiting/DriverRideWaiting': { DriverRideWaiting: 'RideWaiting' },
  '../screen-styles/app/trip/navigate/detail/index': { styles: { floatingButtons: { bottom: 180, gap: 8 } } },
  './navigationPresentation': { formatSeatCount: count => `${count} places`, formatPendingBookingPayment: () => 'Cash' },
  './DriverInterruptionPrompt': { DriverInterruptionPrompt: 'Interruption' },
  './DriverPendingBookingPrompt': { DriverPendingBookingPrompt: 'Pending' },
};
const booking = { id: 'booking-a', tripId: 'trip', passengerId: 'passenger-a', passengerName: 'Titulaire', numberOfSeats: 3, paymentMode: 'cash', status: 'pending' };
function model() {
  return { session: { foundation: {
    data: { insets: { top: 24, bottom: 24, left: 0, right: 0 }, isTripOngoing: true, tripId: 'trip', isScreenActive: true, bookings: [booking] },
    passengers: { activePendingBooking: booking, pendingBookingQueueCount: 2, activePendingBookingPickupLabel: 'Départ lisible',
      activePendingBookingDropoffLabel: 'Destination lisible', passengerMapLocations: [] },
    mapState: { waypoints: [{ id: 'other-passenger' }], isSocketConnected: true },
  } }, presentation: { canToggleRouteSections: true }, passengerPresentation: {}, bookingActions: {} };
}

test('pending booking takes priority over scrolling details without removing confirmation or SOS', () => {
  const hooks = hookHarness();
  const { DriverNavigationTopPanel } = loader({ ...mocks,
    react: { ...React, ...hooks.react },
    './DriverNavigationPassengersBar': { DriverNavigationPassengersBar: 'Passengers' },
    './DriverDropoffReceipts': { DriverDropoffReceipts: 'Receipts' },
    './DriverNearArrivalPaymentNotice': { DriverNearArrivalPaymentNotice: 'PaymentReminder' },
    '@/features/driver-payments/ConfirmCashReceipt': { ConfirmCashReceipt: 'CashReceipt' },
    '@/features/ride-payment/RidePaymentNotice': { RidePaymentNotice: 'PaymentNotice' },
    '@/features/ride-recovery/RideRecoveryControl': { RideRecoveryControl: 'Recovery' },
    '@/features/navigation/NavigationAssistanceButtons': { NavigationAssistanceButtons: 'Assistance' },
  })('features/driver-navigation/DriverNavigationTopPanel.tsx');
  const value = model();
  const assistance = { openContact() {} };
  const tree = hooks.render(() => DriverNavigationTopPanel({ model: value, assistance }));
  assert.ok(all(tree).filter(n => n.type === 'Scroll').every(scroll => !all(scroll).some(n => n.type === 'Passengers')), 'urgent booking actions remain outside the ordinary scroll');
  assert.equal(all(tree).filter(n => n.type === 'Passengers').length, 1);
  assert.equal(all(tree).find(n => n.type === 'Passengers').props.onContact, assistance.openContact);
  assert.equal(all(tree).filter(n => n.type === 'Recovery').length, 1);
  assert.equal(all(tree).filter(n => n.type === 'Assistance').length, 0, 'contacts stay in the fixed dock');
  const frame = flat(tree.props.style);
  const layout = loader()('features/driver-navigation/driverNavigationLayout.ts').getDriverNavigationLayout(640, 24, 24);
  assert.ok(frame.bottom >= layout.controlsBottom + layout.controlsHeight, 'reserve a separate row for map commands');
  assert.ok(640 - frame.bottom - frame.maxHeight >= layout.guidanceTop + layout.guidanceMaxHeight + 24 - 0.01, 'urgent actions never cover directions');
  hooks.unmount();
});

test('pending card targets a single booking and yields to urgent dropoff', () => {
  const { DriverNavigationPassengersBar } = loader(mocks)('features/driver-navigation/DriverNavigationPassengersBar.tsx');
  const value = model(); const foundation = value.session.foundation;
  const accept = () => {}, reject = () => {};
  const props = { foundation, passengerPresentation: {}, onContact() {}, bookingActions: { handleAcceptPendingBooking: accept, handleRejectPendingBooking: reject } };
  let tree = DriverNavigationPassengersBar(props);
  assert.equal(tree.type, 'Pending');
  assert.equal(tree.props.booking, booking);
  assert.equal(tree.props.queuedCount, 2);
  assert.equal(tree.props.onAccept, accept); assert.equal(tree.props.onReject, reject);
  assert.equal(tree.props.onContact, props.onContact);
  foundation.data.isAcceptingBooking = true; foundation.passengers.isProcessingPendingBooking = true;
  tree = DriverNavigationPassengersBar(props);
  assert.equal(tree.props.busy, true); assert.equal(tree.props.accepting, true);
  foundation.passengers.activePassengerInterruptionBooking = { id: 'emergency' };
  assert.equal(DriverNavigationPassengersBar(props).type, 'Interruption');
});

test('pending booking buttons stay outside scrollable copy with flexible labels and 44pt targets', () => {
  const { DriverPendingBookingPrompt } = loader(mocks)('features/driver-navigation/DriverPendingBookingPrompt.tsx');
  const calls = [];
  const props = { booking, queuedCount: 2, pickupLabel: 'Départ lisible', dropoffLabel: 'Destination lisible',
    busy: false, accepting: false, rejecting: false, onAccept: b => calls.push(['accept', b.id]), onReject: b => calls.push(['reject', b.id]),
    onContact: id => calls.push(['contact', id]) };
  const tree = DriverPendingBookingPrompt(props);
  assert.match(words(tree), /Nouvelle réservation.*\+2.*Titulaire.*3 places.*Cash.*Départ lisible.*Destination lisible/);
  const scroll = all(tree).find(n => n.type === 'Scroll');
  assert.ok(scroll, 'only long details may scroll on short screens');
  assert.equal(all(scroll).filter(n => n.type === 'Button').length, 0);
  const buttons = all(tree).filter(n => n.type === 'Button');
  assert.equal(buttons.length, 3);
  for (const button of buttons) {
    assert.ok(flat(button.props.style).minHeight >= 44);
    assert.equal(flat(button.props.style).height, undefined);
    button.props.onPress();
  }
  assert.deepEqual(calls, [['contact', booking.passengerId], ['reject', booking.id], ['accept', booking.id]]);
  const footer = all(tree).find(n => n.props?.children?.includes?.(buttons[1]));
  assert.equal(flat(footer.props.style).flexShrink, 0);
  assert.equal(flat(footer.props.style).flexWrap, 'wrap');
  const busyTree = DriverPendingBookingPrompt({ ...props, busy: true, accepting: true });
  assert.ok(all(busyTree).filter(n => n.type === 'Button').every(n => n.props.disabled));
  assert.equal(all(busyTree).filter(n => n.type === 'Spinner').length, 1);
});

test('map controls use one row for pending booking and preserve their actions and popup touch bounds', () => {
  const hooks = hookHarness(); const calls = [];
  const { DriverNavigationControls } = loader({ ...mocks, react: { ...React, ...hooks.react },
    './navigationBooking': { normalizeDriverLocationObject: x => x, isPassengerOnBoard: () => false },
    './DriverDropoffReceiptsSheet': { DriverDropoffReceiptsSheet: 'ReceiptsSheet' },
    '@/features/navigation/RideModal': { RideModal: 'Modal' },
  })('features/driver-navigation/DriverNavigationControls.tsx');
  const foundation = model().session.foundation;
  const props = { foundation, tripActions: { handlePauseTripFromNavigation: () => calls.push('pause') },
    voice: { toggleVoiceGuidance: () => calls.push('voice') }, passengerPresentation: {}, forceRecalculateRoute: () => calls.push('reroute') };
  const render = () => hooks.render(() => DriverNavigationControls(props));
  let tree = render();
  assert.equal(flat(tree.props.style).flexDirection, 'row');
  const buttons = all(tree).filter(n => n.type === 'Button');
  assert.deepEqual(buttons.map(n => n.props.accessibilityLabel), ['Mettre le trajet en pause', 'Contacter un passager', 'Les arrêts', 'Options de navigation']);
  buttons[0].props.onPress();
  assert.deepEqual(calls, ['pause']);
  render();
  all(render()).find(n => n.props.accessibilityLabel === 'Options de navigation').props.onPress(); tree = render();
  assert.ok(all(tree).find(n => n.props.accessibilityLabel === 'Partager le trajet'));
  const popup = tree.props.children[0]; const popupStyle = flat(popup.props.style); const frame = flat(tree.props.style);
  assert.ok(popupStyle.bottom >= 48);
  assert.ok(frame.minHeight >= popupStyle.maxHeight + popupStyle.bottom);
  assert.ok(frame.width >= popupStyle.width + popupStyle.right);
  foundation.passengers.activePassengerInterruptionBooking = { id: 'urgent' };
  render();
  assert.equal(all(render()).some(n => n.props.testID === 'driver-options-menu'), false, 'urgent drop-off clears an open menu');
  foundation.passengers.activePendingBooking = null;
  assert.equal(flat(render().props.style).flexDirection, 'row', 'controls stay in place after processing the queue');
  hooks.unmount();
});
