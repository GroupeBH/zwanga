const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const nodes = element => Array.isArray(element) ? element.flatMap(nodes)
  : React.isValidElement(element) ? [element, ...nodes(element.props.children)] : [];

test('Home view defaults to the account role, preserves explicit choice on refresh and isolates accounts', t => {
  const h = hookHarness(); t.after(() => h.unmount());
  const { useHomeViewMode } = loader({ react: h.react,
    '@/services/diagnostics': { recordHomeMapDiagnostic() {} },
  })('hooks/home/useHomeViewMode.ts');
  const draw = (id = 'passenger', driver = false) => h.render(() => useHomeViewMode(id, driver));
  assert.equal(draw().isDriverView, false); draw().selectMode('driver'); assert.equal(draw().isDriverView, true);
  draw().selectMode('passenger'); assert.equal(draw('passenger', true).isDriverView, false, 'profile refresh does not reset choice');
  assert.equal(draw('second', true).isDriverView, true); assert.equal(draw('third', false).isDriverView, false);
});

test('controller switches only discovery reads; tracking and assigned driver rides retain the real account capability', t => {
  const h = hookHarness(); t.after(() => h.unmount());
  const received = {};
  const names = ['useHomeDriverActivity', 'useHomeLocation', 'useHomeMap', 'useHomeMapNavigation',
    'useHomePassengerActivity', 'useHomeSheet', 'useHomeTracking', 'useHomeTripFeed', 'useHomeTripSelection',
    'useHomeUserLocation', 'useHomeRequestHighlight', 'useHomePriorityDismissals', 'useHomeMapMarkers',
    'useHomeSupportingData', 'useHomeRequestPickup', 'useHomeAcceptedDriverCourse'];
  const mocks = Object.fromEntries(names.map(name => [`./${name}`, { [name]: props => {
    received[name] = props; return name === 'useHomeSupportingData' ? true : {};
  } }]));
  const { useHomeController } = loader({ ...mocks, react: h.react,
    '@/hooks/notifications/useRideEntryAnnouncement': { useRideEntryAnnouncement() {} },
  })('hooks/home/useHomeController.ts');
  for (const isDriver of [true, false]) for (const isDriverView of [true, false]) {
    const context = { isDriver, currentUser: { id: 'account', role: isDriver ? 'driver' : 'passenger' },
      isScreenActive: true, isDataActive: true };
    const home = h.render(() => useHomeController(context, isDriverView));
    assert.equal(home.isDriver, isDriver); assert.equal(home.isDriverView, isDriverView);
    assert.equal(received.useHomeDriverActivity.isDriver, isDriver);
    assert.equal(received.useHomeAcceptedDriverCourse.isDriver, isDriver);
    assert.equal(received.useHomeTracking.isDriver, isDriver);
    assert.equal(received.useHomeTripSelection.isDriver, isDriver);
    assert.equal(received.useHomeTripSelection.isDriverView, isDriverView);
    assert.equal(received.useHomePassengerActivity.isDriver, isDriver && isDriverView);
    for (const name of ['useHomeSheet', 'useHomeTripFeed', 'useHomeMapMarkers']) assert.equal(received[name].isDriver, isDriverView);
    assert.equal(received.useHomeSupportingData.driverAccount, isDriver);
    assert.equal(received.useHomeRequestHighlight.enabled, isDriver && isDriverView);
    assert.equal(context.currentUser.role, isDriver ? 'driver' : 'passenger');
  }
});

test('driver preview primes neither driver earnings nor favorites and never traps the Home loader', () => {
  const queries = [];
  const { useHomeSupportingData } = loader({
    '@/hooks/useDisplayReads': { useDisplayReadsEnabled: active => active },
    '@/store/api/userApi': { useGetFavoriteLocationsQuery: (_args, options) => { queries.push(options); return {}; } },
    '@/store/api/driverSettlementsApi': { useGetMyDriverSettlementQuery: (_args, options) => { queries.push(options); return {}; } },
  })('hooks/home/useHomeSupportingData.ts');
  assert.equal(useHomeSupportingData({ active: true, isDriver: true, driverAccount: false }), true);
  assert.ok(queries.every(q => q.skip));
});

test('a driver in passenger view discovers public rides without losing their own ongoing ride', t => {
  const h = hookHarness(); t.after(() => h.unmount());
  const { useHomeTripSelection } = loader({ react: h.react,
    'react-native': { StyleSheet: { create: s => s } },
  })('hooks/home/useHomeTripSelection.ts');
  const own = { id: 'own', driverId: 'me', status: 'ongoing', departureTime: new Date(Date.now() + 600000).toISOString(),
    availableSeats: 3, departure: { lat: -4.32, lng: 15.3 }, arrival: { lat: -4.33, lng: 15.31 } };
  const other = { ...own, id: 'public', driverId: 'someone-else', status: 'upcoming' };
  const props = { isDriver: true, isDriverView: false, currentUser: { id: 'me' }, activeBookings: [],
    bookedTripIds: new Set(), completedBookingTripIds: new Set(), remoteTrips: [own, other], storedTrips: [],
    driverReservationHighlightBookings: [], myDriverTrips: [own], ongoingDriverTrip: own };
  const draw = () => h.render(() => useHomeTripSelection(props));
  assert.deepEqual(draw().latestTrips.map(trip => trip.id), ['public']);
  assert.equal(draw().activeHomeTrip.id, 'own');
  props.isDriverView = true;
  assert.deepEqual(draw().latestTrips, []); assert.equal(draw().activeHomeTrip.id, 'own');
});

test('Home keeps both role tabs, the same map and active rides while changing views without pushing any route', t => {
  const h = hookHarness(); t.after(() => h.unmount());
  const calls = [];
  const context = { isDriver: false, isHomeRoleReady: true, currentUser: { id: 'passenger' } };
  const home = { ...context, isScreenActive: true, homeDataPrepared: true, shouldRenderHomeMap: true, router: { push: route => calls.push(route) },
    availableDriverRequests: [], latestTrips: [], bookedTripIds: new Set(), hiddenHomePriorities: {},
    effectiveTripsSheetOpen: true, sheetTitle: 'Trajets', onHomeLayout() {} };
  const parts = ['HomeHeader', 'HomeLocationButton', 'HomeMap', 'HomeActivityCards', 'HomeOngoingTripSheet',
    'HomeRequestPickupSheet', 'HomeAcceptedDriverCourseSheet', 'HomeRequestModal', 'HomeDriverSetupReminder'];
  const load = loader({ react: { ...React, ...h.react },
    'react-native': { View: 'View', Text: 'Text', TouchableOpacity: 'Button', ScrollView: 'Scroll', StyleSheet: { create: s => s } },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    ...Object.fromEntries(parts.map(name => [`@/components/home/${name}`, { [name]: name }])),
    './HomeDriverEarnings': { HomeDriverEarnings: 'Earnings' }, './HomeDestinationShortcuts': { HomeDestinationShortcuts: 'Shortcuts' },
    './HomeEntryStatus': { HomeEntryStatus: 'EntryStatus' }, './HomeSheetLoadingState': { HomeSheetLoadingState: 'Loading' },
    './HomeSuggestionCard': { HomeSuggestionCard: 'Suggestion' }, './SwipeableHomePriority': { SwipeableHomePriority: 'Priority' },
    './HomeSheetFrame': { HomeSheetFrame: 'SheetFrame' },
    './DriverPauseReminder': { DriverPauseReminder: 'PauseReminder' },
    '@/components/location/LocationAccessBanner': { LocationAccessBanner: 'Location' },
    'react-native-safe-area-context': { SafeAreaView: 'SafeArea' },
    '@/features/navigation/homePreparationContext': { useReportHomePrepared: () => null },
    '@/hooks/useMainScreenReady': { useMainScreenReady: () => () => {} },
    '@/store/hooks': { useAppSelector: () => 0 },
    '@/components/AppUpdatePrompt': { AppUpdatePrompt: 'Update' },
    '@/hooks/home/useHomeController': { useHomeController: () => home },
    '@/services/diagnostics': { recordHomeMapDiagnostic() {} },
  });
  const { HomeDashboard } = load('components/home/HomeDashboard.tsx');
  const { HomeTripsSheet } = load('components/home/HomeTripsSheet.tsx');
  const draw = () => h.render(() => HomeDashboard({ context }));
  const sheet = () => nodes(draw()).find(n => n.type === HomeTripsSheet);
  // The native dimensions hook is mocked; keep child renders separate from parent state.
  const child = hookHarness(); t.after(() => child.unmount());
  const childContent = () => { const props = sheet().props; return child.render(() => HomeTripsSheet.type(props)); };
  assert.equal(sheet().props.isDriver, false);
  draw().props.onLayout({}); nodes(draw()).find(n => n.type === 'HomeMap').props.onReady();
  for (const mode of ['driver', 'passenger', 'driver']) {
    const beforeMap = nodes(draw()).find(n => n.type === 'HomeMap');
    const toggle = nodes(childContent()).find(n => n.props.accessibilityLabel === `Accueil ${mode === 'driver' ? 'conducteur' : 'passager'}`);
    toggle.props.onPress();
    assert.equal(sheet().props.isDriver, mode === 'driver');
    assert.equal(nodes(childContent()).filter(n => n.props.accessibilityRole === 'tab').length, 2);
    const afterMap = nodes(draw()).find(n => n.type === 'HomeMap');
    assert.equal(afterMap.type, beforeMap.type); assert.equal(afterMap.key, beforeMap.key);
    assert.equal(nodes(draw()).find(n => n.type === 'HomeDriverSetupReminder').props.enabled, mode === 'driver');
    assert.equal(nodes(draw()).find(n => n.type === 'HomeRequestModal').props.enabled, false);
  }
  assert.equal(nodes(childContent()).some(n => n.type === 'Earnings'), false);
  assert.equal(nodes(childContent()).find(n => n.type === 'Location').props.background, undefined);
  assert.deepEqual(calls, []); assert.equal(context.isDriver, false);
  // An accepted/ongoing course cannot disappear behind the presentation choice.
  sheet().props.onSelectMode('passenger'); home.acceptedDriverCourse = { trip: { id: 'accepted' } };
  assert.ok(nodes(draw()).some(n => n.type === 'HomeAcceptedDriverCourseSheet'));
  assert.equal(nodes(draw()).find(n => n.type === 'HomeDriverSetupReminder').props.enabled, false);
  home.activeHomeTrip = { id: 'active' };
  assert.ok(nodes(draw()).some(n => n.type === 'HomeOngoingTripSheet'));
});
