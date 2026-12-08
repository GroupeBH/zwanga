const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

function detail() {
  const hooks = hookHarness();
  const future = '2099-01-01T12:00:00Z';
  const env = { id: 'trip', focused: true, active: true, user: { id: 'driver' },
    stored: undefined, cached: undefined, error: undefined, bookings: undefined,
    server: { id: 'trip', driverId: 'driver', status: 'upcoming', departureTime: future, availableSeats: 4 },
    calls: [], reads: 0 };
  const refetch = () => { env.reads++; env.cached = { ...env.server }; return Promise.resolve({ data: env.cached }); };
  const { useTripDetailData } = loader({
    react: hooks.react,
    '../../features/trip-detail/tripDetailModel': { pointToLatLng: () => null },
    '@/components/ui/DialogProvider': { useDialog: () => ({ showDialog() {} }) },
    '@/hooks/useIdentityCheck': { useIdentityCheck: () => ({}) },
    '@/hooks/useUserLocation': { useUserLocation: () => ({}) },
    '@/store/api/tripApi': {
      tripApi: { endpoints: { getTripById: { select: () => () => ({ data: env.cached, error: env.error }) } } },
      useGetTripByIdQuery: (id, options) => {
        env.calls.push({ id, ...options });
        return { data: env.cached, error: env.error, refetch };
      },
    },
    '@/store/api/bookingApi': {
      useGetMyActivityBookingsQuery: () => ({}), useGetMyBookingsForTripQuery: () => ({}),
      useGetTripBookingsQuery: () => ({ currentData: env.bookings }),
    },
    '@/store/hooks': { useAppSelector: selector => selector(env) },
    '@/store/selectors': { selectUser: state => state.user, selectTripById: () => state => state.stored },
    '@react-navigation/native': { useIsFocused: () => env.focused },
    '@/hooks/useAppIsActive': { useAppIsActive: () => env.active },
    'expo-router': { useRouter: () => ({}), useLocalSearchParams: () => ({ id: env.id }) },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({}) },
    'react-native': { useWindowDimensions: () => ({ height: 800 }) },
  })('hooks/trip-detail/useTripDetailData.ts');
  return Object.assign(env, { hooks, render: () => hooks.render(useTripDetailData), poll: refetch });
}

test('notification entry absent from the trips slice refreshes authoritative capacity after remote cancellation', async () => {
  const app = detail();
  app.render(); assert.equal(app.calls.at(-1).pollingInterval, 0);
  await app.poll(); // Initial endpoint response: the secondary list remains empty.
  app.bookings = [];
  assert.equal(app.render().trip.availableSeats, 4);
  assert.equal(app.stored, undefined);
  assert.equal(app.calls.at(-1).pollingInterval, 60_000);
  app.server = { ...app.server, availableSeats: 3 };
  app.bookings = [{ id: 'booking', tripId: 'trip', status: 'accepted', numberOfSeats: 1 }];
  app.render(); await settle();
  assert.equal(app.render().trip.availableSeats, 3);
  const before = app.reads;
  // Passenger cancels on another device. The driver learns this through its booking feed.
  app.server = { ...app.server, availableSeats: 4 };
  app.bookings = [{ ...app.bookings[0], status: 'cancelled' }];
  assert.equal(app.render().trip.availableSeats, 3, 'never invent client-side seat arithmetic');
  await settle();
  assert.equal(app.render().trip.availableSeats, 4);
  assert.equal(app.reads, before + 1);
  app.bookings = app.bookings.map(b => ({ ...b, updatedAt: 'new timestamp' }));
  app.render(); await settle(); assert.equal(app.reads, before + 1, 'unchanged list must not create a read loop');
  app.hooks.unmount();
});

test('trip polling still reconciles capacity if the booking notification is lost', async () => {
  const app = detail();
  app.cached = { ...app.server, availableSeats: 3 };
  app.render(); assert.equal(app.calls.at(-1).pollingInterval, 60_000);
  await app.poll(); // The existing 60-second scheduler's next read, no event dependency.
  assert.equal(app.render().trip.availableSeats, 4);
  app.hooks.unmount();
});

test('polling follows current endpoint status, pauses on blur/background and refuses stale/forbidden data', () => {
  const app = detail();
  app.stored = { ...app.server, status: 'completed' };
  app.cached = { ...app.server, status: 'ongoing' };
  app.render(); assert.equal(app.calls.at(-1).pollingInterval, 15_000);
  for (const key of ['focused', 'active']) {
    app[key] = false; app.render();
    assert.equal(app.calls.at(-1).skip, true); assert.equal(app.calls.at(-1).pollingInterval, 0);
    app[key] = true;
  }
  app.stored = { ...app.server };
  for (const status of ['completed', 'cancelled']) {
    app.cached = { ...app.server, status }; app.render(); assert.equal(app.calls.at(-1).pollingInterval, 0);
  }
  app.cached = { ...app.server, departureTime: '2000-01-01T00:00:00Z' };
  app.render(); assert.equal(app.calls.at(-1).pollingInterval, 0);
  app.cached = { ...app.server };
  for (const status of [401, 403, 404, 410]) {
    app.error = { status }; assert.equal(app.render().trip, undefined);
    assert.equal(app.calls.at(-1).pollingInterval, 0);
  }
  app.error = { status: 'FETCH_ERROR' }; app.render(); assert.equal(app.calls.at(-1).pollingInterval, 60_000);
  app.error = undefined; app.id = 'another-trip';
  assert.equal(app.render().trip, undefined); assert.equal(app.calls.at(-1).pollingInterval, 0);
  app.hooks.unmount();
});

test('capacity reconciliation ignores reorder, GPS, other trips and unresolved data, resumes after background', async () => {
  const hooks = hookHarness(), reads = [];
  const { useTripDetailCapacityRefresh } = loader({ react: hooks.react })('hooks/trip-detail/useTripDetailCapacityRefresh.ts');
  const a = { id: 'a', tripId: 'trip', status: 'accepted', numberOfSeats: 1 };
  const b = { ...a, id: 'b' };
  const props = { scope: 'driver:trip', tripId: 'trip', enabled: true, bookings: [a, b], refetchTrip: () => { reads.push(1); } };
  const render = () => hooks.render(() => useTripDetailCapacityRefresh(props));
  render();
  props.bookings = [{ ...b, passengerLocationUpdatedAt: 'new GPS' }, a, { ...a, id: 'foreign', tripId: 'other' }];
  render(); await settle(); assert.equal(reads.length, 0);
  props.bookings = undefined; render();
  props.bookings = [a, b]; render(); await settle(); assert.equal(reads.length, 0);
  props.enabled = false; props.bookings = [a]; render(); await settle(); assert.equal(reads.length, 0);
  props.enabled = true; render(); await settle(); assert.equal(reads.length, 1);
  props.bookings = [{ ...a, numberOfSeats: 2 }]; render(); await settle(); assert.equal(reads.length, 2);
  props.scope = 'other-driver:trip'; props.bookings = []; render(); await settle(); assert.equal(reads.length, 2);
  props.bookings = [a]; render(); hooks.unmount(); await settle(); assert.equal(reads.length, 2, 'ignore queued refresh after unmount');
});

test('local booking decision refreshes trip and bookings together, not while the screen is covered', async () => {
  const hooks = hookHarness(), reads = [];
  const { useTripDetailActivity } = loader({ react: hooks.react })('hooks/trip-detail/useTripDetailActivity.ts');
  const props = { isScreenActive: true, tripId: 'trip', trip: { id: 'trip', status: 'upcoming' },
    refetchTrip: () => reads.push('trip'), refetchMyBookings: () => reads.push('mine'), refetchTripBookings: () => reads.push('driver'),
    presentedTripDetailAutoProgressKeysRef: { current: new Set() }, highestTripDetailAutoProgressPriorityRef: { current: new Map() },
    tripDetailBookingStateRef: { current: new Map() }, stopWatchingRef: { current() {} }, requestLocationRef: { current() {} },
  };
  hooks.render(() => useTripDetailActivity(props)).refreshBookingLists(); await settle();
  assert.deepEqual(reads, ['trip', 'mine', 'driver']);
  props.isScreenActive = false;
  hooks.render(() => useTripDetailActivity(props)).refreshBookingLists(); await settle();
  assert.equal(reads.length, 3); hooks.unmount();
});
