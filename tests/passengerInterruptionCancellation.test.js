const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const request = { id: 'stop', status: 'pending', bookingId: 'booking', passengerId: 'passenger', tripId: 'trip' };
const booking = { id: 'booking', tripId: 'trip', passengerId: 'passenger', status: 'accepted', pickedUp: true,
  interruptionRequest: request, paymentAmount: 8000, paymentStatus: 'pending' };
const response = { ...booking, interruptionRequest: null };
const tick = () => new Promise(resolve => setImmediate(resolve));

function fixture() {
  const hooks = hookHarness(), sent = [], dialogs = [], commits = [], reads = [];
  const { usePassengerInterruptionCancellation: useModel } = loader({ react: hooks.react })('hooks/passenger-navigation/usePassengerInterruptionCancellation.ts');
  const props = { booking: structuredClone(booking), trip: { id: 'trip', status: 'ongoing' }, isScreenActive: true,
    cancellation: { passengerId: 'passenger', enabled: true,
      cancel: input => { sent.push(input); return { unwrap: async () => response }; },
      commit: (...args) => commits.push(args) },
    showDialog: d => dialogs.push(d), refetchBooking: async () => reads.push('booking'), refetchTrip: async () => reads.push('trip') };
  const render = () => hooks.render(() => useModel(props));
  const confirm = () => { render().openCancelPassengerInterruptionDialog(); return dialogs.at(-1).actions[0].onPress(); };
  return { hooks, props, sent, dialogs, commits, reads, render, confirm };
}

test('withdrawal requires explicit confirmation; keeping the request does nothing', () => {
  const f = fixture(); f.render().openCancelPassengerInterruptionDialog();
  const dialog = f.dialogs[0];
  assert.equal(dialog.autoDismiss, false); assert.equal(dialog.actions.length, 2);
  assert.equal(dialog.actions[1].label, 'Garder la demande'); assert.equal(dialog.actions[1].onPress, undefined);
  assert.equal(f.sent.length, 0); f.hooks.unmount();
});

test('successful cancellation targets the shown request, commits immediately and hides stale pending state', async () => {
  const f = fixture(); f.props.refetchTrip = () => new Promise(() => {});
  f.props.refetchBooking = () => { throw new Error('offline read'); };
  await f.confirm(); await tick();
  assert.deepEqual(f.sent, [{ bookingId: 'booking', requestId: 'stop' }]);
  assert.deepEqual(f.commits, [[response, booking]]);
  assert.equal(f.render().passengerInterruptionCancelled, true);
  assert.equal(f.render().canCancelPassengerInterruption, false);
  f.render().openCancelPassengerInterruptionDialog(); assert.equal(f.dialogs.length, 1);
  assert.equal(f.render().isCancellingPassengerInterruption, false);
  f.hooks.unmount();
});

test('double taps and an already acknowledged callback send only one mutation', async () => {
  const f = fixture(); let finish;
  f.props.cancellation.cancel = input => { f.sent.push(input); return { unwrap: () => new Promise(r => { finish = r; }) }; };
  f.render().openCancelPassengerInterruptionDialog(); const action = f.dialogs[0].actions[0].onPress;
  const work = action(); await action();
  assert.equal(f.render().isCancellingPassengerInterruption, true); assert.equal(f.sent.length, 1);
  finish(response); await work; await action(); assert.equal(f.sent.length, 1); f.hooks.unmount();
});

for (const scenario of ['offline', 'background', 'otherAccount', 'replacement', 'dropoff', 'confirmed', 'completed', 'notBoarded', 'unmount']) {
  test(`an old confirmation cannot withdraw after ${scenario}`, async () => {
    const f = fixture(); f.render().openCancelPassengerInterruptionDialog(); const action = f.dialogs[0].actions[0].onPress;
    if (scenario === 'offline') f.props.cancellation.enabled = false;
    if (scenario === 'background') f.props.isScreenActive = false;
    if (scenario === 'otherAccount') f.props.cancellation.passengerId = 'other';
    if (scenario === 'replacement') f.props.booking.interruptionRequest = { ...request, id: 'new-stop' };
    if (scenario === 'dropoff') f.props.booking.droppedOff = true;
    if (scenario === 'confirmed') f.props.booking.interruptionRequest.status = 'confirmed';
    if (scenario === 'completed') f.props.trip.status = 'completed';
    if (scenario === 'notBoarded') f.props.booking.pickedUp = false;
    if (scenario === 'unmount') f.hooks.unmount(); else f.render();
    await action(); assert.equal(f.sent.length, 0); f.hooks.unmount();
  });
}

test('driver confirmation winning the race or a network failure keeps the request unacknowledged and refreshes', async () => {
  for (const status of [409, 'FETCH_ERROR']) {
    const f = fixture(); f.props.cancellation.cancel = () => ({ unwrap: async () => { throw { status, data: { message: 'La demande a déjà été traitée.' } }; } });
    await f.confirm(); await tick();
    assert.equal(f.commits.length, 0); assert.equal(f.render().passengerInterruptionCancelled, false);
    assert.deepEqual(f.reads.sort(), ['booking', 'trip']); assert.equal(f.dialogs.at(-1).title, 'Annulation non confirmée');
    f.hooks.unmount();
  }
});

test('late response cannot affect a replacement request, another account or an unmounted screen', async () => {
  for (const change of ['request', 'account', 'unmount']) {
    const f = fixture(); let finish;
    f.props.cancellation.cancel = () => ({ unwrap: () => new Promise(r => { finish = r; }) });
    const work = f.confirm();
    if (change === 'request') f.props.booking = { ...booking, interruptionRequest: { ...request, id: 'new-stop' } };
    if (change === 'account') f.props.cancellation = { ...f.props.cancellation, passengerId: 'other' };
    if (change === 'unmount') f.hooks.unmount(); else f.render();
    finish(response); await work;
    assert.equal(f.commits.length, 0); assert.equal(f.dialogs.length, 1); f.hooks.unmount();
  }
});

test('foreign or still pending responses are never accepted as a cancellation', async () => {
  for (const value of [{ ...response, id: 'other' }, { ...response, passengerId: 'other' }, booking,
    { ...response, interruptionRequest: { ...request, id: 'other', passengerId: 'other' } }]) {
    const f = fixture(); f.props.cancellation.cancel = () => ({ unwrap: async () => value });
    await f.confirm(); assert.equal(f.commits.length, 0); assert.equal(f.render().passengerInterruptionCancelled, false); f.hooks.unmount();
  }
});

test('API sends the exact request id and remains compatible with the old booking-id argument', () => {
  const build = loader({ './bookingMapper': { mapServerBookingToClient: x => x } })('store/api/booking/confirmDropoffByPassenger.endpoints.ts').buildConfirmDropoffByPassengerEndpoints;
  const endpoint = build({ query: x => x, mutation: x => x }).cancelPassengerTripInterruption;
  assert.deepEqual(endpoint.query({ bookingId: 'booking', requestId: 'stop' }).body, { requestId: 'stop' });
  assert.deepEqual(endpoint.query('booking').body, {});
  assert.ok(endpoint.invalidatesTags(undefined, {}, { bookingId: 'booking', requestId: 'stop' }).some(t => t.type === 'Booking' && t.id === 'booking'));
});

test('cache cancellation is account/request scoped and cannot overwrite financial, arrival or other passengers state', () => {
  const patched = [], state = { auth: { user: { id: 'passenger' } } };
  // Each cached endpoint gets its own shape, as in RTK Query.
  const detail = structuredClone(booking), other = { ...booking, id: 'other' };
  const newer = { ...booking, interruptionRequest: { ...request, id: 'new-stop' } };
  const finished = { ...booking, droppedOff: true };
  const api = { util: { updateQueryData: (name, _id, mutate) => () => {
    patched.push(name); mutate(name === 'getBookingById' ? detail : [other, newer, finished]);
  } } };
  const apply = loader({ '../bookingApi': { bookingApi: api } })('store/api/booking/passengerInterruptionCancellationCache.ts').applyPassengerInterruptionCancellation;
  const dispatch = action => action();
  apply({ ...response, paymentAmount: 1, droppedOff: true }, booking, 'passenger')(dispatch, () => state);
  assert.equal(detail.interruptionRequest, null); assert.equal(detail.paymentAmount, 8000); assert.equal(detail.droppedOff, undefined);
  assert.equal(newer.interruptionRequest.id, 'new-stop'); assert.equal(other.interruptionRequest.status, 'pending'); assert.equal(finished.interruptionRequest.status, 'pending');
  assert.equal(patched.length, 5); patched.length = 0;
  state.auth.user.id = 'other'; apply(response, booking, 'passenger')(dispatch, () => state);
  assert.equal(patched.length, 0);
});
