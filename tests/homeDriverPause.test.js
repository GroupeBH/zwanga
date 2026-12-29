const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

const now = Date.UTC(2026, 11, 28, 8);
const iso = time => new Date(time).toISOString();
const trip = { id: 'one', driverId: 'd', status: 'upcoming', canCancelPause: true,
  startedAt: iso(now - 3600000), updatedAt: iso(now), departure: { name: 'A' }, arrival: { name: 'B' } };
const nodes = element => Array.isArray(element) ? element.flatMap(nodes)
  : React.isValidElement(element) ? [element, ...nodes(element.props.children)] : [];
const flush = () => new Promise(resolve => setImmediate(resolve));
function fixture(t) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now });
  const hooks = hookHarness(), writes = [], routes = [], storage = new Map();
  t.after(() => hooks.unmount());
  const view = loader({
    react: { ...React, ...hooks.react },
    'react-native': { StyleSheet: { create: s => s }, Text: 'Text', View: 'View', TouchableOpacity: 'Press',
      Platform: { OS: 'ios' } },
    '@react-native-async-storage/async-storage': { getItem: async k => storage.get(k), setItem: async (k, v) => storage.set(k, v) },
    '@/store/api/driverDispatchApi': { useDriverDispatchStatusQuery: () => ({ data: { activeTripId: 'one' } }) },
    '@/store/api/tripApi': { useUpdateTripMutation: () => [input => {
      writes.push(input); return { unwrap: async () => ({ status: 'cancelled' }) };
    }, { isLoading: false }] },
  })('components/home/DriverPauseReminder.tsx');
  const props = { ...view.driverPause([trip], 'd', 'one'), locked: true, driverId: 'd', openTrip: id => routes.push(id) };
  const render = () => hooks.render(() => view.PauseChoice(props));
  const button = label => nodes(render()).find(n => n.type === 'Press' && n.props.children.props.children === label);
  return { ...view, writes, storage, routes, props, render, button };
}

test('a reminder belongs to the signed-in driver, with the actual blocking pause first', t => {
  const { driverPause } = fixture(t);
  const old = { ...trip, id: 'old', startedAt: iso(now - 48 * 3600000), updatedAt: iso(now - 26 * 3600000) };
  assert.equal(driverPause([old, trip], 'd', null).trip, trip);
  assert.equal(driverPause([old, trip], 'd', old.id).trip, old);
  assert.equal(driverPause([trip], 'd', 'different'), undefined);
  assert.equal(driverPause([{ ...trip, updatedAt: iso(now + 1000) }], 'd', null).due, now + 1000 + 15 * 60000);
  for (const override of [{ driverId: 'other' }, { status: 'ongoing' }, { status: 'expired' },
    { isExpired: true }, { completedAt: iso(now) }, { status: 'cancelled' }, { startedAt: null }, { updatedAt: 'bad' }, old]) {
    assert.equal(driverPause([{ ...trip, ...override }], 'd', null), undefined);
  }
});

test('the compact home feed preserves the pause version, route and explicit cancellation permission', t => {
  const { driverPause } = fixture(t);
  const { mapActivityTrips } = loader()('store/api/trip/activityTripMapper.ts');
  const raw = { id: trip.id, driverId: 'd', status: 'upcoming', startedAt: trip.startedAt,
    updatedAt: trip.updatedAt, departureDate: trip.startedAt, departureLocation: 'A', arrivalLocation: 'B' };
  for (const flag of [true, false, undefined, 'true']) {
    const rows = mapActivityTrips({ format: 'driver-activity-v1', drivers: {}, items: [{ ...raw, canCancelPause: flag }] });
    const reminder = driverPause(rows, 'd', null);
    assert.equal(reminder.version, 'one:' + trip.updatedAt);
    assert.equal(reminder.trip.departure.name, 'A');
    assert.equal(reminder.trip.arrival.name, 'B');
    assert.equal(reminder.trip.canCancelPause === true, flag === true);
  }
});

test('a driver can defer the reminder for one hour without cancelling or changing availability', async t => {
  const f = fixture(t);
  assert.equal(f.render(), null); await flush();
  t.mock.timers.tick(15 * 60000 - 1);
  assert.equal(f.render(), null);
  t.mock.timers.tick(1);
  assert.ok(nodes(f.render()).some(n => n.props.children === 'Ce trajet bloque votre disponibilité.'));
  f.button('Plus tard · 1 h').props.onPress();
  assert.equal(f.render(), null);
  assert.equal(f.storage.size, 1);
  t.mock.timers.tick(3600000 - 1);
  assert.equal(f.render(), null);
  t.mock.timers.tick(1);
  assert.ok(f.button('Annuler le trajet'));
  assert.deepEqual(f.writes, []);
});

test('only a confirmed cancellation of this pause is sent once, even on double tap', async t => {
  const f = fixture(t);
  f.render(); await flush(); t.mock.timers.tick(16 * 60000);
  f.button('Annuler le trajet').props.onPress();
  f.button('Retour').props.onPress();
  assert.equal(f.writes.length, 0);
  f.button('Annuler le trajet').props.onPress();
  const send = f.button('Confirmer').props.onPress;
  await Promise.all([send(), send()]);
  assert.deepEqual(f.writes, [{ id: trip.id, updates: { status: 'cancelled', expectedPauseUpdatedAt: trip.updatedAt } }]);
  assert.equal(f.render(), null);
});

test('a request, a protected boarding or a legacy server only offers the safe management screen', async t => {
  const f = fixture(t);
  f.render(); await flush(); t.mock.timers.tick(16 * 60000);
  for (const extra of [{ tripRequestId: 'order' }, { canCancelPause: false }, { canCancelPause: undefined }]) {
    f.props.trip = { ...trip, ...extra };
    assert.equal(f.button('Annuler le trajet'), undefined);
    await f.button('Gérer le trajet').props.onPress();
  }
  assert.deepEqual(f.routes, ['one', 'one', 'one']);
  assert.deepEqual(f.writes, []);
});

test('driver availability is rechecked after changes to passengers or cancellation, including lost replies', () => {
  const load = loader({ './tripMapper': {}, './bookingMapper': {} });
  const builder = { query: v => v, mutation: v => v };
  const endpoints = {
    ...load('store/api/trip/getTrips.endpoints.ts').buildGetTripsEndpoints(builder),
    ...load('store/api/booking/createBooking.endpoints.ts').buildCreateBookingEndpoints(builder),
    ...load('store/api/booking/confirmDropoffByPassenger.endpoints.ts').buildConfirmDropoffByPassengerEndpoints(builder),
  };
  for (const name of ['updateTrip', 'confirmDropoff', 'cancelBooking', 'updateBookingStatus', 'confirmPassengerTripInterruption']) {
    for (const result of [undefined, { id: 'b', tripId: 't' }]) {
      const tags = endpoints[name].invalidatesTags(result, undefined, { id: 't', updates: { status: 'cancelled' } });
      assert.ok(tags.some(tag => tag.type === 'DriverDispatch' && tag.id === 'PRESENCE'), name);
    }
  }
});
