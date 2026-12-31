const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

const all = node => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(all) : [node, ...all(node.props?.children), ...all(node.props?.secondaryActions)];
const words = node => typeof node === 'string' ? node : Array.isArray(node) ? node.map(words).join('') : node?.props ? words(node.props.children) : '';
const flatStyle = style => Object.assign({}, ...(Array.isArray(style) ? style.flat(Infinity) : [style]).filter(Boolean));
const native = { View: 'View', Text: 'Text', ScrollView: 'ScrollView', TouchableOpacity: 'Button', ActivityIndicator: 'Spinner',
  StyleSheet: { create: value => value }, useWindowDimensions: () => ({ width: 320, height: 700 }) };
const insets = { top: 47, bottom: 34, left: 0, right: 0 };
const assistance = { enabled: true, contactCount: 2, panel: null, isOpen: false, openContacts() {}, openContact() {}, openSos() {} };
const defaults = { 'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' },
  '@/features/ride-payment/RidePaymentNotice': { RidePaymentNotice: 'PaymentNotice' },
  './PassengerCoPassengersAccess': { PassengerCoPassengersAccess: 'CoPassengersAccess' },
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
  '@/features/navigation/NavigationAssistanceButtons': { NavigationAssistanceButtons: 'AssistanceButtons' } };

function driverModel() {
  const foundation = {
    data: { insets, trip: { id: 'trip' }, tripId: 'trip', bookings: [{ id: 'booking' }], isTripOngoing: true,
      tripArrivalCoordinate: { latitude: -4.4, longitude: 15.3 }, isScreenActive: true },
    mapState: { waypoints: [], steps: [], currentStepIndex: 0, routeSectionFocus: 'next', isSocketConnected: true,
      currentLocation: { coords: { latitude: -4.3, longitude: 15.2, accuracy: 10 }, timestamp: 123 } },
    passengers: { passengerMapLocations: [] }, refs: { currentLocationRef: { current: null }, isExitingRef: { current: false } },
    focusMapOnCoordinates() {}, exitActions: {},
  };
  return { session: { foundation }, presentation: { hasValidTripCoordinates: true, canToggleRouteSections: true,
    displayedDurationText: '37 min', displayedDistanceText: '12,6 km', displayedEtaText: '06:50' },
    passengerPresentation: {}, bookingActions: {}, tripActions: {}, interruptionActions: {}, pickupActions: {}, voice: {},
    routeFormatting: { getManeuverIcon: () => 'navigate' }, handleExitNavigation() {}, forceRecalculateRoute() {} };
}

test('driver bottom dock reserves safe-area space and keeps confirmation separate from guidance', () => {
  const hooks = hookHarness();
  const { DriverNavigationTopPanel } = loader({ ...defaults,
    react: { ...React, ...hooks.react },
    '@/features/ride-recovery/RideRecoveryControl': { RideRecoveryControl: 'Recovery' },
    './DriverNavigationPassengersBar': { DriverNavigationPassengersBar: 'Passengers' },
  })('features/driver-navigation/DriverNavigationTopPanel.tsx');
  const model = driverModel();
  model.session.foundation.mapState.currentWaypointIndex = 0;
  model.session.foundation.mapState.waypoints = [{ booking: { id: 'next-passenger' }, type: 'pickup', completed: false }];
  const render = (nextAssistance = assistance) => hooks.render(() => DriverNavigationTopPanel({ model, assistance: nextAssistance }));
  const tree = render();
  assert.equal(flatStyle(tree.props.style).top, undefined);
  assert.ok(flatStyle(tree.props.style).bottom > insets.bottom + 56);
  assert.doesNotMatch(words(tree), /37 min|12,6 km/, 'route metrics belong to the top guidance strip');
  const recovery = all(tree).find(node => node.type === 'Recovery');
  assert.equal(recovery.props.bookings, model.session.foundation.data.bookings);
  assert.equal(recovery.props.actor, 'driver'); assert.equal(recovery.props.compact, undefined);
  assert.equal(recovery.props.condensed, true);
  assert.equal(recovery.props.preferredBookingId, 'next-passenger');
  assert.equal(recovery.props.preferredStage, 'pickup');
  assert.equal(recovery.props.fix.recordedAt, 123); assert.equal(recovery.props.fix.accuracy, 10);
  const confirmation = all(tree).find(node => node.props?.children === recovery);
  const confirmationStyle = flatStyle(confirmation.props.style);
  assert.equal(confirmationStyle.flexShrink, 0);
  assert.equal(recovery.props.driverNavigation, true);
  assert.equal(confirmationStyle.height, undefined, 'allow confirmation and its hint to wrap with larger text');
  assert.equal(all(tree).some(node => node.type === 'AssistanceButtons'), false, 'contacts stay in the dock and SOS in the header');
  const contacted = [];
  model.session.foundation.mapState.waypoints[0].booking.passengerId = 'next-holder';
  const withRow = all(render({ ...assistance, openContact: id => contacted.push(id) }));
  assert.equal(withRow.find(n => n.type === 'Recovery').props.secondaryActions, undefined,
    'the passenger row carries the call button of the passenger it names: no second « Contacter » under the confirmation');
  assert.equal(withRow.some(n => n.type === 'AssistanceButtons'), false);
  const row = withRow.find(n => n.type === 'Passengers');
  assert.equal(row.props.compact, true); assert.equal(row.props.contactDisabled, false);
  row.props.onContact('next-holder');
  assert.deepEqual(contacted, ['next-holder']);
  assert.equal(all(render({ ...assistance, enabled: false })).find(n => n.type === 'Passengers').props.contactDisabled, true);
  model.session.foundation.passengers.activePendingBooking = { id: 'new-request' };
  const incoming = all(render()).find(n => n.type === 'Recovery');
  assert.equal(incoming.props.driverOverviewOnly, true);
  assert.equal(incoming.props.secondaryActions, undefined);
  model.session.foundation.passengers.activePendingBooking = undefined;
  const scroll = all(tree).find(node => node.type === 'ScrollView');
  assert.equal(all(scroll).find(node => node.type === 'Recovery'), recovery, 'ordinary confirmations stay reachable by scrolling at large text sizes');
  assert.equal(all(tree).find(node => node.type === 'DropoffReceipts'), undefined, 'in-progress gains stay in Options');
  assert.equal(flatStyle(scroll.props.style).flexGrow, 0); assert.equal(flatStyle(scroll.props.style).flexShrink, 1);
  assert.equal(flatStyle(scroll.props.style).minHeight, 0, 'allow the bounded action region to shrink on small screens');
  assert.ok(flatStyle(tree.props.style).maxHeight <= 340, 'the ordinary top panel leaves map space');
  model.session.foundation.mapState.waypoints[0].completed = true;
  const completedStop = all(render()).find(node => node.type === 'Recovery');
  assert.equal(completedStop.props.preferredBookingId, undefined);
  assert.equal(completedStop.props.preferredStage, undefined);
  model.session.foundation.data.trip.status = 'completed';
  model.session.foundation.data.isTripOngoing = false;
  const receipts = all(render()).find(node => node.type === 'DropoffReceipts');
  assert.equal(receipts.props.bookings, model.session.foundation.data.bookings);
  assert.equal(receipts.props.active, true);
  model.session.foundation.data.offlineTrip = true;
  assert.equal(all(render()).find(node => node.type === 'Recovery'), undefined);
  hooks.unmount();
});

test('driver header retains passenger actions without permanent route selection buttons', () => {
  const hooks = hookHarness();
  const load = loader({ ...defaults, react: { ...React, ...hooks.react }, '@/features/ride-recovery/RideRecoveryControl': { RideRecoveryControl: 'Recovery' },
    './DriverNavigationPassengersBar': { DriverNavigationPassengersBar: 'Passengers' } });
  const { DriverNavigationTopPanel } = load('features/driver-navigation/DriverNavigationTopPanel.tsx');
  const model = driverModel();
  model.session.foundation.mapState.waypoints = [{ id: 'waypoint' }];
  const tree = hooks.render(() => DriverNavigationTopPanel({ model, assistance }));
  assert.equal(all(tree).filter(node => node.type === 'Button' && ['Prochain arrêt', 'Reste du trajet'].includes(words(node))).length, 0);
  const passengers = all(tree).find(node => node.type === 'Passengers');
  assert.equal(passengers.props.foundation, model.session.foundation); assert.equal(passengers.props.bookingActions, model.bookingActions);
  const { styles } = load('features/screen-styles/app/trip/navigate/detail/passengerLocationMarker.styles.ts');
  assert.equal(styles.passengersBar.position, undefined); assert.equal(styles.passengersBar.top, undefined);
  hooks.unmount();
});

test('passenger header contact/SOS stays available with the expanded map and uses measured layout', () => {
  const { PassengerNavigationHeader } = loader(defaults)('features/passenger-navigation/PassengerNavigationHeader.tsx');
  const calls = [];
  const model = { data: { insets, trip: { driverName: 'Conducteur' } }, presentation: { tripStatus: 'in_transit' },
    state: { isMapExpanded: true, isSocketConnected: true, onHeaderLayout() {}, navigateBackSafely: () => calls.push('back') },
    tripActions: { handleShareTrip: () => calls.push('share') } };
  const tree = PassengerNavigationHeader({ model, assistance });
  assert.equal(tree.props.onLayout, model.state.onHeaderLayout);
  assert.equal(flatStyle(tree.props.style).paddingTop, 55);
  assert.equal(words(tree), 'En routeConnecté', 'one row: the driver, vehicle, payment and sharing live in the panel');
  assert.equal(all(tree).find(node => node.props?.accessibilityRole === 'header').type, 'Text');
  const buttons = all(tree).find(node => node.type === 'AssistanceButtons');
  assert.equal(buttons.props.role, 'passenger'); assert.equal(buttons.props.onContact, assistance.openContacts);
  assert.equal(buttons.props.onSos, assistance.openSos);
  assert.equal(buttons.props.iconOnly, true); assert.equal(buttons.props.inline, true);
  all(tree).filter(node => node.type === 'Button').forEach(button => button.props.onPress());
  assert.equal(all(tree).some(node => ['ShareAction', 'PaymentNotice', 'CoPassengersAccess'].includes(node.type)), false);
  assert.deepEqual(calls, ['back']);
  model.locationSharing = { gpsSignalLost: true };
  assert.equal(words(PassengerNavigationHeader({ model, assistance })), 'En routeVotre GPS en attente');
  model.data.offlineTrip = true;
  assert.equal(words(PassengerNavigationHeader({ model, assistance })), 'En routeHors connexion', 'never « Connecté » on a cached ride');
});

test('passenger map top offset follows actual header height, including larger text and orientation changes', () => {
  const hooks = hookHarness();
  const { usePassengerNavigationState } = loader({
    react: hooks.react, 'react-native': { BackHandler: { addEventListener: () => ({ remove() {} }) } },
    '../../features/passenger-navigation/navigationModel': { IS_ANDROID: false },
    '@/hooks/navigation/useNavigationMapLifecycle': { useNavigationMapLifecycle: () => ({}) },
    '@/hooks/navigation/useNavigationRequestGuard': { useNavigationRequestGuard: () => ({}) },
    '@/hooks/navigation/useNavigationMarkerRefresh': { useNavigationMarkerRefresh: () => ({}) },
    '@/store/api/googleMapsApi': { useGetDirectionsMutation: () => [() => {}] },
    '@/utils/navigationSpeech': { NavigationSpeech: { stop() {} } },
  })('hooks/passenger-navigation/usePassengerNavigationState.ts');
  const render = () => hooks.render(() => usePassengerNavigationState({ bookingId: 'b', isScreenActive: true, isTripOngoing: true, insets, router: {}, isFocused: false }));
  let state = render(); assert.equal(state.mapTopOffset, 187);
  const onHeaderLayout = state.onHeaderLayout;
  onHeaderLayout({ nativeEvent: { layout: { height: 208.3 } } }); state = render(); assert.equal(state.mapTopOffset, 209);
  assert.equal(state.onHeaderLayout, onHeaderLayout);
  onHeaderLayout({ nativeEvent: { layout: { height: 0 } } }); assert.equal(render().mapTopOffset, 209);
  onHeaderLayout({ nativeEvent: { layout: { height: 160 } } }); assert.equal(render().mapTopOffset, 160);
  hooks.unmount();
});

test('driver dock prioritizes a confirmed pause or stop request, contact and passenger steps', () => {
  const hooks = hookHarness(); const calls = [];
  const { DriverNavigationControls } = loader({ ...defaults, react: { ...React, ...hooks.react },
    '../screen-styles/app/trip/navigate/detail/index': { styles: {} },
    './navigationBooking': { normalizeDriverLocationObject: value => value, isPassengerOnBoard: b => b.pickedUp && !b.droppedOff },
  })('features/driver-navigation/DriverNavigationControls.tsx');
  const foundation = driverModel().session.foundation;
  foundation.passengers.passengerMapLocations = [{}];
  foundation.mapState.setPassengersPanelVisible = value => calls.push(['stops', value]);
  foundation.focusMapOnCoordinates = (...args) => calls.push(args);
  const props = { foundation, contactsEnabled: true, onContacts: () => calls.push('contacts'), forceRecalculateRoute: () => calls.push('recalculate'), voice: { toggleVoiceGuidance: () => calls.push('voice') },
    tripActions: { handleEditTripFromNavigation: () => calls.push('edit'), handlePauseTripFromNavigation: () => calls.push('pause'), handleShareTrip: async () => calls.push('share') },
    passengerPresentation: { passengerStats: { inVehicle: 0 }, fitVehicleAndPassengers: () => calls.push('passengers') } };
  let tree; const render = () => { tree = hooks.render(() => DriverNavigationControls(props)); };
  const button = label => all(tree).find(node => node.type === 'Button' && node.props.accessibilityLabel === label);
  const open = () => { (button('Options de navigation') ?? button('Fermer les options')).props.onPress(); render(); };
  props.onDockHeight = height => { props.dockHeight = height; };
  render();
  const dock = all(tree).find(node => node.props?.onLayout);
  for (const height of [72.4, 0, NaN]) dock.props.onLayout({ nativeEvent: { layout: { height } } });
  assert.equal(props.dockHeight, 73, 'ignore zero or invalid intermediate measurements');
  const directButtons = all(tree).filter(node => node.type === 'Button');
  assert.deepEqual(directButtons.map(node => node.props.accessibilityLabel), ['Mettre le trajet en pause', 'Contacter un passager', 'Les arrêts', 'Options de navigation']);
  assert.match(words(tree), /Pause.*Contact.*Étapes.*Plus/);
  assert.equal(button('Demander un arrêt anticipé'), undefined);
  assert.equal(button('Partager le trajet'), undefined);
  const directStyles = directButtons.map(button => flatStyle(button.props.style));
  assert.ok(directStyles.every(style => style.width >= 44 && style.minHeight >= 44));
  assert.equal(new Set(directStyles.map(style => style.width)).size, 1, 'four equal targets, found without looking twice');
  assert.equal(directStyles.reduce((sum, style) => sum + style.width, 0) + 3 * 8, flatStyle(tree.props.style).width);
  assert.ok(flatStyle(tree.props.style).width + flatStyle(tree.props.style).right <= 320 - 12);
  assert.equal(button('Ma position'), undefined);
  assert.equal(button('Actualiser la route'), undefined);
  button('Contacter un passager').props.onPress(); assert.equal(calls.pop(), 'contacts');
  props.contactsEnabled = false; render();
  assert.equal(button('Contacter un passager').props.disabled, true);
  button('Contacter un passager').props.onPress(); assert.equal(calls.length, 0);
  props.contactsEnabled = true; render(); open();
  assert.equal(button('Son du guidage').props.accessibilityRole, 'switch');
  assert.equal(button('Son du guidage').props.accessibilityState.checked, false);
  assert.match(button('Son du guidage').props.accessibilityHint, /Réactive/);
  button('Mettre le trajet en pause').props.onPress(); render();
  assert.equal(calls.pop(), 'pause', 'stop still uses the existing confirmation handler');
  open(); button('Partager le trajet').props.onPress(); render();
  assert.equal(calls.pop(), 'share', 'sharing still uses the trip sharing handler');
  open(); button('Son du guidage').props.onPress(); render();
  assert.equal(button('Fermer les options'), undefined, 'a direct command closes the options first');
  open(); button('Ma position').props.onPress(); render();
  assert.equal(calls[0], 'voice');
  assert.deepEqual(calls[1][0], [{ latitude: -4.3, longitude: 15.2 }]);
  assert.equal(calls[1][1].logContext, 'recenter-driver');
  foundation.mapState.isVoiceGuidanceEnabled = true; render(); open();
  assert.equal(button('Son du guidage').props.accessibilityState.checked, true);
  assert.match(words(button('Son du guidage')), /Activé/);
  assert.match(button('Son du guidage').props.accessibilityHint, /Coupe/);
  open();
  for (const [label, result] of [['Modifier le trajet', 'edit'],
    ['Passagers sur la carte', 'passengers'], ['Actualiser la route', 'recalculate']]) {
    open(); button(label).props.onPress(); render();
    assert.equal(calls.at(-1), result); assert.equal(button(label), undefined);
  }
  button('Les arrêts').props.onPress(); render(); assert.deepEqual(calls.at(-1), ['stops', true]);
  assert.equal(button('Les arrêts').props.accessibilityValue, undefined, 'no counter once every stop is done');
  foundation.mapState.waypoints = [{ completed: true }, { completed: false }, { completed: false }]; render();
  assert.deepEqual(button('Les arrêts').props.accessibilityValue, { text: '2 restants' });
  assert.ok(all(button('Les arrêts')).some(node => node.type === 'Text' && node.props.children === 2), 'the count is seen on the button');
  foundation.mapState.waypoints = [];
  // Stopping is always outside the scrollable options.
  open();
  const menu = all(tree).find(node => node.props?.testID === 'driver-options-menu');
  assert.deepEqual(all(menu).filter(node => node.type === 'Button').map(node => node.props.accessibilityLabel),
    ['Ma position', 'Son du guidage', 'Partager le trajet', 'Actualiser la route', 'Modifier le trajet', 'Passagers sur la carte']);
  assert.equal(all(menu).some(n => n.props.accessibilityLabel === 'Mettre le trajet en pause'), false);
  const { getDriverNavigationLayout } = loader({})('features/driver-navigation/driverNavigationLayout.ts');
  const layout = getDriverNavigationLayout(700, insets.top, insets.bottom);
  const menuStyle = flatStyle(menu.props.style);
  assert.equal(menuStyle.bottom, props.dockHeight + 8, 'the menu clears the measured row');
  assert.equal(menuStyle.bottom + flatStyle(tree.props.style).bottom + menuStyle.maxHeight + 8,
    700 - layout.guidanceTop - layout.guidanceMaxHeight, 'the open menu ends below the next turn');
  button('Fermer les options').props.onPress(); render();
  foundation.data.bookings[0].pickedUp = true;
  render(); assert.equal(button('Mettre le trajet en pause'), undefined);
  button('Demander un arrêt anticipé').props.onPress(); render(); assert.equal(calls.at(-1), 'pause');
  foundation.passengers.activeDriverInterruptionRequest = { id: 'request' };
  render(); assert.equal(words(button('Voir la demande d’arrêt')), 'Suivi'); open();
  foundation.data.isCreatingTripShareLink = true; foundation.mapState.isLoadingRoute = true;
  foundation.data.isRequestingDriverInterruption = true;
  render();
  const popup = tree.props.children[0], popupStyle = flatStyle(popup.props.style), frame = flatStyle(tree.props.style);
  assert.ok(frame.width >= popupStyle.width + popupStyle.right);
  assert.ok(frame.minHeight >= popupStyle.maxHeight + popupStyle.bottom);
  for (const label of ['Partager le trajet', 'Actualiser la route', 'Voir la demande d’arrêt']) {
    assert.equal(button(label).props.disabled, true);
    const count = calls.length; button(label).props.onPress(); assert.equal(calls.length, count);
  }
  assert.equal(button('Actualiser la route').props.accessibilityState.busy, true);
  assert.ok(all(button('Actualiser la route')).find(node => node.type === 'Spinner'));
  const latest = { coords: { latitude: -4.31, longitude: 15.21 } };
  foundation.refs.currentLocationRef.current = latest;
  button('Ma position').props.onPress(); render();
  assert.deepEqual(calls.at(-1)[0], [{ latitude: -4.31, longitude: 15.21 }]);
  const count = calls.length;
  foundation.refs.currentLocationRef.current = null; foundation.mapState.currentLocation = null;
  open(); button('Ma position').props.onPress(); assert.equal(calls.length, count);
  render(); open();
  const staleRecenter = button('Ma position').props.onPress;
  const staleVoice = button('Son du guidage').props.onPress;
  const staleReroute = button('Actualiser la route').props.onPress;
  const staleStop = button('Voir la demande d’arrêt').props.onPress;
  const staleShare = button('Partager le trajet').props.onPress;
  foundation.refs.currentLocationRef.current = latest; foundation.mapState.isLoadingRoute = false;
  foundation.data.isScreenActive = false; render(); render();
  assert.equal(button('Partager le trajet'), undefined);
  assert.equal(button('Ma position'), undefined);
  assert.equal(button('Voir la demande d’arrêt').props.disabled, true);
  staleRecenter(); staleVoice(); staleReroute(); staleStop(); staleShare(); assert.equal(calls.length, count);
  hooks.unmount();
});

test('driver can still access receipts through Options after hiding the banner, without automatic opening', () => {
  const hooks = hookHarness();
  const { DriverNavigationControls } = loader({ ...defaults, react: { ...React, ...hooks.react },
    '../screen-styles/app/trip/navigate/detail/index': { styles: {} },
    './navigationBooking': { normalizeDriverLocationObject: value => value, isPassengerOnBoard: () => false },
  })('features/driver-navigation/DriverNavigationControls.tsx');
  const model = driverModel(), foundation = model.session.foundation;
  const props = { foundation, tripActions: {}, voice: {}, passengerPresentation: {}, forceRecalculateRoute() {} };
  const render = () => hooks.render(() => DriverNavigationControls(props));
  const find = type => all(render()).find(node => node.type === type);
  const button = label => all(render()).find(node => node.type === 'Button' && node.props.accessibilityLabel === label);
  button('Options de navigation').props.onPress();
  assert.equal(button('Mes gains'), undefined, 'no entry before the first dropoff');
  foundation.data.bookings = [{ id: 'completed', tripId: 'trip', status: 'completed' },
    { id: 'pending', tripId: 'trip', status: 'accepted' }, { id: 'elsewhere', tripId: 'other', status: 'completed' }];
  assert.equal(find('ReceiptsSheet'), undefined);
  button('Mes gains').props.onPress();
  assert.equal(button('Mes gains'), undefined, 'the options popup closes before opening the sheet');
  assert.equal(find('Modal').props.inApp, true);
  assert.equal(find('Modal').props.visible, true);
  assert.deepEqual(find('ReceiptsSheet').props.bookings.map(value => value.id), ['completed']);
  find('ReceiptsSheet').props.onClose(); assert.equal(find('ReceiptsSheet'), undefined);
  button('Options de navigation').props.onPress(); button('Mes gains').props.onPress();
  foundation.data.isScreenActive = false;
  assert.equal(find('ReceiptsSheet'), undefined);
  foundation.data.isScreenActive = true; assert.equal(find('ReceiptsSheet'), undefined);
  button('Options de navigation').props.onPress(); button('Mes gains').props.onPress();
  foundation.data.tripId = 'other';
  assert.equal(find('ReceiptsSheet'), undefined);
  foundation.data.tripId = 'trip'; assert.equal(find('ReceiptsSheet'), undefined);
  hooks.unmount();
});

function driverNavigationFixture(sos = true) {
  const model = driverModel(); const received = [];
  const completionInputs = [], paidCompletion = { available: false, reopen() {} };
  const mocked = { ...defaults,
    '@/features/navigation/NavigationLoading': { NavigationLoading: 'NavigationLoading' },
    '@/components/trip/DriverTripAccessGuard': { DriverTripAccessGuard: 'DriverAccessGuard' },
    '@/components/trip/NextRequestAfterTrip': { NextRequestAfterTrip: 'NextRequest' },
    '@/features/navigation/RideOverlayProvider': { RideOverlayScope: 'RideOverlayScope' },
    '../../../hooks/driver-navigation/useDriverNavigationController': { useDriverNavigationController: () => model },
    '@/hooks/navigation/useNavigationAssistance': { useNavigationAssistance: value => { received.push(value); return { ...assistance, isOpen: sos, panel: sos ? 'sos' : null }; } },
    '@/features/driver-navigation/DriverNavigationTopPanel': { DriverNavigationTopPanel: 'TopPanel' },
    '@/features/driver-navigation/DriverNavigationGuidance': { DriverNavigationGuidance: 'Guidance' },
    '@/features/driver-navigation/DriverPaidRequestCompletionPrompt': { DriverPaidRequestCompletionPrompt: 'PaidRequestCompletion' },
    '@/hooks/driver-navigation/useDriverPaidTripCompletion': { useDriverPaidTripCompletion: input => { completionInputs.push(input); return paidCompletion; } },
    '@/features/navigation/NavigationAssistanceModals': { NavigationAssistanceModals: 'AssistanceModals' },
    '../../../features/screen-styles/app/trip/navigate/detail/index': { styles: {} },
    '../../../features/driver-navigation/navigationModel': { KINSHASA_FALLBACK_MAP_COORDINATE: { latitude: -4.3, longitude: 15.2 } },
    '../../../features/driver-navigation/navigationPresentation': { cleanHtmlInstructions: value => value },
  };
  const components = ['DriverNavigationControls', 'DriverNavigationMap', 'NavigationLocationDisclosure', 'NavigationPassengersModal', 'NavigationPickupBypassModal', 'NavigationSecurityModal', 'NavigationWaypointModal', 'NavigationPickupNoticeModal', 'NavigationTripEndModal'];
  components.forEach(name => { mocked[`../../../features/driver-navigation/${name}`] = { [name]: name }; });
  mocked['@/hooks/useMainScreenReady'] = { useMainScreenReady: () => () => {} };
  const hooks = hookHarness();
  mocked.react = { ...React, ...hooks.react };
  const screen = loader(mocked)('app/trip/navigate/[id].tsx').default;
  const guarded = screen();
  assert.equal(guarded.type, 'DriverAccessGuard');
  assert.equal(received.length, 0, 'driver controllers do not run before the access guard');
  return { model, received, completionInputs, paidCompletion, hooks, guarded };
}

test('completed driver navigation drops the refresh card and exits once after the final rating', () => {
  const { model, hooks, guarded } = driverNavigationFixture(false);
  const { data, mapState, exitActions, refs } = model.session.foundation;
  const render = () => hooks.render(guarded.props.children.type);
  const exits = [];
  exitActions.navigateHomeSafely = () => { refs.isExitingRef.current = true; exits.push('home'); };
  exitActions.navigateBackSafely = () => exits.push('manage');
  model.pickupActions.dismissTripEndNotice = () => { mapState.tripEndNoticeRef.current = null; };
  data.isTripOngoing = false;
  data.trip.status = 'upcoming';
  assert.match(words(render()), /Retour au trajet/);
  data.trip.status = 'completed';
  data.bookings = [{ tripId: 'trip', status: 'completed', droppedOff: true, paymentMode: 'cash', paymentAmount: 2000 }];
  mapState.tripEndNoticeRef = { current: { tripId: 'trip' } };
  const end = () => all(render()).find(node => node.type === 'NavigationTripEndModal').props;
  assert.doesNotMatch(words(render()), /Actualiser|Retour au trajet/);
  assert.deepEqual(exits, []);
  end().dismissTripEndNotice();
  assert.deepEqual(exits, ['manage'], 'uncollected cash still has a management path');
  mapState.tripEndNoticeRef.current = { tripId: 'trip' };
  data.bookings[0].cashReceivedAt = '2026-01-01T10:00:00Z';
  const finish = end().dismissTripEndNotice;
  finish(); finish();
  assert.deepEqual(exits, ['manage', 'home']);
  assert.equal(all(render()).find(node => node.type === 'NextRequest').props.blocked, true);
  hooks.unmount();
});

test('driver navigation wires contacts to this trip and defers automatic notice modals during assistance', () => {
  const { model, received, completionInputs, paidCompletion, hooks, guarded } = driverNavigationFixture();
  const tree = hooks.render(guarded.props.children.type);
  const next = all(tree).find(node => node.type === 'NextRequest');
  assert.equal(next.props.trip, model.session.foundation.data.trip);
  assert.equal(next.props.active, model.session.foundation.data.isScreenActive);
  assert.equal(next.props.blocked, true, 'assistance keeps priority over the next command');
  const releases = [];
  model.session.foundation.exitActions.navigateSafely = target => releases.push(target);
  next.props.onOpenRequestDetail('following');
  assert.deepEqual(releases, [{ pathname: '/request-details/[id]', params: { id: 'following' } }]);
  assert.equal(received[0].role, 'driver'); assert.equal(received[0].bookings, model.session.foundation.data.bookings);
  const controls = all(tree).find(node => node.type === 'DriverNavigationControls');
  assert.equal(controls.props.forceRecalculateRoute, model.forceRecalculateRoute);
  assert.equal(controls.props.onContacts, assistance.openContacts);
  assert.equal(controls.props.contactsEnabled, true);
  assert.equal(all(tree).find(node => node.type === 'DriverNavigationControls').props.canToggleRouteSections, true);
  assert.equal(completionInputs[0].model, model); assert.equal(completionInputs[0].blocked, true);
  assert.equal(all(tree).find(node => node.type === 'PaidRequestCompletion').props.prompt, paidCompletion);
  assert.equal(all(tree).find(node => node.type === 'TopPanel').props.onCompleteTrip, undefined);
  paidCompletion.available = true;
  all(tree).find(node => node.type === 'DriverNavigationControls').props.onDockHeight(78);
  const eligible = all(hooks.render(guarded.props.children.type));
  assert.equal(eligible.find(node => node.type === 'TopPanel').props.dockHeight, 78);
  assert.equal(eligible.find(node => node.type === 'DriverNavigationControls').props.dockHeight, 78);
  hooks.unmount();
  assert.equal(eligible.find(node => node.type === 'TopPanel').props.onCompleteTrip, paidCompletion.reopen, 'the end of the trip is shown in the panel');
  assert.equal(eligible.find(node => node.type === 'DriverNavigationControls').props.onCompleteTrip, undefined, 'never hidden in Options');
  assert.equal(all(tree).find(node => node.type === 'Guidance').props.getManeuverIcon, model.routeFormatting.getManeuverIcon);
  for (const type of ['NavigationPassengersModal', 'NavigationPickupBypassModal', 'NavigationWaypointModal', 'NavigationPickupNoticeModal', 'NavigationTripEndModal']) {
    assert.equal(all(tree).find(node => node.type === type).props.securityModalVisible, true);
  }
  assert.equal(all(tree).find(node => node.type === 'AssistanceModals').props.role, 'driver');
  const result = all(tree).find(node => node.type === 'RideResult');
  assert.equal(result.props.actor, 'driver'); assert.equal(result.props.tripId, 'trip'); assert.equal(result.props.active, true);
});

test('passenger navigation wires its own booking, keeps contacts on expanded map and defers pickup notices', () => {
  const received = [];
  const model = { data: { availability: { loading: false, feedback: null }, tripId: 't', bookingId: 'b', trip: { id: 't', departure: { address: 'Départ' } }, booking: { id: 'b', tripId: 't' }, insets, isScreenActive: true },
    state: { isMapExpanded: true, mapTopOffset: 200, pickupNotice: {}, setPickupNotice() {} }, presentation: {}, context: {}, tripActions: {}, camera: {} };
  const mocked = { ...defaults,
    '@/features/passenger-navigation/GuestRideMonitor': { GuestRideMonitor: 'Remote' },
    '@/features/passenger-navigation/PassengerNavigationUnavailable': { PassengerNavigationUnavailable: 'Unavailable' },
    '@/features/navigation/NavigationLoading': { NavigationLoading: 'NavigationLoading' },
    '@/features/navigation/RideOverlayProvider': { RideOverlayScope: 'RideOverlayScope' },
    '@/features/navigation/RideModal': { RideModal: 'Modal' },
    '../../../hooks/passenger-navigation/usePassengerNavigationController': { usePassengerNavigationController: () => model },
    '../../../features/passenger-navigation/PassengerNavigationMap': { PassengerNavigationMap: 'Map' },
    '../../../features/passenger-navigation/PassengerNavigationInfoCard': { PassengerNavigationInfoCard: 'InfoCard' },
    '@/features/passenger-navigation/PassengerNavigationHeader': { PassengerNavigationHeader: 'Header' },
    '../../../features/screen-styles/app/booking/navigate/detail/index': { styles: {} },
    '@/features/navigation/NavigationAssistanceModals': { NavigationAssistanceModals: 'AssistanceModals' },
    '@/hooks/navigation/useNavigationAssistance': { useNavigationAssistance: value => { received.push(value); return { ...assistance, isOpen: true }; } },
    'react-native': { ...native, Modal: 'Modal' },
  };
  mocked['@/hooks/useMainScreenReady'] = { useMainScreenReady: () => () => {} };
  const Screen = loader(mocked)('app/booking/navigate/[id].tsx').default;
  const tree = Screen();
  assert.equal(received[0].role, 'passenger'); assert.equal(received[0].booking, model.data.booking);
  assert.ok(all(tree).find(node => node.type === 'Header')); assert.equal(all(tree).find(node => node.type === 'InfoCard'), undefined);
  assert.equal(all(tree).find(node => node.type === 'Modal').props.visible, false);
  assert.equal(all(tree).find(node => node.type === 'AssistanceModals').props.role, 'passenger');
  const result = all(tree).find(node => node.type === 'RideResult');
  assert.equal(result.props.actor, 'passenger'); assert.equal(result.props.bookingId, 'b'); assert.equal(result.props.tripId, 't');
  model.data.booking.isGuestRide = true;
  assert.equal(Screen().type, 'Remote');
  assert.equal(received.at(-1).isScreenActive, false);
  model.data.availability = { loading: true, feedback: null };
  assert.equal(Screen().type, 'NavigationLoading');
  model.data.availability = { loading: false, feedback: { title: 'Trajet indisponible' } };
  assert.equal(Screen().type, 'Unavailable', 'an unavailable route must not render a stale map');
  const refreshed = [];
  model.data.refetchBooking = () => refreshed.push('booking'); model.data.refetchTrip = () => refreshed.push('trip');
  Screen().props.onRetry(); assert.deepEqual(refreshed, ['booking', 'trip']);
  model.data.tripId = ''; refreshed.length = 0;
  Screen().props.onRetry(); assert.deepEqual(refreshed, ['booking'], 'do not refetch a skipped dependent trip');
});

test('passenger header clearly identifies a completed or paused ride without hiding its controls', () => {
  const { PassengerNavigationHeader } = loader(defaults)('features/passenger-navigation/PassengerNavigationHeader.tsx');
  const model = { data: { insets, trip: { status: 'completed' }, booking: {} }, presentation: { tripStatus: 'not_started' }, state: {}, tripActions: {} };
  assert.match(words(PassengerNavigationHeader({ model, assistance })), /Trajet terminé/);
  model.data.trip = { status: 'ongoing' }; model.data.booking = { status: 'completed', droppedOff: true, paymentStatus: 'pending' };
  assert.match(words(PassengerNavigationHeader({ model, assistance })), /Arrivée confirmée/);
  assert.doesNotMatch(words(PassengerNavigationHeader({ model, assistance })), /Trajet terminé/);
  model.data.booking = {};
  model.data.trip = { status: 'upcoming', startedAt: '2000-01-01' };
  assert.match(words(PassengerNavigationHeader({ model, assistance })), /Trajet en pause/);
});
