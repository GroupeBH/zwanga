const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const { passengerPanelMocks } = require('./helpers/passengerPanelMocks.cjs');
const { getPickupArrivalEstimate } = loader()('features/passenger-navigation/pickupArrivalEstimate.ts');
const now = 1_800_000_000_000;
const booking = { id: 'booking', tripId: 'trip', status: 'accepted' };
const trip = { id: 'trip', status: 'ongoing' };
const routeInfo = { routeSignature: 'booking:pickup', fetchedAt: now, distanceMeters: 2400, durationSeconds: 600 };
const params = { booking, trip, online: true, hasDriverLocation: true, locationTimestamp: now,
  routeInfo, routeSignature: routeInfo.routeSignature, remainingDistanceMeters: 1200,
  isRouteUsable: true, loading: false, now };

test('pickup arrival uses remaining road distance, and never shows zero minutes or a confirmed arrival', () => {
  assert.equal(getPickupArrivalEstimate(params).value, 'Environ 5 min');
  assert.equal(getPickupArrivalEstimate({ ...params, remainingDistanceMeters: 2399 }).value, 'Environ 10 min');
  for (const distance of [0, 1, 239]) {
    const estimate = getPickupArrivalEstimate({ ...params, remainingDistanceMeters: distance });
    assert.equal(estimate.value, 'Moins d’une minute');
    assert.doesNotMatch(estimate.value, /arrivé|0 min/i);
  }
  assert.equal(getPickupArrivalEstimate({ ...params, routeInfo: { ...routeInfo, durationSeconds: 7200 } }).value, 'Environ 1 h');
  assert.equal(getPickupArrivalEstimate({ ...params, routeInfo: { ...routeInfo, durationSeconds: 7320 } }).value, 'Environ 1 h 1 min');
});

test('accepted reservations and bookings created from accepted requests share the same pickup estimate', () => {
  for (const linkedTrip of [trip, { ...trip, tripRequestId: 'request' }]) {
    assert.equal(getPickupArrivalEstimate({ ...params, trip: linkedTrip }).value, 'Environ 5 min');
  }
});

test('never estimates for unrelated, unaccepted, boarded, cancelled or completed trips', () => {
  for (const patch of [{ status: 'pending' }, { status: 'rejected' }, { status: 'cancelled' },
    { status: 'no_show' }, { status: 'completed' }, { pickedUp: true }, { pickedUpAt: 'date' },
    { pickedUpConfirmedByPassenger: true }, { droppedOff: true }, { droppedOffConfirmedByPassenger: true },
    { droppedOffAt: 'date' }, { tripId: 'other' }]) {
    assert.equal(getPickupArrivalEstimate({ ...params, booking: { ...booking, ...patch } }), null);
  }
  for (const status of ['completed', 'cancelled']) {
    assert.equal(getPickupArrivalEstimate({ ...params, trip: { ...trip, status } }), null);
  }
  assert.equal(getPickupArrivalEstimate({ ...params, booking: undefined }), null);
  assert.equal(getPickupArrivalEstimate({ ...params, trip: undefined }), null);
});

test('explains scheduled, paused, offline, absent and stale GPS states without inventing a delay', () => {
  const scenarios = [
    [{ trip: { ...trip, status: 'upcoming' } }, 'scheduled'],
    [{ trip: { ...trip, interruptionRequest: { status: 'confirmed' } } }, 'paused'],
    [{ online: false }, 'offline'], [{ hasDriverLocation: false }, 'waiting_location'],
    [{ locationTimestamp: undefined }, 'waiting_location'], [{ locationTimestamp: NaN }, 'stale'],
    [{ locationTimestamp: now - 120_000 }, 'stale'], [{ locationTimestamp: now + 60_000 }, 'stale'],
  ];
  for (const [patch, status] of scenarios) {
    const result = getPickupArrivalEstimate({ ...params, ...patch });
    assert.equal(result.status, status); assert.doesNotMatch(result.value, /\d+ min/);
  }
});

test('once the driver is recorded at the pickup point the estimate says so instead of a remaining delay', () => {
  const waiting = { ...booking, driverPickupArrivedAt: '2026-12-05T10:00:00.000Z' };
  // Whatever the GPS or the route say: the server recorded the arrival, a countdown would contradict "Votre conducteur vous attend".
  for (const patch of [{}, { online: false }, { hasDriverLocation: false }, { routeInfo: null }, { remainingDistanceMeters: 2399 }]) {
    const result = getPickupArrivalEstimate({ ...params, ...patch, booking: waiting });
    assert.equal(result.status, 'arrived');
    assert.equal(result.value, 'Le conducteur est arrivé');
    assert.doesNotMatch(`${result.value} ${result.detail}`, /\d+ min|Environ|minute/);
  }
  assert.equal(getPickupArrivalEstimate({ ...params, booking: { ...waiting, pickedUp: true } }), null, 'nothing once boarded');
  assert.equal(getPickupArrivalEstimate({ ...params, booking: waiting, trip: { ...trip, status: 'upcoming' } }).status, 'scheduled');
  assert.equal(getPickupArrivalEstimate({ ...params, booking: waiting, trip: { ...trip, interruptionRequest: { status: 'confirmed' } } }).status, 'paused');
  assert.equal(getPickupArrivalEstimate({ ...params, booking: waiting, online: false, trip: { ...trip, status: 'upcoming' } }).status, 'offline');
});

test('missing, straight-line, mismatched, old, off-route or invalid directions cannot become an ETA', () => {
  for (const patch of [{ routeInfo: null }, { isRouteUsable: false }, { remainingDistanceMeters: null },
    { remainingDistanceMeters: NaN }, { remainingDistanceMeters: -1 }, { remainingDistanceMeters: 4000 },
    ...[{ routeSignature: 'other' }, { fetchedAt: now - 180_000 }, { fetchedAt: now + 1 },
      { distanceMeters: 0 }, { distanceMeters: NaN }, { durationSeconds: 0 },
      { durationSeconds: Infinity }].map(change => ({ routeInfo: { ...routeInfo, ...change } }))]) {
    assert.equal(getPickupArrivalEstimate({ ...params, ...patch }).status, 'unavailable');
    assert.equal(getPickupArrivalEstimate({ ...params, ...patch, loading: true }).status, 'calculating');
  }
});

test('freshness expiry is local, and automatic route refresh stops offline, after pickup, blur and unmount', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now });
  const hooks = hookHarness(), calls = [];
  const { usePassengerPickupEstimate } = loader({ react: hooks.react })('hooks/passenger-navigation/usePassengerPickupEstimate.ts');
  const props = { ...params, isScreenActive: true, fetchRoute: async () => calls.push(Date.now()) };
  const render = () => hooks.render(() => usePassengerPickupEstimate(props));
  assert.equal(render().status, 'estimated');
  t.mock.timers.tick(59_999); assert.equal(calls.length, 0);
  t.mock.timers.tick(1); assert.equal(calls.length, 1);
  t.mock.timers.tick(60_001); assert.equal(render().status, 'stale'); assert.equal(calls.length, 1);
  props.locationTimestamp = Date.now(); props.routeInfo = { ...routeInfo, fetchedAt: Date.now() };
  assert.equal(render().status, 'estimated');
  for (const patch of [{ isScreenActive: false }, { online: false }, { booking: { ...booking, pickedUp: true } },
    { trip: { ...trip, status: 'upcoming' } }]) {
    const saved = { ...props };
    Object.assign(props, patch); render();
    const previous = calls.length; t.mock.timers.tick(61_000); assert.equal(calls.length, previous);
    Object.assign(props, saved, { locationTimestamp: Date.now(), routeInfo: { ...routeInfo, fetchedAt: Date.now() } });
    render();
  }
  hooks.unmount(); const previous = calls.length; t.mock.timers.tick(180_000); assert.equal(calls.length, previous);
});

const native = { View: 'View', Text: 'Text', TouchableOpacity: 'Button', ActivityIndicator: 'Spinner',
  ScrollView: 'ScrollView', useWindowDimensions: () => ({ width: 360, height: 780 }), StyleSheet: { create: x => x } };
const elements = node => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(elements) : [node, ...elements(node.props?.children)];
const words = node => typeof node === 'string' ? node : Array.isArray(node) ? node.map(words).join(' ') : node?.props ? words(node.props.children) : '';
test('the arrival estimate stays in the header when the map is enlarged, wraps text and leaves contact/SOS intact', () => {
  const load = loader({ 'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/features/navigation/NavigationAssistanceButtons': { NavigationAssistanceButtons: 'Assistance' } });
  const { PassengerNavigationHeader } = load('features/passenger-navigation/PassengerNavigationHeader.tsx');
  const estimate = getPickupArrivalEstimate(params);
  const model = { pickupEstimate: estimate, data: { insets: { top: 20, left: 0, right: 0 }, trip },
    state: { isMapExpanded: true }, presentation: { tripStatus: 'waiting_pickup' }, tripActions: {} };
  const assistance = { openContacts() {}, openSos() {}, enabled: true };
  const header = PassengerNavigationHeader({ model, assistance });
  const node = elements(header).find(item => item.type?.name === 'PassengerPickupEstimateBanner');
  assert.equal(node.props.compact, true, 'one line under the title: the enlarged map keeps its room');
  assert.equal(node.props.estimate, estimate);
  const banner = node.type(node.props);
  assert.match(words(banner), /Arrivée estimée du conducteur.*Environ 5 min/);
  assert.match(banner.props.accessibilityLabel, /prise en charge/);
  assert.doesNotMatch(words(banner), /prise en charge/);
  for (const text of elements(banner).filter(item => item.type === 'Text')) {
    assert.equal(text.props.numberOfLines, undefined); assert.notEqual(text.props.allowFontScaling, false);
  }
  assert.equal(banner.props.accessibilityLiveRegion, 'polite');
  const actions = elements(header).find(item => item.type === 'Assistance');
  assert.equal(actions.props.onContact, assistance.openContacts); assert.equal(actions.props.onSos, assistance.openSos);
  assert.equal(actions.props.iconOnly, true); assert.equal(actions.props.inline, true);
  assert.equal(node.type({ estimate: null }), null);
  const arrived = node.type({ compact: true, estimate: getPickupArrivalEstimate({ ...params, booking: { ...booking, driverPickupArrivedAt: 'date' } }) });
  assert.match(words(arrived), /Point de prise en charge.*Le conducteur est arrivé/);
  assert.doesNotMatch(words(arrived), /Arrivée estimée/);
  assert.match(arrived.props.accessibilityLabel, /^Point de prise en charge\. Le conducteur est arrivé\. Rejoignez-le/);
  // In the panel the estimate is the headline: same words, no icon, no box, a large figure.
  const headline = node.type({ headline: true, estimate });
  assert.match(words(headline), /Arrivée estimée du conducteur.*Environ 5 min/);
  assert.equal(elements(headline).some(item => item.type === 'Icon'), false);
  assert.equal(headline.props.accessibilityLabel, banner.props.accessibilityLabel);
  const figure = element => Object.assign({}, ...[elements(element).filter(item => item.type === 'Text')[1].props.style].flat(Infinity).filter(Boolean)).fontSize;
  assert.equal(figure(headline), 22);
  assert.ok(figure(node.type({ headline: true, estimate: { status: 'unavailable', value: 'Estimation indisponible', detail: 'Détail' } })) < 20,
    'only a real delay or the arrival earns the large figure');
  assert.equal(figure(node.type({ headline: true, estimate: { status: 'arrived', value: 'Le conducteur est arrivé', detail: 'Détail' } })), 22);
  // With the panel visible the header is one row: back, title, contact and SOS. Nothing is repeated.
  const resting = PassengerNavigationHeader({ model: { ...model, state: { isMapExpanded: false } }, assistance });
  assert.equal(elements(resting).some(item => item.type?.name === 'PassengerPickupEstimateBanner'), false);
  assert.deepEqual(elements(resting).filter(item => item.type === 'Button').map(item => item.props.accessibilityLabel), ['Quitter la navigation']);
  const onboard = PassengerNavigationHeader({ model: { ...model, pickupEstimate: null }, assistance });
  assert.equal(elements(onboard).some(item => item.type?.name === 'PassengerPickupEstimateBanner'), false, 'no empty estimate row once onboard');
});

test('the accepted-trip action opens the same passenger screen for upcoming, ongoing and request-created trips', t => {
  const hooks = hookHarness(); t.after(() => hooks.unmount());
  const { TripDetailActionsFooter } = loader({ react: { ...require('react'), ...hooks.react },
    'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/features/request-detail/ChangeRequestDriverButton': { PickupDriverChange: 'PickupDriverChange' },
    '../screen-styles/app/trip/detail/index': { styles: {} } })('features/trip-detail/TripDetailActionsFooter.tsx');
  for (const status of ['upcoming', 'ongoing']) {
    for (const tripRequestId of [undefined, 'request']) {
      const calls = [];
      const props = { data: { trip: { ...trip, status, tripRequestId }, insets: { bottom: 0 }, router: { push: href => calls.push(href) } },
        access: { activeBookingStatus: { label: 'Acceptée' } }, activity: { activeBooking: booking },
        editor: {}, pricing: {}, payment: {}, bookingState: {}, bookingSubmission: {}, bookingLocation: {} };
      const tree = hooks.render(() => TripDetailActionsFooter(props));
      const button = elements(tree).find(item => item.props?.accessibilityLabel === 'Voir l’arrivée estimée du conducteur');
      assert.ok(button); assert.match(words(button), /Voir l’arrivée/);
      button.props.onPress(); assert.deepEqual(calls, ['/booking/navigate/booking']);
    }
  }
});

test('compact pickup panel keeps recovery without duplicate live state or misleading route distance', () => {
  const hooks = hookHarness();
  const { PassengerNavigationInfoCard } = loader({ ...passengerPanelMocks(), react: { ...require('react'), ...hooks.react }, 'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/utils/reanimated': { __esModule: true, default: { View: 'AnimatedView' }, FadeInUp: { duration: () => ({ delay: () => null }) } },
    '../screen-styles/app/booking/navigate/detail/index': { styles: {} },
    '@/features/ride-recovery/RideRecoveryControl': { RideRecoveryControl: 'Recovery' },
    '@/components/trip/PausedPassengerRideNotice': { PausedPassengerRideNotice: 'PausedNotice' },
    '../request-detail/ChangeRequestDriverButton': { PickupDriverChange: 'PickupDriverChange' },
    '@/features/destination-change/PassengerDestinationChange': { PassengerDestinationChange: 'DestinationChange' }, '@/features/ride-waiting/PassengerRideWaiting': { PassengerRideWaitingStatus: 'RideWaitingStatus', PassengerRideWaitingActions: 'RideWaitingActions' },
    '@/hooks/ride-waiting/usePassengerRideWaiting': { usePassengerRideWaiting: params => ({ params }) },
  })('features/passenger-navigation/PassengerNavigationInfoCard.tsx');
  const props = { data: { booking: { ...booking, passengerOrigin: 'Départ', passengerDestination: 'Destination' },
    trip, isTripOngoing: true, insets: { bottom: 0 } }, state: { isSocketConnected: true },
    presentation: { displayedRouteDistance: '1,2 km', displayedRouteDuration: '5 min' }, interruption: {}, tripActions: {} };
  const render = () => hooks.render(() => PassengerNavigationInfoCard(props));
  const tree = render();
  assert.doesNotMatch(words(tree), /1,2 km|Avant prise en charge|En direct|5 min|Projection/);
  assert.ok(elements(tree).some(node => node.type === 'Recovery'));
  props.data.booking = { ...props.data.booking, pickedUp: true, pickedUpConfirmedByPassenger: true };
  const onboard = words(render());
  assert.match(onboard, /Environ 5 min.*1,2 km.*restants.*Destination/, 'time left first, then the distance and the destination');
  assert.doesNotMatch(onboard, /En route vers votre destination/, 'the header and the steps already say it');
  assert.doesNotMatch(onboard, /Avant prise en charge/);
  const order = () => elements(render()).map(node => node.type === 'Recovery' ? 'confirmation' : node.props?.accessibilityLabel === 'Détails du trajet' ? 'summary' : null).filter(Boolean);
  assert.deepEqual(order(), ['summary', 'confirmation'], 'onboard: progress before the arrival confirmation');
  assert.equal(elements(render()).find(node => node.type === 'Recovery').props.subdued, false, 'unknown distance: the confirmation stays the main action');
  props.presentation.remainingDistanceMeters = 1200;
  assert.equal(elements(render()).find(node => node.type === 'Recovery').props.subdued, true, 'far from the destination: a quiet row');
  props.presentation.remainingDistanceMeters = 300;
  assert.equal(elements(render()).find(node => node.type === 'Recovery').props.subdued, false);
  props.data.booking = { ...props.data.booking, droppedOff: true };
  assert.doesNotMatch(words(render()), /Environ 5 min|restants/, 'no time left once arrived');
  props.data.booking = { ...booking, passengerOrigin: 'Départ', passengerDestination: 'Destination' };
  props.presentation.remainingDistanceMeters = 1200;
  assert.deepEqual(order(), ['confirmation'], 'before boarding the boarding confirmation comes first; the destination is in the details');
  assert.equal(elements(render()).find(node => node.type === 'Recovery').props.subdued, true, 'quiet while the driver is still on the way');
  props.data.booking = { ...props.data.booking, driverPickupArrivedAt: '2026-12-05T10:00:00.000Z' };
  assert.equal(elements(render()).find(node => node.type === 'Recovery').props.subdued, false, 'the vehicle is at the pickup point: boarding is the main action');
  hooks.unmount();
});
