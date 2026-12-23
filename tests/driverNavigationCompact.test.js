const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

const all = node => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(all) : [node, ...all(node.props?.children)];
const words = node => typeof node === 'string' || typeof node === 'number' ? String(node) : Array.isArray(node) ? node.map(words).join(' ') : words(node?.props?.children ?? '');
const flat = style => Object.assign({}, ...(Array.isArray(style) ? style.flat(Infinity) : [style]).filter(Boolean));
const native = { View: 'View', Text: 'Text', TouchableOpacity: 'Button', ScrollView: 'Scroll', ActivityIndicator: 'Spinner',
  StyleSheet: { create: value => value }, useWindowDimensions: () => ({ width: 320, height: 640 }) };
const base = { 'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' },
  '@/features/request-detail/WithdrawRequestDriverButton': { TripDriverWithdrawal: 'DriverWithdrawal' },
  '@/store/api/driverRideActionsApi': { useDriverRideActions: () => undefined },
  '@/features/destination-change/DriverDestinationChangeRequests': { DriverDestinationChangeRequests: 'DestinationChanges' }, '@/features/ride-waiting/DriverRideWaiting': { DriverRideWaiting: 'RideWaiting' },
  '../screen-styles/app/trip/navigate/detail/index': { styles: {} },
  './DriverInterruptionPrompt': { DriverInterruptionPrompt: 'Interruption' },
  './DriverPendingBookingPrompt': { DriverPendingBookingPrompt: 'Pending' },
};
const load = loader(base);
const { getDriverNavigationLayout } = load('features/driver-navigation/driverNavigationLayout.ts');

test('shared bounds reserve the map between top directions and bottom actions with safe areas', () => {
  for (const [height, top, bottom] of [[568, 20, 0], [640, 24, 24], [700, 47, 34], [852, 59, 34], [1024, 24, 20]]) {
    const layout = getDriverNavigationLayout(height, top, bottom);
    assert.equal(layout.guidanceTop, top + 8);
    assert.ok(layout.guidanceMaxHeight >= 64 && layout.guidanceMaxHeight <= 196);
    assert.ok(layout.controlsBottom >= bottom + 4);
    assert.ok(layout.panelBottom >= layout.controlsBottom + layout.controlsHeight);
    assert.ok(layout.guidanceTop + layout.guidanceMaxHeight + 24 <= height - layout.panelBottom - layout.priorityPanelMaxHeight + 0.01);
    assert.ok(layout.panelMaxHeight < layout.priorityPanelMaxHeight, 'reserve clear map space except for an urgent decision');
    assert.ok(layout.panelMaxHeight <= 292, 'ordinary navigation never takes more than 292 logical pixels');
    assert.equal(layout.controlsWidth, 120); assert.equal(layout.controlsHeight, 56);
  }
});

test('top guidance preserves full directions, metrics and a guarded return without confirming the trip', () => {
  const { DriverNavigationGuidance } = loader({ ...base, './navigationPresentation': { cleanHtmlInstructions: value => value.replace(/<[^>]*>/g, '') } })('features/driver-navigation/DriverNavigationGuidance.tsx');
  const calls = [];
  const props = { insets: { top: 24, bottom: 24, left: 20, right: 0 }, loading: false, rerouting: false,
    status: 'Trajet en cours', connection: 'Sans connexion', duration: '8 min', distance: '2,4 km', active: true, onExit: () => calls.push('exit'),
    assistanceEnabled: true, onSos: () => calls.push('sos'),
    step: { html_instructions: 'Tournez à <b>droite</b> sur une avenue très longue', distance: { text: '200 m' } },
    nextStep: { html_instructions: 'Continuez tout droit' }, getManeuverIcon: () => 'arrow-forward' };
  const tree = DriverNavigationGuidance(props);
  assert.match(words(tree), /200 m.*Tournez à droite sur une avenue très longue.*Puis :\s+Continuez tout droit/);
  assert.ok(all(tree).find(n => n.type === 'Scroll'));
  assert.ok(all(tree).filter(n => n.type === 'Text').every(n => n.props.numberOfLines === undefined));
  const layout = getDriverNavigationLayout(640, 24, 24);
  assert.equal(flat(tree.props.style).maxHeight, layout.guidanceMaxHeight);
  assert.equal(flat(tree.props.style).top, layout.guidanceTop);
  assert.equal(flat(tree.props.style).bottom, undefined);
  assert.equal(flat(tree.props.style).left, 20);
  const pending = DriverNavigationGuidance({ ...props, loading: true, rerouting: true });
  assert.match(words(pending), /Recalcul de l’itinéraire/);
  assert.doesNotMatch(words(pending), /Tournez/);
  assert.ok(all(pending).find(n => n.type === 'Spinner'));
  assert.match(words(tree), /Trajet en cours.*Sans connexion/);
  assert.match(words(tree), /8 min.*2,4 km/);
  all(tree).find(n => n.type === 'Button').props.onPress();
  assert.deepEqual(calls, ['exit']);
  all(DriverNavigationGuidance({ ...props, active: false })).find(n => n.type === 'Button').props.onPress();
  assert.deepEqual(calls, ['exit']);
  assert.match(words(DriverNavigationGuidance({ ...props, step: undefined })), /Guidage indisponible/);
  const sos = all(tree).find(n => n.props.accessibilityLabel?.startsWith('SOS'));
  assert.ok(flat(sos.props.style).minHeight >= 44 && flat(sos.props.style).minWidth >= 44);
  const pill = all(sos).find(n => n.type === 'View');
  assert.equal(flat(pill.props.style).backgroundColor, '#DC2626', 'SOS is a filled red pill, recognised without reading');
  assert.equal(words(pill), 'SOS'); assert.equal(flat(all(pill).find(n => n.type === 'Text').props.style).color, '#FFFFFF');
  assert.equal(flat(pill.props.style).opacity, undefined);
  sos.props.onPress(); assert.deepEqual(calls, ['exit', 'sos']);
  const disabledSos = all(DriverNavigationGuidance({ ...props, assistanceEnabled: false })).find(n => n.props.accessibilityLabel?.startsWith('SOS'));
  assert.equal(disabledSos.props.disabled, true);
  assert.equal(flat(all(disabledSos).find(n => n.type === 'View').props.style).opacity, 0.5, 'an unavailable SOS looks unavailable');
  disabledSos.props.onPress(); assert.deepEqual(calls, ['exit', 'sos']);
  const scroll = all(tree).find(n => n.type === 'Scroll');
  assert.ok(!all(scroll).includes(sos), 'SOS never scrolls away with directions');
  assert.doesNotMatch(words(scroll), /8 min/, 'remaining time stays fixed below long instructions');
});

test('the measured command row moves the panel and menu without locking the row at its tallest height', () => {
  const first = getDriverNavigationLayout(568, 20, 12, 2);
  assert.ok(first.controlsHeight >= 73);
  for (const measured of [83, 61, 56]) {
    const layout = getDriverNavigationLayout(568, 20, 12, 2, measured);
    assert.equal(layout.panelBottom, layout.controlsBottom + measured + 6);
    assert.equal(layout.menuBottom, measured + 8);
    assert.equal(layout.controlsMinHeight, 56);
  }
});

test('portrait, landscape and large-text layout keep directions separate from the action dock', () => {
  for (const height of [360, 568, 640, 844]) for (const fontScale of [1, 1.5, 2]) {
    const layout = getDriverNavigationLayout(height, 24, 34, fontScale);
    const dockTop = height - layout.panelBottom - layout.panelMaxHeight;
    assert.ok(dockTop - layout.guidanceTop - layout.guidanceMaxHeight >= 48 - 0.01);
    assert.ok(layout.panelMaxHeight > 0);
    assert.ok(layout.panelBottom >= 34 + 56);
  }
});

test('next stop is readable without opening a modal or confirming anything', () => {
  const { DriverNavigationPassengersBar } = load('features/driver-navigation/DriverNavigationPassengersBar.tsx');
  for (const type of ['pickup', 'dropoff']) {
    const calls = [];
    const waypoint = { id: 'stop', type, address: 'Adresse du point de rendez-vous', passenger: { name: 'Passager test' }, completed: false };
    const foundation = { passengers: {}, data: {}, refs: { waypointModalVisibleRef: { current: false } },
      mapState: { waypoints: [waypoint], currentWaypointIndex: 0,
        setPassengersPanelVisible: value => calls.push(['passengers', value]),
        setActiveWaypoint: value => calls.push(['waypoint', value.id]), setWaypointModalVisible: value => calls.push(['open', value]) } };
    const props = { foundation, bookingActions: {}, passengerPresentation: { passengerStats: { totalPassengers: 3, inVehicle: 1, pendingPickups: 2 } } };
    const tree = DriverNavigationPassengersBar(props);
    assert.match(words(tree), type === 'pickup' ? /Allez chercher/ : /Emmenez le passager/);
    assert.match(words(tree), /Passager test.*Adresse du point de rendez-vous/);
    assert.doesNotMatch(words(tree), /Suivi actif/);
    const buttons = all(tree).filter(n => n.type === 'Button');
    assert.equal(buttons.length, 0, 'context does not open an intermediate screen');
    assert.ok(all(tree).filter(n => n.type === 'Text').every(n => !n.props.numberOfLines), 'full names and addresses stay readable');
    assert.deepEqual(calls, []);
    assert.equal(foundation.refs.waypointModalVisibleRef.current, false);
    waypoint.completed = true;
    assert.match(words(DriverNavigationPassengersBar(props)), /Allez à l’arrivée/);
    assert.equal(all(DriverNavigationPassengersBar(props)).filter(n => n.type === 'Button').length, 0);
    waypoint.completed = false;
    foundation.mapState.currentWaypointIndex = 1;
    const noCurrent = DriverNavigationPassengersBar(props);
    assert.match(words(noCurrent), /Vérifiez le prochain passager/);
    assert.match(words(noCurrent), /Ouvrez « Étapes »/, 'the passenger list is a direct dock action');
    foundation.mapState.waypoints = [];
    assert.equal(all(DriverNavigationPassengersBar(props)).filter(n => n.type === 'Button').length, 0);
  }
});

test('route view choices move to Options without changing their handlers; a different trip closes Options', () => {
  const hooks = hookHarness(); const calls = [];
  const { DriverNavigationControls } = loader({ ...base, react: { ...React, ...hooks.react },
    './navigationBooking': { normalizeDriverLocationObject: value => value },
    './DriverDropoffReceiptsSheet': { DriverDropoffReceiptsSheet: 'Receipts' }, '@/features/navigation/RideModal': { RideModal: 'Modal' },
  })('features/driver-navigation/DriverNavigationControls.tsx');
  const foundation = { data: { insets: { top: 24, bottom: 24, left: 0, right: 0 }, tripId: 'trip', isScreenActive: true },
    passengers: { passengerMapLocations: [] }, mapState: { routeSectionFocus: 'next', setRouteSectionFocus: value => calls.push(value) } };
  const props = { foundation, tripActions: {}, voice: {}, passengerPresentation: {}, canToggleRouteSections: true };
  const render = () => hooks.render(() => DriverNavigationControls(props));
  const button = label => all(render()).find(n => n.type === 'Button' && n.props.accessibilityLabel === label);
  render();
  for (const [label, value] of [['Prochain arrêt', 'next'], ['Reste du trajet', 'remaining']]) {
    assert.equal(button(label), undefined);
    button('Options de navigation').props.onPress();
    assert.equal(button(label).props.accessibilityState.selected, value === 'next');
    button(label).props.onPress(); assert.equal(calls.at(-1), value);
  }
  props.canToggleRouteSections = false;
  button('Options de navigation').props.onPress(); assert.equal(button('Prochain arrêt'), undefined);
  foundation.data.tripId = 'another-trip'; render();
  assert.equal(button('Modifier le trajet'), undefined);
  hooks.unmount();
});

test('compact passenger summary limits map coverage but full address remains accessible without confirming', () => {
  const { DriverNavigationPassengersBar } = load('features/driver-navigation/DriverNavigationPassengersBar.tsx');
  const calls = [], next = { id: 'stop', type: 'pickup', passenger: { name: 'Nom long synthétique' }, address: 'Adresse complète très longue', completed: false };
  const foundation = { data: { isScreenActive: true }, passengers: {}, refs: { waypointModalVisibleRef: { current: false } },
    mapState: { waypoints: [next], currentWaypointIndex: 0, setActiveWaypoint: stop => calls.push(stop.id), setWaypointModalVisible: visible => calls.push(visible) } };
  const props = { foundation, compact: true, onContact: id => calls.push(`contact:${id}`) };
  let row = DriverNavigationPassengersBar(props);
  assert.equal(row.type, 'View'); assert.equal(row.props.testID, 'driver-next-stop');
  let buttons = all(row).filter(n => n.type === 'Button');
  assert.equal(buttons.length, 1, 'without a known passenger account there is no call button');
  const tree = buttons[0];
  assert.match(tree.props.accessibilityLabel, /Allez chercher le passager : Nom long synthétique.*Adresse complète très longue/);
  assert.deepEqual(all(tree).filter(n => n.type === 'Text').map(n => [words(n), n.props.numberOfLines]),
    [['À récupérer', undefined], ['Nom long synthétique', 1], ['Adresse complète très longue', 2]], 'the step, who, then where');
  assert.ok(flat(tree.props.style).minHeight >= 48);
  tree.props.onPress(); assert.deepEqual(calls, ['stop', true]);
  assert.equal(next.completed, false);
  foundation.data.isScreenActive = false;
  tree.props.onPress(); assert.equal(calls.length, 2);
  // The call button sits beside the name it calls, as a separate target that never opens the details.
  next.booking = { id: 'booking', passengerId: 'passenger-account' }; next.type = 'dropoff';
  row = DriverNavigationPassengersBar(props); buttons = all(row).filter(n => n.type === 'Button');
  assert.equal(buttons.length, 2);
  assert.match(words(buttons[0]), /À déposer/);
  assert.match(buttons[0].props.accessibilityLabel, /Emmenez le passager à l’arrivée/);
  assert.equal(all(buttons[0]).includes(buttons[1]), false, 'never a button inside a button');
  assert.equal(buttons[1].props.accessibilityLabel, 'Contacter Nom long synthétique');
  assert.ok(flat(buttons[1].props.style).width >= 48 && flat(buttons[1].props.style).height >= 48);
  buttons[1].props.onPress(); assert.deepEqual(calls.slice(2), ['contact:passenger-account']);
  const disabled = all(DriverNavigationPassengersBar({ ...props, contactDisabled: true })).filter(n => n.type === 'Button')[1];
  assert.equal(disabled.props.disabled, true); assert.equal(disabled.props.accessibilityState.disabled, true);
});

test('shared stop summary identifies the action, group size, address and only recent proximity', () => {
  const { DriverNavigationPassengersBar } = load('features/driver-navigation/DriverNavigationPassengersBar.tsx');
  const next = { id: 'dropoff-b', type: 'dropoff', passenger: { name: 'Test B' }, booking: { numberOfSeats: 2 },
    address: 'Arrêt B', location: { lat: -4.32, lng: 15.32 }, driverStep: { number: 3, total: 4, ranked: true } };
  const fix = { coords: { latitude: -4.32, longitude: 15.32, accuracy: 10 }, timestamp: Date.now() };
  const foundation = { data: { isScreenActive: true }, passengers: {},
    mapState: { waypoints: [next], currentWaypointIndex: 0, currentLocation: fix } };
  const stopRoute = { positions: new Map([[next.id, 1720]]), project: () => ({ distanceFromStartMeters: 420 }) };
  const render = () => words(DriverNavigationPassengersBar({ foundation, stopRoute, compact: true }));
  assert.match(render(), /Étape 3\/4 · Dépose.*Test B · 2 places.*Arrêt B.*≈ 1,3 km/);
  fix.timestamp -= 60000;
  assert.doesNotMatch(render(), /≈|< 10 m/);
  next.driverStep.ranked = false;
  assert.match(render(), /Ordre à vérifier/);
  next.type = 'pickup';
  assert.match(render(), /Embarquement/);
});

test('after continuing, the end of the trip is one visible tap in the panel, never hidden in Options', () => {
  const hooks = hookHarness(); let opens = 0;
  const { DriverNavigationTopPanel } = loader({ ...base,
    '@/components/location/LocationAccessBanner': { LocationAccessBanner: 'LocationAccess' },
    react: { ...React, ...hooks.react },
    './DriverNavigationPassengersBar': { DriverNavigationPassengersBar: 'Passengers' },
    './DriverDropoffReceipts': { DriverDropoffReceipts: 'Receipts' },
    './DriverNearArrivalPaymentNotice': { DriverNearArrivalPaymentNotice: 'PaymentReminder' },
    '@/features/ride-payment/RidePaymentNotice': { RidePaymentNotice: 'PaymentNotice' },
    '@/features/driver-payments/ConfirmCashReceipt': { ConfirmCashReceipt: 'CashReceipt' },
    '@/features/ride-recovery/RideRecoveryControl': { RideRecoveryControl: 'Recovery' },
    '@/features/navigation/NavigationAssistanceButtons': { NavigationAssistanceButtons: 'Assistance' },
  })('features/driver-navigation/DriverNavigationTopPanel.tsx');
  const foundation = { data: { insets: { top: 24, bottom: 24, left: 0, right: 0 }, tripId: 'trip', isTripOngoing: true, isScreenActive: true,
    bookings: [{ id: 'done', tripId: 'trip', status: 'completed', droppedOff: true }] },
    passengers: {}, mapState: { currentWaypointIndex: 0, waypoints: [{ booking: { id: 'done' }, type: 'dropoff', completed: true }] } };
  const props = { model: { session: { foundation }, presentation: {}, tripActions: {}, passengerPresentation: {}, bookingActions: {} },
    assistance: {}, onCompleteTrip: () => opens++ };
  const render = () => hooks.render(() => DriverNavigationTopPanel(props));
  const finish = tree => all(tree).find(n => n.type === 'Button' && n.props.accessibilityLabel === 'Terminer le trajet');
  const { getDriverNavigationLayout } = load('features/driver-navigation/driverNavigationLayout.ts');
  const layout = getDriverNavigationLayout(640, 24, 24);
  let tree = render();
  const button = finish(tree);
  assert.match(button.props.accessibilityHint, /paiement de tous les passagers/);
  assert.ok(flat(button.props.style).minHeight >= 48);
  assert.match(words(button), /Terminer le trajet/);
  const order = all(all(tree).find(n => n.type === 'Scroll')).filter(n => n === button || ['Passengers', 'Recovery'].includes(n.type));
  assert.deepEqual(order.map(n => n === button ? 'Finish' : n.type), ['Passengers', 'Finish', 'Recovery'], 'where the driver goes, the action, then the history');
  assert.equal(flat(tree.props.style).maxHeight, layout.priorityPanelMaxHeight, 'the end of the trip gets room, like a decision');
  button.props.onPress(); assert.equal(opens, 1);
  foundation.data.isScreenActive = false; tree = render();
  assert.equal(finish(tree).props.disabled, true); finish(tree).props.onPress(); assert.equal(opens, 1);
  foundation.data.isScreenActive = true;
  // A pending booking or a stop request comes first; without eligibility, nothing is offered.
  foundation.passengers.activePendingBooking = { id: 'new' }; assert.equal(finish(render()), undefined);
  foundation.passengers.activePendingBooking = undefined;
  props.onCompleteTrip = undefined; tree = render();
  assert.equal(finish(tree), undefined);
  assert.equal(flat(tree.props.style).maxHeight, layout.panelMaxHeight);
  hooks.unmount();
  // Options no longer carry the end of the trip.
  const controlHooks = hookHarness();
  const { DriverNavigationControls } = loader({ ...base, react: { ...React, ...controlHooks.react },
    './navigationBooking': { normalizeDriverLocationObject: value => value, isPassengerOnBoard: () => false },
    './DriverDropoffReceiptsSheet': { DriverDropoffReceiptsSheet: 'Receipts' }, '@/features/navigation/RideModal': { RideModal: 'Modal' },
  })('features/driver-navigation/DriverNavigationControls.tsx');
  const controls = { foundation: { ...foundation, passengers: { passengerMapLocations: [] } }, tripActions: {}, voice: {}, passengerPresentation: {},
    onCompleteTrip: () => opens++ };
  const menu = () => controlHooks.render(() => DriverNavigationControls(controls));
  all(menu()).find(n => n.props?.accessibilityLabel === 'Options de navigation').props.onPress();
  assert.equal(all(menu()).find(n => n.props?.accessibilityLabel === 'Terminer le trajet'), undefined);
  controlHooks.unmount();
});

test('a new reservation does not move/remount the ongoing confirmation control', () => {
  const hooks = hookHarness();
  const { DriverNavigationTopPanel } = loader({ ...base,
    '@/components/location/LocationAccessBanner': { LocationAccessBanner: 'LocationAccess' },
    react: { ...React, ...hooks.react },
    './DriverNavigationPassengersBar': { DriverNavigationPassengersBar: 'Passengers' },
    './DriverDropoffReceipts': { DriverDropoffReceipts: 'Receipts' },
    './DriverNearArrivalPaymentNotice': { DriverNearArrivalPaymentNotice: 'PaymentReminder' },
    '@/features/ride-payment/RidePaymentNotice': { RidePaymentNotice: 'PaymentNotice' },
    '@/features/driver-payments/ConfirmCashReceipt': { ConfirmCashReceipt: 'CashReceipt' },
    '@/features/ride-recovery/RideRecoveryControl': { RideRecoveryControl: 'Recovery' },
    '@/features/navigation/NavigationAssistanceButtons': { NavigationAssistanceButtons: 'Assistance' },
    '@/components/trip/TripShareAction': { TripShareAction: 'Share' },
  })('features/driver-navigation/DriverNavigationTopPanel.tsx');
  const foundation = { data: { insets: { top: 24, bottom: 24, left: 0, right: 0 }, tripId: 'trip', bookings: [{ id: 'active' }], isTripOngoing: true },
    passengers: {}, mapState: { waypoints: [] } };
  const props = { model: { session: { foundation }, presentation: {}, tripActions: {}, passengerPresentation: {}, bookingActions: {} }, assistance: {} };
  const render = () => hooks.render(() => DriverNavigationTopPanel(props));
  const ordinary = render();
  const recoveryParent = tree => all(tree).find(node => node.type === 'Scroll' && all(node).some(n => n.type === 'Recovery'));
  const index = recoveryParent(ordinary).props.children.findIndex(node => all(node).some(n => n.type === 'Recovery'));
  foundation.passengers.activePendingBooking = { id: 'new' };
  const pending = render();
  assert.ok(index >= 0);
  assert.ok(all(recoveryParent(pending).props.children[index]).find(n => n.type === 'Recovery'));
  assert.equal(recoveryParent(pending).props.children[index].type, recoveryParent(ordinary).props.children[index].type);
  assert.equal(all(pending).filter(n => n.type === 'Recovery').length, 1);
  foundation.passengers.activePendingBooking = undefined;
  foundation.data.bookings = [];
  assert.equal(all(render()).find(n => n.type === 'Recovery'), undefined);
  hooks.unmount();
});

test('the dock reads top-down: what is waiting, who is next, the action, then reminders that need no answer', () => {
  const hooks = hookHarness(); let hidden = false;
  const { DriverNavigationTopPanel } = loader({ ...base,
    '@/components/location/LocationAccessBanner': { LocationAccessBanner: 'LocationAccess' },
    react: { ...React, ...hooks.react },
    './DriverNavigationPassengersBar': { DriverNavigationPassengersBar: 'Passengers' },
    './DriverDropoffReceipts': { DriverDropoffReceipts: 'Receipts' },
    './DriverNearArrivalPaymentNotice': { DriverNearArrivalPaymentNotice: 'PaymentReminder' },
    '@/features/ride-payment/RidePaymentNotice': { RidePaymentNotice: 'PaymentNotice' },
    '@/features/driver-payments/ConfirmCashReceipt': { ConfirmCashReceipt: 'CashReceipt' },
    '@/features/ride-recovery/RideRecoveryControl': { RideRecoveryControl: 'Recovery' },
    '@/features/navigation/NavigationAssistanceButtons': { NavigationAssistanceButtons: 'Assistance' },
    '@/components/trip/TripShareAction': { TripShareAction: 'Share' },
    '@/hooks/driver-navigation/usePassengerPanelVisibility': { usePassengerPanelVisibility: () => hidden },
  })('features/driver-navigation/DriverNavigationTopPanel.tsx');
  const foundation = { data: { insets: { top: 24, bottom: 24, left: 0, right: 0 }, tripId: 'trip', isTripOngoing: true, isScreenActive: true,
    bookings: [{ id: 'active', passengerName: 'Passager test' }] },
    passengers: {}, mapState: { currentWaypointIndex: 0, waypoints: [{ booking: { id: 'active' }, type: 'pickup', completed: false }] } };
  const props = { model: { session: { foundation, locationTracking: { backgroundTrackingUnavailable: true } }, presentation: {}, tripActions: {}, passengerPresentation: {}, bookingActions: {} }, assistance: {} };
  const render = () => hooks.render(() => DriverNavigationTopPanel(props));
  const sequence = tree => all(all(tree).find(node => node.type === 'Scroll'))
    .map(node => typeof node.type === 'string' && !['View', 'Text', 'Scroll'].includes(node.type) ? node.type
      : node.type === 'Text' && /Suivi en veille/.test(words(node)) ? 'GpsWarning' : null).filter(Boolean);
  let tree = render();
  assert.deepEqual(sequence(tree), ['DestinationChanges', 'RideWaiting', 'PaymentReminder', 'Passengers', 'Recovery', 'PaymentNotice', 'GpsWarning'],
    'the confirmation is never pushed below the payment reminder or the tracking notice');
  assert.equal(all(tree).find(node => node.type === 'Passengers').props.compact, true);
  assert.doesNotMatch(words(tree), /Passager test/, 'the passenger row already names this passenger');
  // One payment line while driving; on the way to a pickup only a payment problem is shown (the fare is settled at the dropoff).
  let payment = all(tree).find(node => node.type === 'PaymentNotice');
  assert.equal(payment.props.compact, true); assert.equal(payment.props.warningsOnly, true);
  foundation.mapState.waypoints[0].type = 'dropoff'; payment = all(render()).find(node => node.type === 'PaymentNotice');
  assert.equal(payment.props.compact, true); assert.equal(payment.props.warningsOnly, false, 'approaching the dropoff the payment is always shown');
  foundation.mapState.waypoints[0].type = 'pickup'; tree = render();
  // Global contact lives in the fixed dock, even while cruising.
  assert.equal(all(tree).find(node => node.type === 'Recovery').props.secondaryActions, undefined);
  foundation.mapState.waypoints[0].booking.passengerId = 'account'; tree = render();
  assert.equal(all(tree).find(node => node.type === 'Recovery').props.secondaryActions, undefined);
  foundation.passengers.activeDriverInterruptionRequest = { id: 'stop-request' }; tree = render();
  assert.equal(all(tree).find(node => node.type === 'Recovery').props.secondaryActions, undefined);
  foundation.passengers.activeDriverInterruptionRequest = undefined;
  hidden = true; tree = render();
  assert.equal(all(tree).find(node => node.type === 'Recovery').props.secondaryActions, undefined);
  assert.deepEqual(sequence(tree), ['DestinationChanges', 'RideWaiting', 'PaymentReminder', 'Recovery', 'PaymentNotice', 'GpsWarning']);
  assert.match(words(tree), /Passager test/, 'without the passenger row the payment reminder says whose it is');
  assert.equal(all(tree).find(node => node.type === 'Recovery').props.hideWhenCruising, true);
  const stop = foundation.mapState.waypoints[0];
  stop.id = 'dropoff-active'; stop.type = 'dropoff'; stop.driverStep = { number: 3, total: 4 };
  tree = render();
  const shared = all(tree).find(node => node.type === 'Recovery');
  assert.equal(shared.props.hideWhenCruising, false);
  assert.equal(shared.props.preferredStage, 'dropoff');
  assert.equal(shared.props.preferredBookingId, 'active');
  assert.ok(sequence(tree).includes('Passengers'));
  assert.ok(sequence(tree).indexOf('Recovery') < sequence(tree).indexOf('PaymentReminder'));
  delete stop.driverStep;
  // After dropoff, the payment form gets the safe expanded budget; no instruction to drive on.
  hidden = false;
  foundation.data.driverId = 'driver';
  foundation.data.trip = { id: 'trip', driverId: 'driver', tripRequestId: 'request', status: 'ongoing' };
  foundation.exitActions = { navigateHomeSafely() {} };
  foundation.data.bookings = [{ id: 'active', tripId: 'trip', status: 'completed', droppedOff: true,
    paymentMode: 'cash', paymentAmount: 4000 }];
  foundation.mapState.waypoints[0].completed = true;
  tree = render();
  assert.ok(all(tree).some(node => node.type === 'CashReceipt'));
  assert.ok(!all(tree).some(node => node.type === 'Passengers'));
  assert.ok(all(tree).some(node => node.type === 'Recovery'), 'confirmation history and contact stay accessible');
  assert.match(words(tree), /Arrivée confirmée · règlement en attente/);
  const { getDriverNavigationLayout } = loader()('features/driver-navigation/driverNavigationLayout.ts');
  const screen = base['react-native'].useWindowDimensions();
  const layout = getDriverNavigationLayout(screen.height, 24, 24, screen.fontScale);
  assert.equal(flat(tree.props.style).maxHeight, layout.priorityPanelMaxHeight);
  hooks.unmount();
});
