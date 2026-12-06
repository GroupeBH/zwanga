const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

const model = loader()('features/ride-waiting/rideWaitingModel.ts');
const plain = value => value.replace(/\s/g, ' ');
const tick = () => new Promise(resolve => setImmediate(resolve));
const NOW = Date.parse('2026-12-05T10:00:00.000Z');
const at = (minutes, seconds = 0) => new Date(NOW + minutes * 60_000 + seconds * 1000).toISOString();
const TERMS = { freeMinutes: 5, ratePerMinute: 100, maxBillableMinutes: 55 };
const stop = (patch = {}) => ({ id: 's1', kind: 'stop', status: 'active', note: null, requestedAt: at(-1), expiresAt: at(9), respondedAt: at(0),
  declineReason: null, startedAt: at(0), endedAt: null, endReason: null, freeMinutes: 5, ratePerMinute: '100.00', maxBillableMinutes: 55,
  billableMinutes: 0, feeAmount: '0.00', feeStatus: 'none', feeNotChargedReason: null, currency: 'CDF', ...patch });
const waiting = (patch = {}) => ({ serverTime: at(0), terms: { ...TERMS, currency: 'CDF' }, totalFeeAmount: 0, pickup: null, stop: null,
  stops: [], separations: [], canRequestStop: true, requestBlockedReason: null, ...patch });
const onboard = (patch = {}) => ({ id: 'b1', tripId: 't1', status: 'accepted', pickedUp: true, droppedOff: false, ...patch });

test('the server answer is read strictly: numeric strings accepted, an unreadable open stop never becomes "no stop"', () => {
  const value = model.normalizeBookingWaiting(waiting({ totalFeeAmount: '700.00', stop: stop(), stops: [stop()] }), NOW - 4000);
  assert.equal(value.clockOffsetMs, 4000, 'timers follow the server clock, not the phone clock');
  assert.equal(value.totalFeeAmount, 700);
  assert.deepEqual(value.stop.terms, TERMS);
  assert.equal(value.lastStop.id, 's1');
  assert.equal(value.canRequestStop, true);

  const closed = model.normalizeBookingWaiting(waiting({ stops: [stop({ status: 'ended', endedAt: at(8), feeAmount: '300.00', billableMinutes: 3, feeStatus: 'charged' })] }), NOW);
  assert.equal(closed.stop, null);
  assert.equal(closed.lastStop.feeAmount, 300);

  const broken = model.normalizeBookingWaiting(waiting({ stop: stop({ startedAt: null }) }), NOW);
  assert.equal(broken.stop, null);
  assert.equal(broken.canRequestStop, false, 'a running stop that cannot be timed blocks a second request');
  for (const invalid of [null, 'x', [], {}, waiting({ serverTime: 'now' }), waiting({ terms: null }), waiting({ terms: { freeMinutes: 5 } })]) {
    assert.equal(model.normalizeBookingWaiting(invalid, NOW), null);
  }
  for (const invalid of [null, {}, stop({ id: '' }), stop({ status: 'paused' }), stop({ ratePerMinute: '' }),
    stop({ status: 'requested', expiresAt: null })]) assert.equal(model.normalizeBookingStop(invalid), null);
});

test('the pickup wait is read while the driver waits and once it is settled, with its own recorded terms', () => {
  const live = model.normalizeBookingWaiting(waiting({ pickup: { status: 'waiting', driverArrivedAt: at(-7), startedAt: at(-6),
    freeUntil: at(-1), billingEndsAt: at(54), estimate: { elapsedSeconds: 360, billableMinutes: 1, feeAmount: 100 } } }), NOW);
  assert.deepEqual(live.pickup, { status: 'waiting', startedAt: at(-6), terms: TERMS, billableMinutes: 0, feeAmount: 0, feeStatus: 'none', feeNotChargedReason: null });
  const settled = model.normalizeBookingWaiting(waiting({ pickup: { ...stop({ kind: 'pickup', status: 'ended', feeAmount: '800.00',
    billableMinutes: 8, feeStatus: 'charged', freeMinutes: 3 }), status: 'settled' } }), NOW);
  assert.equal(settled.pickup.status, 'settled');
  assert.equal(settled.pickup.terms.freeMinutes, 3);
  assert.equal(settled.pickup.feeAmount, 800);
  assert.equal(model.normalizeBookingWaiting(waiting({ pickup: { status: 'waiting' } }), NOW).pickup, null);
});

test('the displayed fee follows the server rule: five free minutes, then each complete minute, up to the ceiling', () => {
  const progress = (minutes, seconds = 0) => model.waitProgress(at(0), NOW + minutes * 60_000 + seconds * 1000, TERMS);
  assert.deepEqual(progress(0), { elapsedSeconds: 0, freeSecondsLeft: 300, billableMinutes: 0, feeAmount: 0, capped: false });
  assert.deepEqual(progress(5, 59), { elapsedSeconds: 359, freeSecondsLeft: 0, billableMinutes: 0, feeAmount: 0, capped: false });
  assert.equal(progress(6).feeAmount, 100);
  assert.equal(progress(12, 20).feeAmount, 700);
  assert.deepEqual(progress(300), { elapsedSeconds: 3600, freeSecondsLeft: 0, billableMinutes: 55, feeAmount: 5500, capped: true });
  assert.equal(model.waitProgress(at(5), NOW, TERMS).feeAmount, 0, 'a start in the future is not a negative wait');
  assert.equal(model.waitProgress(at(0), NOW + 10 * 60_000, { freeMinutes: 2, ratePerMinute: 50, maxBillableMinutes: 5 }).feeAmount, 250);
  assert.equal(model.serverNow({ clockOffsetMs: -90_000 }, NOW), NOW - 90_000);
  assert.equal(model.serverNow(null, NOW), NOW);
  assert.equal(plain(model.termsSentence(TERMS)), '5 minutes gratuites, puis 100 FC par minute');
});

test('the running timer says what is free, what is being charged and to whom', () => {
  const free = model.runningWaitText(at(0), NOW + 108_000, TERMS, 'passenger');
  assert.deepEqual({ ...free, text: plain(free.text) }, { elapsed: '1:48', paid: false, fee: 0, text: 'Gratuit encore 3:12, puis 100 FC par minute.' });
  const paid = model.runningWaitText(at(0), NOW + 8 * 60_000 + 5000, TERMS, 'passenger');
  assert.equal(paid.paid, true); assert.equal(paid.fee, 300); assert.equal(paid.elapsed, '8:05');
  assert.match(plain(paid.text), /Attente payante : 100 FC par minute · 300 FC ajoutés à votre prix/);
  assert.match(plain(model.runningWaitText(at(0), NOW + 8 * 60_000, TERMS, 'driver').text), /300 FC à la charge du passager/);
  const capped = model.runningWaitText(at(0), NOW + 5 * 3600_000, TERMS, 'passenger');
  assert.equal(capped.elapsed, '60:00');
  assert.match(plain(capped.text), /Plafond atteint : 5 500 FC/);
});

test('a closed stop states exactly what was added to the price, or why nothing was', () => {
  const ended = patch => stop({ status: 'ended', endedAt: at(-1), endReason: 'passenger_returned', ...patch });
  const view = (last, payer = 'passenger', dismissed) =>
    model.stopResult(model.normalizeBookingWaiting(waiting({ stops: [last] }), NOW), NOW, payer, dismissed);
  const charged = view(ended({ billableMinutes: 7, feeAmount: '700.00', feeStatus: 'charged' }));
  assert.equal(charged.tone, 'success');
  assert.equal(charged.title, 'Arrêt terminé · Passager de retour');
  assert.equal(plain(charged.message), '7 minutes payantes : 700 FC ajoutés au prix du trajet.');
  assert.equal(plain(view(ended({ billableMinutes: 1, feeAmount: 100, feeStatus: 'charged' }), 'driver').message), '1 minute payante : 100 FC ajoutés au prix du passager.');
  assert.match(view(ended({ endReason: 'vehicle_moved' })).title, /Le véhicule est reparti/);
  assert.match(view(ended({})).message, /Aucun frais/);
  assert.match(plain(view(ended({ billableMinutes: 3, feeAmount: 300, feeStatus: 'not_charged', feeNotChargedReason: 'payment_started' })).message),
    /300 FC non ajoutés : le règlement du trajet avait déjà commencé/);

  const declined = view(stop({ status: 'declined', startedAt: null, respondedAt: at(-2), declineReason: 'Arrêt impossible ici' }));
  assert.equal(declined.tone, 'warning');
  assert.match(declined.message, /Motif : Arrêt impossible ici\. Le trajet continue, sans frais\./);
  assert.match(view(stop({ status: 'expired', startedAt: null, respondedAt: at(-2) })).message, /n’a pas répondu à temps/);
  assert.equal(view(stop({ status: 'declined', startedAt: null, respondedAt: at(-2) }), 'driver'), null, 'the driver made the refusal');

  assert.equal(view(ended({})).stop.id, 's1');
  assert.equal(view(ended({}), 'passenger', 's1'), null, 'dismissed once');
  assert.equal(view(ended({ endedAt: at(-11) })), null, 'older than ten minutes is history');
  assert.equal(view(stop({ status: 'cancelled', startedAt: null })), null);
  assert.equal(view(stop()), null, 'a running stop is not an outcome');
});

test('only bookings of an ongoing trip are watched, at a pace the server allows', () => {
  const trip = { status: 'ongoing' };
  assert.equal(model.isWaitingWatchedBooking(onboard(), trip), true);
  assert.equal(model.isWaitingWatchedBooking(onboard({ pickedUp: false }), trip), true, 'the driver may be waiting at the pickup point');
  assert.equal(model.isWaitingWatchedBooking(onboard({ droppedOff: true }), trip), false);
  assert.equal(model.isWaitingWatchedBooking(onboard({ status: 'pending' }), trip), false);
  assert.equal(model.isWaitingWatchedBooking(onboard(), { status: 'upcoming' }), false);
  assert.equal(model.isWaitingWatchedBooking(null, trip), false);
  assert.equal(model.driverWaitingPollMs(0, true), 0);
  assert.equal(model.driverWaitingPollMs(1, false), 30_000);
  assert.equal(model.driverWaitingPollMs(1, true), 15_000);
  for (const count of [1, 4, 8, 14, 30]) for (const open of [true, false]) {
    assert.ok(count * 60_000 / model.driverWaitingPollMs(count, open) <= 30, `${count} bookings stay at or below 30 reads per minute`);
  }
  assert.equal(model.waitingErrorCode({ status: 409, data: { code: 'BOOKING_STOP_PASSENGER_AWAY' } }), model.STOP_PASSENGER_AWAY_CODE);
  assert.equal(model.waitingErrorCode({ status: 500 }), null);
});

test('endpoints match the server routes, send only the documented fields and re-read what a fee changes', () => {
  let endpoints;
  loader({ './baseApi': { baseApi: { injectEndpoints: options => {
    endpoints = options.endpoints({ query: value => value, mutation: value => value });
    return {};
  } } } })('store/api/rideWaitingApi.ts');
  const bookingTag = { type: 'Booking', id: 'b1' };
  const ref = { bookingId: 'b1', stopId: 's1' };

  assert.equal(endpoints.getBookingWaiting.query('b1'), '/bookings/b1/waiting');
  assert.deepEqual(endpoints.getBookingWaiting.providesTags(null, null, 'b1'), [bookingTag]);
  assert.equal(endpoints.getBookingWaiting.transformResponse(null), null);
  assert.equal(endpoints.getBookingWaiting.transformResponse(waiting({ totalFeeAmount: '700.00' })).totalFeeAmount, 700);

  const request = endpoints.requestBookingStop.query({ bookingId: 'b1', note: '  Achat rapide ' });
  assert.equal(request.url, '/bookings/b1/stops'); assert.equal(request.method, 'POST'); assert.ok(request.timeout > 0);
  assert.deepEqual(request.body, { note: 'Achat rapide' });
  assert.deepEqual(endpoints.requestBookingStop.query({ bookingId: 'b1', note: '  ' }).body, {});
  assert.equal(endpoints.requestBookingStop.query({ bookingId: 'b1', note: 'x'.repeat(400) }).body.note.length, 160);
  assert.deepEqual(endpoints.requestBookingStop.invalidatesTags(undefined, { status: 'TIMEOUT_ERROR' }, { bookingId: 'b1' }), [bookingTag]);
  assert.equal(endpoints.requestBookingStop.transformResponse(stop({ status: 'requested', startedAt: null })).status, 'requested');

  const start = endpoints.startBookingStop.query(ref);
  assert.equal(start.url, '/bookings/b1/stops/s1/start'); assert.equal(start.method, 'POST'); assert.equal(Object.hasOwn(start, 'body'), false);
  const decline = endpoints.declineBookingStop.query({ ...ref, reason: ' Arrêt impossible ici ' });
  assert.equal(decline.url, '/bookings/b1/stops/s1/decline'); assert.deepEqual(decline.body, { reason: 'Arrêt impossible ici' });
  assert.deepEqual(endpoints.declineBookingStop.query(ref).body, {});
  assert.equal(endpoints.declineBookingStop.query({ ...ref, reason: 'x'.repeat(400) }).body.reason.length, 240);
  const cancel = endpoints.cancelBookingStop.query(ref);
  assert.equal(cancel.url, '/bookings/b1/stops/s1/cancel'); assert.equal(cancel.method, 'PUT');
  const end = endpoints.endBookingStop.query({ ...ref, tripId: 't1' });
  assert.equal(end.url, '/bookings/b1/stops/s1/end'); assert.equal(end.method, 'POST'); assert.equal(Object.hasOwn(end, 'body'), false);
  assert.deepEqual(endpoints.endBookingStop.invalidatesTags(null, undefined, { ...ref, tripId: 't1' }),
    [bookingTag, { type: 'Booking', id: 'LIST' }, 'AccountActivity', { type: 'Trip', id: 't1' }]);
  assert.deepEqual(endpoints.endBookingStop.invalidatesTags(null, undefined, ref), [bookingTag, { type: 'Booking', id: 'LIST' }, 'AccountActivity']);
  for (const name of ['startBookingStop', 'declineBookingStop', 'cancelBookingStop']) {
    assert.deepEqual(endpoints[name].invalidatesTags(undefined, { status: 500 }, ref), [bookingTag]);
  }
});

test('the nine notifications open the ride screen of their recipient and re-read the booking and the trip', () => {
  const load = loader();
  const { notificationEffects, rideWaitingRecipient } = load('features/notifications/notificationEffects.ts');
  const { getNotificationHref } = load('utils/notificationNavigation.ts');
  const driverHref = { pathname: '/trip/navigate/[id]', params: { id: 'trip_1' } };
  const passengerHref = { pathname: '/booking/navigate/[id]', params: { id: 'booking_1' } };
  const cases = [['booking_stop_requested', 'driver'], ['booking_stop_cancelled', 'driver'], ['booking_stop_ended', 'driver'],
    ['booking_stop_ended', 'passenger'], ['booking_stop_started', 'passenger'], ['booking_stop_declined', 'passenger'],
    ['booking_stop_paid_started', 'passenger'], ['booking_pickup_wait_started', 'passenger'],
    ['booking_pickup_wait_paid_started', 'passenger'], ['booking_pickup_wait_charged', 'passenger']];
  for (const [type, role] of cases) {
    const href = role === 'driver' ? driverHref : passengerHref;
    assert.equal(rideWaitingRecipient(type, role), role);
    const payload = { type, role, bookingId: 'booking_1', tripId: 'trip_1', stopId: 'stop_1' };
    for (const data of [payload, { data: payload }, { ...payload, type: type.toUpperCase() }]) {
      const effect = notificationEffects(data);
      for (const tag of ['Booking', 'Trip', 'Notification', 'AccountActivity']) assert.ok(effect.tags.includes(tag), `${type} refreshes ${tag}`);
      assert.deepEqual(effect.href, href);
      assert.deepEqual(getNotificationHref(data), href);
    }
    // A payload that cannot be trusted as a route parameter still refreshes the data, without opening a crafted path.
    const unsafe = notificationEffects({ type, role, bookingId: '../wallet', tripId: 'a/b' });
    assert.equal(unsafe.href, null);
    assert.ok(unsafe.tags.includes('Booking'));
  }
  assert.equal(rideWaitingRecipient('booking_stop_ended'), 'passenger', 'without a role the passenger screen is the safe default');
  assert.equal(rideWaitingRecipient('booking_stop_unknown'), null);
  assert.equal(rideWaitingRecipient('booking_destination_change_requested'), null);
});

function hookFixture() {
  const harness = hookHarness();
  const calls = [], reads = [];
  const state = { data: undefined, isError: false, queries: [], online: true,
    request: async () => stop({ status: 'requested' }), cancel: async () => stop({ status: 'cancelled' }), end: async () => stop({ status: 'ended' }) };
  const mutation = name => () => [input => { calls.push([name, input]); return { unwrap: () => state[name](input) }; }];
  const { usePassengerRideWaiting } = loader({ react: harness.react,
    '@/hooks/useDisplayReads': { useDisplayReadsEnabled: value => value && state.online,
      displayReadOptions: (enabled, pollingInterval) => ({ skip: !enabled, pollingInterval }) },
    '@/services/tokenSession': { getTokenSessionVersion: () => 1 },
    '@/utils/errorHelpers': { getApiErrorMessage: (error, fallback) => error?.data?.message ?? fallback },
    '@/store/api/rideWaitingApi': {
      useGetBookingWaitingQuery: (id, options) => { state.queries.push({ id, ...options });
        return { currentData: options.skip ? undefined : state.data, isError: state.isError, refetch: () => { reads.push('status'); } }; },
      useRequestBookingStopMutation: mutation('request'), useCancelBookingStopMutation: mutation('cancel'), useEndBookingStopMutation: mutation('end'),
    },
  })('hooks/ride-waiting/usePassengerRideWaiting.ts');
  const params = { booking: onboard(), trip: { id: 't1', status: 'ongoing' }, active: true, refetchBooking: () => { reads.push('booking'); } };
  const render = () => harness.render(() => usePassengerRideWaiting(params));
  const set = raw => { state.data = model.normalizeBookingWaiting(raw, Date.now()); };
  return { state, calls, reads, params, render, set, settled: async () => { await tick(); render(); return render(); }, unmount: () => harness.unmount() };
}
const live = patch => waiting({ serverTime: new Date().toISOString(), ...patch });
const ago = seconds => new Date(Date.now() - seconds * 1000).toISOString();

test('passenger flow: conditions first, then an explicit request, a wait for the driver, and a withdrawal', async () => {
  const f = hookFixture();
  f.set(live());
  let view = f.render(); view = f.render();
  assert.equal(view.canRequest, true); assert.equal(view.confirming, false);
  assert.deepEqual(f.state.queries.at(-1), { id: 'b1', skip: false, pollingInterval: 0 }, 'onboard without a stop: no polling');
  await view.confirmRequest('Achat rapide');
  assert.deepEqual(f.calls, [['request', { bookingId: 'b1', note: 'Achat rapide' }]]);

  f.set(live({ canRequestStop: false, stop: stop({ status: 'requested', startedAt: null, expiresAt: new Date(Date.now() + 600_000).toISOString() }) }));
  view = await f.settled();
  assert.equal(view.canRequest, false, 'no second request while one is open');
  assert.equal(view.stop.status, 'requested'); assert.equal(view.requestExpired, false);
  assert.equal(f.state.queries.at(-1).pollingInterval, 15_000);
  await view.endStop();
  assert.equal(f.calls.length, 1, 'a stop that has not started cannot be ended');
  await view.cancelRequest();
  assert.deepEqual(f.calls.at(-1), ['cancel', { bookingId: 'b1', stopId: 's1' }]);
  f.unmount();
});

test('a running stop is ended by the passenger, the price is read again, and "too far" is explained', async () => {
  const f = hookFixture();
  f.set(live({ canRequestStop: false, stop: stop({ startedAt: ago(8 * 60) }) }));
  let view = await f.settled();
  assert.equal(view.stop.status, 'active');
  assert.equal(model.waitProgress(view.stop.startedAt, view.now, view.stop.terms).feeAmount, 300);
  f.state.end = async () => { throw { status: 409, data: { code: 'BOOKING_STOP_PASSENGER_AWAY', message: 'Vous semblez encore loin du véhicule.' } }; };
  await view.endStop();
  view = f.render();
  assert.equal(view.error, 'Vous semblez encore loin du véhicule.');
  assert.equal(view.busy, null);
  assert.equal(f.reads.includes('booking'), false, 'nothing is re-read after a refusal');
  f.state.end = async () => stop({ status: 'ended' });
  await view.endStop();
  assert.deepEqual(f.calls.at(-1), ['end', { bookingId: 'b1', stopId: 's1', tripId: 't1' }]);
  assert.ok(f.reads.includes('booking'), 'the fee was added by the server: the booking is read again');

  // Closed by the server while the screen was watching: the result is shown and the price read again.
  f.reads.length = 0;
  const done = stop({ status: 'ended', endedAt: ago(5), endReason: 'vehicle_moved', billableMinutes: 3, feeAmount: 300, feeStatus: 'charged' });
  f.set(live({ totalFeeAmount: 300, stops: [done] }));
  view = await f.settled();
  assert.equal(view.stop, null);
  assert.match(view.result.title, /Le véhicule est reparti/);
  assert.ok(f.reads.includes('booking'));
  view.dismissResult();
  assert.equal(f.render().result, null);
  f.unmount();
});

test('before boarding only the wait of the driver is shown; boarding re-reads the fee; nothing is read off screen', async () => {
  const f = hookFixture();
  f.params.booking = onboard({ pickedUp: false });
  f.set(live({ canRequestStop: false, pickup: { status: 'waiting', startedAt: ago(7 * 60) } }));
  let view = await f.settled();
  assert.equal(view.pickup.status, 'waiting'); assert.equal(view.canRequest, false); assert.equal(view.settledPickup, null);
  assert.equal(f.state.queries.at(-1).pollingInterval, 30_000, 'the arrival of the driver is only known by reading');
  assert.equal(model.runningWaitText(view.pickup.startedAt, view.now, view.pickup.terms, 'passenger').fee, 200);

  f.reads.length = 0;
  f.params.booking = onboard();
  f.set(live({ totalFeeAmount: 200, pickup: { ...stop({ kind: 'pickup', status: 'ended', billableMinutes: 2, feeAmount: 200, feeStatus: 'charged' }), status: 'settled' } }));
  view = await f.settled();
  assert.deepEqual(f.reads.slice(0, 2), ['status', 'booking']);
  assert.equal(view.pickup, null); assert.equal(view.settledPickup.feeAmount, 200); assert.equal(view.canRequest, true);

  f.state.isError = true;
  view = f.render();
  assert.equal(view.canRequest, false); assert.equal(view.statusUnavailable, true); assert.equal(view.waiting, null);
  f.state.isError = false;
  for (const off of [() => { f.params.active = false; }, () => { f.params.active = true; f.state.online = false; },
    () => { f.state.online = true; f.params.trip = { id: 't1', status: 'completed' }; },
    () => { f.params.trip = { id: 't1', status: 'ongoing' }; f.params.booking = onboard({ droppedOff: true }); }]) {
    off(); view = f.render();
    assert.equal(f.state.queries.at(-1).skip, true);
    assert.equal(view.canRequest, false); assert.equal(view.stop, null); assert.equal(view.pickup, null);
  }
  f.unmount();
});
