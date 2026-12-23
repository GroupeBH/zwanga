const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const { normalizeDriverRideActions, driverRideActionsPollMs } = loader()('features/driver-navigation/driverRideActions.ts');

const waiting = { serverTime: new Date().toISOString(), stop: null, pickup: null,
  terms: { freeMinutes: 5, maxBillableMinutes: 55, ratePerMinute: 100 } };
const row = { bookingId: 'b', waiting, destinationChange: null };
test('foreign, missing or broken rows never suppress the individual booking reads', () => {
  const normalize = (actions, tripId = 't') => normalizeDriverRideActions({ tripId, actions },
    { tripId: 't', bookingIds: ['a', 'b'] });
  assert.deepEqual(normalize([row], 'another'), {});
  assert.deepEqual(normalize([null, { ...row, bookingId: 'c' }, { ...row, waiting: null }]), {});
  assert.deepEqual(normalize([{ ...row, waiting: { ...waiting, stop: { status: 'active' } } }]), {});
  assert.deepEqual(normalize([{ ...row, destinationChange: { id: 'd', bookingId: 'a', status: 'pending_driver',
    tripId: 't', proposedDestination: 'Street', proposedPassengerAmount: 50, previousPassengerAmount: 30,
    expiresAt: new Date(Date.now() + 30000).toISOString() } }]), {});
  assert.deepEqual(Object.keys(normalize([row, { ...row, bookingId: 'a', destinationChange: {} }])), ['b']);
});

function fixture(t) {
  const hooks = hookHarness();
  t.after(() => hooks.unmount());
  const state = { result: { isFetching: true }, online: true };
  const { useDriverRideActions } = loader({
    react: hooks.react,
    '@/hooks/useDisplayReads': {
      displayReadOptions: (enabled, interval) => ({ skip: !enabled, interval }),
      useDisplayReadsEnabled: active => active && state.online,
    },
    './baseApi': { baseApi: { injectEndpoints: ({ endpoints }) => {
      state.endpoint = endpoints({ query: value => value }).getDriverRideActions;
      return { useGetDriverRideActionsQuery(scope, opts) {
        state.scope = scope; state.opts = opts; return state.result;
      } };
    } } },
  })('store/api/driverRideActionsApi.ts');
  const booking = (id, fields) => ({ id, tripId: 't', status: 'accepted', ...fields });
  const bookings = [booking('b'), booking('a', { pickedUp: true }), booking('c', { droppedOff: true }),
    booking('d', { status: 'pending' }), booking('e', { tripId: 'another' })];
  return { state, render: (active = true, open = false, rows = bookings) => hooks.render(() =>
    useDriverRideActions({ id: 't', status: 'ongoing' }, rows, active, open)) };
}

test('one query for live bookings, keyed for realtime invalidation and suspended out of view', t => {
  const { render, state } = fixture(t);
  assert.deepEqual(Object.keys(render()), ['a', 'b']);
  assert.equal(state.endpoint.query(state.scope).url, '/bookings/trip/t/driver-actions');
  assert.deepEqual(state.endpoint.providesTags(null, null, state.scope), [
    { type: 'Booking', id: 'a' }, { type: 'Booking', id: 'b' }]);
  assert.equal(state.opts.interval, 30000);
  const data = state.endpoint.transformResponse({ tripId: 't', actions: [row] }, null, state.scope);
  state.result = { currentData: data };
  assert.equal(render(true, true), data);
  assert.equal(state.opts.interval, 15000);
  assert.equal(render(false), undefined);
  assert.equal(state.opts.skip, true);
  state.online = false;
  assert.equal(render(), undefined);
  assert.equal(state.opts.skip, true);
  state.online = true;
  assert.equal(render(true, false, [{ id: 'b', status: 'accepted', tripId: 't' }]), undefined);
  assert.equal(state.opts.skip, true);
  assert.equal(driverRideActionsPollMs(16, false), 30000);
  assert.equal(driverRideActionsPollMs(1, true), 0);
});

test('network errors allow individual reads and old servers are not polled again', t => {
  const { render, state } = fixture(t);
  state.result = { isError: true, error: { status: 'TIMEOUT_ERROR' } };
  assert.equal(render(), undefined);
  assert.equal(state.opts.skip, false);
  state.result = { isError: true, error: { status: 404 } };
  assert.equal(render(), undefined);
  assert.equal(render(), undefined);
  assert.equal(state.opts.skip, true);
});

test('real RTK cache refreshes eight bookings with one call per relevant realtime event', async t => {
  const { configureStore } = require('@reduxjs/toolkit');
  const { createApi } = require('@reduxjs/toolkit/query');
  const bookingIds = Array.from({ length: 8 }, (_, i) => 'b' + i);
  const calls = [];
  const baseApi = createApi({ reducerPath: 'actions', tagTypes: ['Booking'], endpoints: () => ({}),
    baseQuery: async args => {
      calls.push(args.url);
      return { data: { tripId: 'trip', actions: bookingIds.map(bookingId => ({ ...row, bookingId })) } };
    } });
  const load = loader({ './baseApi': { baseApi }, '@/hooks/useDisplayReads': {} });
  const { driverRideActionsApi: api } = load('store/api/driverRideActionsApi.ts');
  const { rideRealtimeTags } = load('features/notifications/rideRealtimeRefresh.ts');
  const store = configureStore({ reducer: { actions: api.reducer }, middleware: get => get().concat(api.middleware) });
  const active = store.dispatch(api.endpoints.getDriverRideActions.initiate({ tripId: 'trip', bookingIds }));
  t.after(() => { active.unsubscribe(); store.dispatch(api.util.resetApiState()); });
  assert.equal(Object.keys(await active.unwrap()).length, 8);
  const notify = async event => {
    store.dispatch(api.util.invalidateTags(rideRealtimeTags(event).filter(tag => tag.type === 'Booking')));
    await Promise.all(store.dispatch(api.util.getRunningQueriesThunk()));
  };
  await notify({ kind: 'incoming', data: { bookingId: 'foreign' } });
  assert.equal(calls.length, 1);
  await notify({ kind: 'incoming', data: { bookingId: 'b6' } });
  assert.equal(calls.length, 2);
  await notify({ kind: 'reconnected' });
  assert.deepEqual(calls, Array(3).fill('/bookings/trip/trip/driver-actions'));
  active.unsubscribe();
  await notify({ kind: 'reconnected' });
  assert.equal(calls.length, 3);
});
