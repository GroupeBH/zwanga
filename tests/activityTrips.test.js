const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { mapActivityTrip } = loader()('store/api/trip/activityTripMapper.ts');

test('a server expiry after a pause is historical in compact and legacy driver lists', () => {
  const hooks = require('./helpers/hookHarness.cjs').hookHarness();
  const load = loader({ react: hooks.react });
  const { mapActivityTrips } = load('store/api/trip/activityTripMapper.ts');
  const { useTripsListData } = load('hooks/trips/useTripsListData.ts');
  const { isHistoricalTrip } = load('utils/rideHistory.ts');
  const paused = { id: 'paused', driverId: 'driver', status: 'upcoming',
    departureDate: '2020-01-01T08:00:00Z', startedAt: '2020-01-01T08:05:00Z' };
  const items = [paused, { ...paused, id: 'expired', status: 'expired' },
    { ...paused, id: 'flag', isExpired: true }, { ...paused, id: 'active', status: 'ongoing' },
    { ...paused, id: 'dated', expiredAt: '2020-01-01T15:10:00Z' }];
  for (const response of [items, { format: 'driver-activity-v1', drivers: {}, items }]) {
    const myTrips = mapActivityTrips(response);
    assert.equal(myTrips[1].status, 'expired');
    assert.equal(myTrips[1].isExpired, true);
    assert.equal(myTrips[1].startedAt, paused.startedAt);
    assert.equal(myTrips[1].canReprogram, false);
    assert.deepEqual(myTrips.map(t => isHistoricalTrip(t)), [false, true, true, false, true]);
    const list = hooks.render(() => useTripsListData({ mainTab: 'published', subTab: 'upcoming',
      myTrips, recurringTemplates: [], searchQuery: '' }));
    assert.deepEqual(list.upcomingTrips.map(t => t.id), ['paused', 'active']);
    assert.deepEqual(list.completedTrips.map(t => t.id), ['expired', 'flag', 'dated']);
  }
  hooks.unmount();
});

test('refresh moves the same paused publication to paged history, including with a search', () => {
  const hooks = require('./helpers/hookHarness.cjs').hookHarness();
  const { useTripsListData } = loader({ react: hooks.react })('hooks/trips/useTripsListData.ts');
  const ride = { id: 'same', driverId: 'driver', departureLocation: 'Gombe',
    departureDate: '2020-01-01T08:00:00Z', startedAt: '2020-01-01T08:05:00Z' };
  const paused = mapActivityTrip({ ...ride, status: 'upcoming' });
  const closed = mapActivityTrip({ ...ride, status: 'expired' });
  const render = (myTrips, subTab = 'upcoming') => hooks.render(() => useTripsListData({
    mainTab: 'published', subTab, myTrips, recurringTemplates: [], searchQuery: 'gombe',
    pagedHistory: subTab === 'completed',
  })).tripListData.map(row => row.trip.id);
  assert.deepEqual(render([paused]), ['same']);
  assert.deepEqual(render([closed]), []);
  assert.deepEqual(render([closed], 'completed'), ['same']);
  hooks.unmount();
});

test('old pauses returned as upcoming move to history without closing the ride or losing its bookings', () => {
  const hooks = require('./helpers/hookHarness.cjs').hookHarness();
  const load = loader({ react: hooks.react });
  const { mapActivityTrips } = load('store/api/trip/activityTripMapper.ts');
  const { useTripsListData } = load('hooks/trips/useTripsListData.ts');
  const { isHistoricalTrip } = load('utils/rideHistory.ts');
  const now = Date.now();
  const iso = delta => new Date(now - delta).toISOString();
  const day = 24 * 60 * 60 * 1000;
  const pause = { driverId: 'driver', status: 'upcoming', isExpired: false,
    departureDate: iso(150 * day), startedAt: iso(150 * day), updatedAt: iso(148 * day),
    bookings: [{ id: 'booking', status: 'accepted', numberOfSeats: 1 }] };
  const items = [
    { ...pause, id: 'old' },
    { ...pause, id: 'recent', updatedAt: iso(60_000) },
    { ...pause, id: 'active', status: 'ongoing' },
    { ...pause, id: 'new-start', startedAt: iso(10_000) },
    { ...pause, id: 'unknown', updatedAt: undefined },
  ];
  for (const response of [items, { format: 'driver-activity-v1', drivers: {}, items }]) {
    const myTrips = mapActivityTrips(response);
    assert.equal(isHistoricalTrip(myTrips[0], now), true);
    assert.equal(myTrips[0].status, 'upcoming');
    assert.equal(myTrips[0].isExpired, false);
    assert.equal(myTrips[0].reservationSummary.acceptedCount, 1);
    const boundary = { ...myTrips[0], updatedAt: iso(day) };
    assert.equal(isHistoricalTrip(boundary, now), false);
    assert.equal(isHistoricalTrip(boundary, now + 1), true);
    const render = subTab => hooks.render(() => useTripsListData({ mainTab: 'published', subTab, myTrips,
      pagedHistory: subTab === 'completed', recurringTemplates: [], searchQuery: '' }));
    assert.deepEqual(render('upcoming').tripListData.map(row => row.trip.id), ['recent', 'active', 'new-start', 'unknown']);
    assert.deepEqual(render('completed').tripListData.map(row => row.trip.id), ['old']);
  }
  hooks.unmount();
});

test('a pause leaves the open list just after 24 hours without a new server response', t => {
  const hooks = require('./helpers/hookHarness.cjs').hookHarness();
  const { useTripsListData } = loader({ react: hooks.react })('hooks/trips/useTripsListData.ts');
  const start = Date.parse('2026-07-18T17:00:00Z');
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: start + 86_400_000 - 10 });
  const myTrips = [{ id: 'paused', status: 'upcoming', startedAt: new Date(start - 5000).toISOString(),
    departureTime: new Date(start - 6000).toISOString(), updatedAt: new Date(start).toISOString() }];
  const render = () => hooks.render(() => useTripsListData({ mainTab: 'published',
    subTab: 'upcoming', myTrips, recurringTemplates: [], searchQuery: '' }));
  assert.equal(render().upcomingTrips.length, 1);
  t.mock.timers.tick(10);
  assert.equal(render().upcomingTrips.length, 1);
  t.mock.timers.tick(1);
  assert.equal(render().upcomingTrips.length, 0);
  assert.deepEqual(render().completedTrips, myTrips);
  hooks.unmount();
});

test('compact activity contract preserves all mobile decisions and supports legacy responses', () => {
  const { mapActivityTrips } = loader()('store/api/trip/activityTripMapper.ts');
  const trips = Array.from({ length: 20 }, (_, i) => ({ id: `trip-${i}`, driverId: 'driver',
    driver: { id: 'driver', firstName: 'Fixture', lastName: 'Driver', bio: 'x'.repeat(200) },
    status: 'ongoing', departureDate: '2026-11-27T10:00:00Z', pricePerSeat: 1000,
    bookings: [{ id: `booking-${i}`, passengerId: 'passenger', status: 'accepted', numberOfSeats: 1,
      paymentMode: 'electronic', paymentStatus: i % 2 ? 'pending' : 'succeeded', paymentAmount: '1000' }] }));
  const frozen = JSON.stringify(trips), compact = { format: 'driver-activity-v1', drivers: { driver: trips[0].driver },
    items: trips.map(({ driver, ...trip }) => trip) };
  assert.deepEqual(mapActivityTrips(compact), mapActivityTrips(trips));
  assert.deepEqual(Object.keys(compact.drivers), ['driver']);
  assert.ok(Buffer.byteLength(JSON.stringify(compact)) < Buffer.byteLength(frozen));
  assert.deepEqual(mapActivityTrips({ ...compact, items: [] }), []);
});

test('activity trips preserve electronic receipts and locked fares without inventing cash confirmations', () => {
  const trip = { id: 'trip', driverId: 'driver', departureLocation: 'Gombe', arrivalLocation: 'Lemba',
    departureDate: '2026-09-17T10:00:00Z', pricePerSeat: 5000, availableSeats: 2, status: 'ongoing',
    bookings: [
      { id: 'electronic', passengerId: 'passenger', numberOfSeats: 2, status: 'completed', paymentMode: 'electronic',
        paymentStatus: 'succeeded', paymentAmount: '1500', paymentCurrency: 'CDF', passenger: { id: 'passenger', firstName: 'Alice', lastName: 'A' } },
      { id: 'cash', numberOfSeats: 1, status: 'completed', paymentMode: 'cash', paymentStatus: 'not_required' },
      { id: 'unpaid', numberOfSeats: 1, status: 'accepted', paymentMode: 'electronic', paymentStatus: 'pending' },
    ] };
  const result = mapActivityTrip(trip);
  assert.equal(result.id, 'trip'); assert.equal(result.departure.name, 'Gombe');
  assert.equal(result.paymentNotices.length, 1);
  assert.deepEqual(result.paymentNotices.map(item => [item.tripId, item.bookingId, item.amount]), [
    ['trip', 'electronic', 1500],
  ]);
  assert.equal(result.paymentNotices[0].passengerName, 'Alice A');
  assert.equal(result.paymentNotices[0].mode, 'electronic');
  assert.deepEqual(mapActivityTrip({ ...trip, bookings: undefined }).paymentNotices, []);
});

test('activity reservation summary counts active bookings without depending on passenger profiles or seat count', () => {
  const trip = { id: 'trip', driverId: 'driver', status: 'upcoming', departureDate: '2026-10-09T10:00:00Z',
    bookings: [
      { id: 'pending', status: 'pending', numberOfSeats: 3 },
      { id: 'accepted', status: 'accepted', numberOfSeats: 2, passenger: null },
      ...['cancelled', 'rejected', 'completed', 'no_show'].map(status => ({ id: status, status, numberOfSeats: 1 })),
      { id: 'finished', status: 'accepted', droppedOff: true },
      { id: 'confirmed-finish', status: 'accepted', droppedOffConfirmedByPassenger: true },
    ] };
  assert.deepEqual(mapActivityTrip(trip).reservationSummary, { pendingBookingIds: ['pending'], acceptedCount: 1 });
  assert.deepEqual(mapActivityTrip({ ...trip, bookings: [] }).reservationSummary, { pendingBookingIds: [], acceptedCount: 0 });
  assert.equal(mapActivityTrip({ ...trip, bookings: undefined }).reservationSummary, undefined);
});
