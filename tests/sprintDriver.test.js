const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const native = { Text: 'Text', View: 'View', TouchableOpacity: 'Button', ScrollView: 'Scroll',
  Platform: { OS: 'ios' }, StyleSheet: { create: value => value } };
const mocks = { 'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' } };
const nodes = element => Array.isArray(element) ? element.flatMap(nodes)
  : React.isValidElement(element) ? [element, ...nodes(element.props.children)] : [];

test('nearest upcoming publication ignores orders, passengers, old and foreign trips without changing the cache', () => {
  const { nextDriverPublication } = loader(mocks)('features/home/homeDriverTripPriority.ts');
  const now = Date.UTC(2026, 11, 27);
  const trip = (hours, extra) => ({ driverId: 'driver', status: 'upcoming',
    departureTime: new Date(now + hours * 3600000).toISOString(), ...extra });
  const first = trip(6);
  const trips = Object.freeze([trip(12), trip(2, { tripRequestId: 'order' }), trip(-1), trip(0, { startedAt: 'paused' }),
    trip(1, { driverId: 'someone' }), trip(4, { status: 'cancelled' }), trip(1, { driver: { id: 'another' } }), first]);
  assert.equal(nextDriverPublication(trips, 'driver', now), first);
  assert.equal(nextDriverPublication(trips, undefined, now), undefined);
});

test('driver can open all publications or one upcoming trip; passenger preview sees neither', () => {
  const { HomeTripsSheet } = loader({ ...mocks,
    '@/components/location/LocationAccessBanner': { LocationAccessBanner: 'Banner' },
    './HomeDriverEarnings': { HomeDriverEarnings: 'Earnings' },
    './SwipeableHomePriority': { SwipeableHomePriority: 'Swipe' },
    './HomeSheetFrame': { HomeSheetFrame: 'SheetFrame' },
    './DriverPauseReminder': { DriverPauseReminder: 'PauseReminder' },
  })('components/home/HomeTripsSheet.tsx');
  const routes = [];
  const props = { isDriver: true, driverAccount: true, effectiveTripsSheetOpen: true, availableDriverRequests: [],
    hiddenHomePriorities: {}, latestTrips: [], bookedTripIds: new Set(), router: { push: route => routes.push(route) },
    nextPublication: { id: 'pub', departure: { name: 'Goma' }, arrival: { name: 'Bukavu' }, departureTime: '2030-01-01T09:00:00Z' } };
  const find = extra => nodes(HomeTripsSheet.type({ ...props, ...extra })).filter(n => n.type === 'Button' &&
    nodes(n.props.children).some(v => v.props.children === 'Mes trajets publiés' || v.props.children?.includes?.('Goma')));
  for (const link of find({})) link.props.onPress();
  assert.equal(routes[0].pathname, '/(tabs)/trips');
  assert.ok(routes[0].params.publications);
  assert.equal(routes[1], '/trip/pub');
  assert.equal(find({ driverAccount: false }).length, 0);
  assert.equal(find({ isDriver: false }).length, 0);
  assert.equal(find({ nextPublication: undefined }).length, 1);
  const empty = nextPublication => nodes(HomeTripsSheet.type({ ...props, nextPublication }))
    .some(n => n.props.children === 'Aucun départ prévu');
  assert.equal(empty(undefined), false, 'loading or offline is not an empty result');
  assert.equal(empty(null), true);
});

test('active rides lock the switch, preserve network indicators and allow changes after completion', () => {
  const hooks = hookHarness();
  const store = { auth: { user: { id: 'driver' } }, zwangaApi: { config: { online: true } } };
  const { DriverAvailabilitySwitch } = loader({ ...mocks, react: { ...React, ...hooks.react },
    'react-native': { ...native, Switch: 'Switch' },
    '@/store/hooks': { useAppSelector: select => select(store) },
    '@/services/tokenSession': { getTokenSessionVersion: () => 1 },
    '@/store/api/driverDispatchApi': { useSetDriverPresenceMutation: () => [assert.fail, { isLoading: false }] },
    '@/features/home/changeDriverAvailability': { changeDriverAvailability: assert.fail },
    '@/features/home/HomeHeader.styles': { styles: {} },
  })('components/home/DriverAvailabilitySwitch.tsx');
  const routes = [];
  const render = activeTripId => nodes(hooks.render(() => DriverAvailabilitySwitch({
    onOpenTrip: id => routes.push(id),
    active: true, data: { enabled: true, activeTripId, driverOnline: true },
  })));
  assert.equal(render('trip').some(node => node.type === 'Switch'), false);
  render('trip').find(node => node.type === 'Button').props.onPress();
  assert.deepEqual(routes, ['trip']);
  store.zwangaApi.config.online = false;
  assert.ok(render('trip').some(node => node.props.children === 'Réseau indisponible'));
  store.zwangaApi.config.online = true;
  assert.equal(render(null).find(node => node.type === 'Switch').props.disabled, false);
  hooks.unmount();
});

test('a paused published trip remains active and the history includes cancelled and finished trips', () => {
  const hooks = hookHarness();
  const { useTripsListData } = loader({ react: hooks.react })('hooks/trips/useTripsListData.ts');
  const trip = { departureTime: '2020-01-01T12:00:00Z', startedAt: '2020-01-01T12:05:00Z' };
  const myTrips = ['upcoming', 'completed', 'cancelled'].map(status => ({ ...trip, status }));
  const list = hooks.render(() => useTripsListData({ mainTab: 'published', subTab: 'upcoming',
    myTrips, recurringTemplates: [], searchQuery: '' }));
  assert.deepEqual(list.upcomingTrips, [myTrips[0]]);
  assert.deepEqual(list.completedTrips, myTrips.slice(1));
  hooks.unmount();
});
