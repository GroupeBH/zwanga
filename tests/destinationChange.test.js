const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

const model = loader()('features/destination-change/destinationChangeModel.ts');
const plain = value => value.replace(/\s/g, ' ');
const tick = () => new Promise(resolve => setImmediate(resolve));
const NOW = Date.parse('2026-12-04T10:00:00.000Z');
const soon = () => new Date(Date.now() + 180_000).toISOString();
const quote = (patch = {}) => ({ bookingId: 'b1', currency: 'CDF', currentPassengerAmount: 5000, passengerAmount: 7500,
  passengerAdjustmentAmount: 2500, grossAmount: 7500, travelledRouteMeters: 2400, newRemainingRouteMeters: 5100, newRouteMeters: 7500,
  pricePerKilometer: 1000, proposedDestination: 'Marché Gambela', expiresAt: '2026-12-04T10:03:00.000Z', ...patch });
const change = (patch = {}) => ({ id: 'c1', bookingId: 'b1', tripId: 't1', status: 'pending_driver', proposedDestination: 'Marché Gambela',
  proposedDestinationReference: null, previousDestination: 'Rond-point Victoire', proposedPassengerAmount: '7500.00',
  previousPassengerAmount: '5000.00', currency: 'CDF', expiresAt: '2026-12-04T10:03:00.000Z', respondedAt: null, rejectionReason: null, ...patch });
const onboard = (patch = {}) => ({ id: 'b1', status: 'accepted', pickedUp: true, droppedOff: false, ...patch });
const fareChanged = extra => ({ status: 409, data: { statusCode: 409, code: 'BOOKING_DESTINATION_FARE_CHANGED', message: 'Le prix a changé.', ...extra } });

test('an estimate is only shown when it is complete, for this booking, and its difference matches the two prices', () => {
  const value = model.normalizeDestinationQuote(quote({ passengerAdjustmentAmount: 999 }), 'b1');
  assert.equal(value.passengerAmount, 7500);
  assert.equal(value.passengerAdjustmentAmount, 2500, 'derived from the displayed prices, not trusted separately');
  assert.equal(model.normalizeDestinationQuote(quote({ passengerAmount: 3000 }), 'b1').passengerAdjustmentAmount, -2000);
  for (const invalid of [null, 'x', [], quote({ bookingId: 'other' }), quote({ currency: 'USD' }), quote({ passengerAmount: undefined }),
    quote({ passengerAmount: -1 }), quote({ passengerAmount: '' }), quote({ proposedDestination: '  ' }), quote({ expiresAt: 'soon' }),
    quote({ newRouteMeters: Number.NaN })]) {
    assert.equal(model.normalizeDestinationQuote(invalid, 'b1'), null);
  }
});

test('a stored request accepts database numeric strings and refuses an empty or unknown payload', () => {
  const value = model.normalizeDestinationChange(change({ rejectionReason: '  ' }));
  assert.equal(value.proposedPassengerAmount, 7500);
  assert.equal(value.previousPassengerAmount, 5000);
  assert.equal(value.rejectionReason, null);
  assert.equal(value.respondedAt, null);
  for (const invalid of [null, undefined, '', {}, change({ status: 'approved' }), change({ proposedPassengerAmount: '' }),
    change({ id: '' }), change({ tripId: null }), change({ expiresAt: null })]) {
    assert.equal(model.normalizeDestinationChange(invalid), null);
  }
});

test('the action is offered only onboard an ongoing trip and before any settlement started', () => {
  const trip = { status: 'ongoing' };
  assert.equal(model.canRequestDestinationChange(onboard(), trip), true);
  assert.equal(model.canRequestDestinationChange(onboard({ pickedUp: false, pickedUpConfirmedAt: '2026-12-04T09:00:00Z' }), trip), true);
  for (const blocked of [{ status: 'pending' }, { pickedUp: false }, { droppedOff: true }, { droppedOffConfirmedByPassenger: true },
    { droppedOffAt: '2026-12-04T09:30:00Z' }, { interruptionFareLocked: true }, { mixedPaymentAt: '2026-12-04T09:30:00Z' },
    { tokenCashFallbackAt: '2026-12-04T09:30:00Z' }, { cashReceivedAt: '2026-12-04T09:30:00Z' }, { paymentStatus: 'succeeded' },
    { paymentStatus: 'initiated' }, { paymentTransactionId: 'tx' }, { paymentReference: 'ref' }, { paidAt: '2026-12-04T09:30:00Z' }]) {
    assert.equal(model.canRequestDestinationChange(onboard(blocked), trip), false, JSON.stringify(blocked));
  }
  for (const status of ['upcoming', 'completed', 'cancelled', undefined]) {
    assert.equal(model.canRequestDestinationChange(onboard(), status ? { status } : null), false);
  }
  assert.equal(model.canRequestDestinationChange(null, trip), false);
  assert.equal(model.isOnboardBooking(onboard({ paymentStatus: 'succeeded' })), true, 'the driver card still watches a paid, onboard booking');
});

test('the picked place becomes a readable label of at most 180 characters with its coordinates', () => {
  const at = { latitude: -4.33, longitude: 15.3 };
  const input = (selection, unknown = 'Adresse inconnue') => model.destinationChangeInput('b1', selection, unknown);
  assert.deepEqual(input({ title: 'Marché Gambela', address: 'Avenue Gambela, Kasa-Vubu', ...at }),
    { bookingId: 'b1', destination: 'Marché Gambela, Avenue Gambela, Kasa-Vubu', coordinates: at });
  assert.equal(input({ title: 'Avenue Gambela', address: 'avenue gambela, Kasa-Vubu', ...at }).destination, 'avenue gambela, Kasa-Vubu');
  assert.equal(input({ title: 'Marché Gambela', address: 'Adresse inconnue', ...at }).destination, 'Marché Gambela');
  assert.equal(input({ title: '', address: 'Avenue Gambela', ...at }).destination, 'Avenue Gambela');
  assert.equal(input({ title: 'A'.repeat(100), address: 'B'.repeat(200), ...at }).destination.length, 180);
  assert.equal(input({ title: ' ', address: 'Adresse inconnue', ...at }), null);
  assert.equal(input({ title: 'Lieu', address: '', latitude: 91, longitude: 15 }), null);
  assert.equal(input({ title: 'Lieu', address: '', latitude: Number.NaN, longitude: 15 }), null);
  assert.equal(input(null), null);
  assert.equal(Object.hasOwn(input({ title: 'Lieu', address: '', ...at }), 'destinationReference'), false);
});

test('the estimate states the current price, the new price, the difference, the distances and its validity', () => {
  const view = model.quotePresentation(model.normalizeDestinationQuote(quote(), 'b1'), NOW);
  assert.equal(plain(view.currentFare), '5 000 FC');
  assert.equal(plain(view.newFare), '7 500 FC');
  assert.equal(view.difference.tone, 'increase');
  assert.equal(plain(view.difference.label), 'Supplément de 2 500 FC');
  assert.equal(plain(view.travelled), '2,4 km');
  assert.equal(plain(view.remaining), '5,1 km');
  assert.equal(plain(view.total), '7,5 km');
  assert.equal(plain(view.rate), '1 000 FC par km');
  assert.equal(view.expired, false);
  assert.equal(view.validity, 'Estimation valable encore 3:00');
  assert.equal(model.quotePresentation(model.normalizeDestinationQuote(quote(), 'b1'), NOW + 180_000).expired, true);
  assert.equal(plain(model.fareDifference(-1250).label), 'Réduction de 1 250 FC');
  assert.deepEqual(model.fareDifference(0), { tone: 'same', label: 'Prix inchangé' });
  assert.equal(model.formatRouteDistance(640), '640 m');
  assert.equal(model.formatCountdown(65.9), '1:05');
  assert.equal(model.formatCountdown(-4), '0:00');
  assert.equal(model.remainingSeconds('2026-12-04T10:00:00.400Z', NOW), 1);
});

test('the passenger sees the wait, then one clear result: accepted, refused with its reason, or expired', () => {
  const stored = patch => model.normalizeDestinationChange(change(patch));
  const view = (patch, now = NOW, dismissed) => model.passengerDestinationChangeView(stored(patch), now, dismissed);
  assert.deepEqual(model.passengerDestinationChangeView(null, NOW), { kind: 'none' });
  assert.deepEqual(view({ status: 'cancelled', respondedAt: '2026-12-04T09:59:00.000Z' }), { kind: 'none' });
  const pending = view({});
  assert.equal(pending.kind, 'pending'); assert.equal(pending.seconds, 180);
  assert.equal(view({}, NOW + 200_000).seconds, 0);

  const accepted = view({ status: 'accepted', respondedAt: '2026-12-04T09:59:30.000Z' });
  assert.equal(accepted.kind, 'result'); assert.equal(accepted.tone, 'success');
  assert.match(plain(accepted.message), /Marché Gambela.*7 500 FC.*à régler à l’arrivée/);
  const refused = view({ status: 'rejected', respondedAt: '2026-12-04T09:59:30.000Z', rejectionReason: 'Trop loin de mon itinéraire' });
  assert.equal(refused.tone, 'warning');
  assert.match(refused.message, /Motif : Trop loin de mon itinéraire\. La destination et le prix initiaux restent inchangés\./);
  assert.match(view({ status: 'rejected', respondedAt: '2026-12-04T09:59:30.000Z' }).message, /Le conducteur a refusé le changement\./);
  const expired = view({ status: 'expired' }, NOW + 190_000);
  assert.equal(expired.title, 'Demande expirée');
  assert.match(expired.message, /restent inchangés/);

  assert.equal(view({ status: 'accepted', respondedAt: '2026-12-04T09:59:30.000Z' }, NOW, 'c1').kind, 'none', 'dismissed');
  assert.equal(view({ status: 'accepted', respondedAt: '2026-12-04T09:40:00.000Z' }).kind, 'none', 'an old decision is not replayed');
});

test('the driver card only exists for an answerable request, and its polling stays under the server limit', () => {
  const pending = model.normalizeDestinationChange(change());
  assert.equal(model.driverPendingDestinationChange(pending, 'b1', NOW), pending);
  assert.equal(model.driverPendingDestinationChange(pending, 'b2', NOW), null);
  assert.equal(model.driverPendingDestinationChange(pending, 'b1', NOW + 180_000), null);
  assert.equal(model.driverPendingDestinationChange(model.normalizeDestinationChange(change({ status: 'cancelled' })), 'b1', NOW), null);
  assert.equal(model.driverPendingDestinationChange(null, 'b1', NOW), null);
  assert.equal(model.driverDestinationChangePollMs(0), 0);
  for (let bookings = 1; bookings <= 40; bookings++) {
    const interval = model.driverDestinationChangePollMs(bookings);
    assert.ok(interval >= 30_000);
    assert.ok(bookings * 60_000 / interval <= 20, `${bookings} onboard bookings stay at or below 20 reads per minute`);
  }
});

test('a changed price is recognised by its code; the refreshed estimate is optional in the refusal', () => {
  assert.equal(model.isDestinationFareChanged(fareChanged()), true);
  assert.equal(model.isDestinationFareChanged({ status: 409, data: { code: 'BOOKING_DESTINATION_CHANGE_PENDING' } }), false);
  assert.equal(model.isDestinationFareChanged(new Error('network')), false);
  assert.equal(model.quoteFromFareChangedError(fareChanged(), 'b1'), null);
  assert.equal(model.quoteFromFareChangedError(fareChanged({ quote: quote({ passengerAmount: 8000 }) }), 'b1').passengerAmount, 8000);
  assert.equal(model.quoteFromFareChangedError({ data: { code: 'OTHER', quote: quote() } }, 'b1'), null);
});

test('endpoints match the server routes, send only the documented fields and re-read what a decision changes', () => {
  let endpoints;
  loader({ './baseApi': { baseApi: { injectEndpoints: options => {
    endpoints = options.endpoints({ mutation: config => config, query: config => config });
    return {};
  } } } })('store/api/destinationChangeApi.ts');
  const input = { bookingId: 'b1', destination: 'Marché Gambela', coordinates: { latitude: -4.33, longitude: 15.3 } };
  const bookingTag = { type: 'Booking', id: 'b1' };

  assert.equal(endpoints.getBookingDestinationChange.query('b1'), '/bookings/b1/destination-change');
  assert.deepEqual(endpoints.getBookingDestinationChange.providesTags(null, null, 'b1'), [bookingTag]);
  assert.equal(endpoints.getBookingDestinationChange.transformResponse(null), null);
  assert.equal(endpoints.getBookingDestinationChange.transformResponse(change()).proposedPassengerAmount, 7500);

  assert.deepEqual(endpoints.previewBookingDestinationChange.query(input), {
    url: '/bookings/b1/destination-change/preview', method: 'POST',
    body: { destination: 'Marché Gambela', coordinates: input.coordinates } });
  assert.equal(endpoints.previewBookingDestinationChange.transformResponse(quote(), undefined, input).passengerAmount, 7500);
  assert.equal(endpoints.previewBookingDestinationChange.transformResponse(quote({ bookingId: 'other' }), undefined, input), null);
  assert.equal(endpoints.previewBookingDestinationChange.invalidatesTags, undefined, 'an estimate changes nothing');

  const request = endpoints.requestBookingDestinationChange.query({ ...input, destinationReference: 'Portail bleu', confirmedPassengerAmount: 7500 });
  assert.equal(request.url, '/bookings/b1/destination-change'); assert.equal(request.method, 'POST');
  assert.deepEqual(request.body, { destination: 'Marché Gambela', destinationReference: 'Portail bleu', coordinates: input.coordinates,
    confirmedPassengerAmount: 7500 });
  assert.ok(request.timeout > 0);
  assert.deepEqual(endpoints.requestBookingDestinationChange.invalidatesTags(undefined, { status: 'TIMEOUT_ERROR' }, input), [bookingTag]);

  const cancel = endpoints.cancelBookingDestinationChange.query('b1');
  assert.equal(cancel.url, '/bookings/b1/destination-change/cancel'); assert.equal(cancel.method, 'PUT');
  assert.equal(Object.hasOwn(cancel, 'body'), false);

  const decide = endpoints.decideBookingDestinationChange;
  assert.deepEqual(decide.query({ bookingId: 'b1', accept: true }).body, { accept: true });
  assert.deepEqual(decide.query({ bookingId: 'b1', accept: false, reason: '   ' }).body, { accept: false });
  assert.deepEqual(decide.query({ bookingId: 'b1', accept: false, reason: ' Trop loin ' }).body, { accept: false, reason: 'Trop loin' });
  assert.equal(decide.query({ bookingId: 'b1', accept: false, reason: 'x'.repeat(400) }).body.reason.length, 240);
  assert.equal(decide.query({ bookingId: 'b1', accept: true }).url, '/bookings/b1/destination-change/decision');
  assert.deepEqual(decide.invalidatesTags({ status: 'accepted', tripId: 't1' }, undefined, { bookingId: 'b1' }),
    [bookingTag, { type: 'Booking', id: 'LIST' }, { type: 'Trip', id: 't1' }, 'AccountActivity']);
  for (const result of [{ status: 'rejected', tripId: 't1' }, { status: 'expired', tripId: 't1' }, null, undefined]) {
    assert.deepEqual(decide.invalidatesTags(result, undefined, { bookingId: 'b1' }), [bookingTag]);
  }
});

test('the five notifications open the ride screen of their recipient and re-read the booking and the trip', () => {
  const load = loader();
  const { notificationEffects, destinationChangeRecipient } = load('features/notifications/notificationEffects.ts');
  const { getNotificationHref } = load('utils/notificationNavigation.ts');
  const driverHref = { pathname: '/trip/navigate/[id]', params: { id: 'trip_1' } };
  const passengerHref = { pathname: '/booking/navigate/[id]', params: { id: 'booking_1' } };
  const cases = [['booking_destination_change_requested', 'driver', driverHref], ['booking_destination_change_cancelled', 'driver', driverHref],
    ['booking_destination_change_accepted', 'passenger', passengerHref], ['booking_destination_change_rejected', 'passenger', passengerHref],
    ['booking_destination_change_expired', 'passenger', passengerHref]];
  for (const [type, role, href] of cases) {
    assert.equal(destinationChangeRecipient(type), role);
    const payload = { type, role, bookingId: 'booking_1', tripId: 'trip_1', destinationChangeId: 'change_1' };
    for (const data of [payload, { data: payload }, { ...payload, type: type.toUpperCase() }]) {
      const effect = notificationEffects(data);
      for (const tag of ['Booking', 'Trip', 'Notification', 'AccountActivity']) assert.ok(effect.tags.includes(tag), `${type} refreshes ${tag}`);
      assert.deepEqual(effect.href, href);
      assert.deepEqual(getNotificationHref(data), href);
    }
    // A payload that cannot be trusted as a route parameter still refreshes the data, without opening a crafted path.
    const unsafe = notificationEffects({ type, bookingId: '../wallet', tripId: 'a/b' });
    assert.equal(unsafe.href, null);
    assert.ok(unsafe.tags.includes('Booking'));
  }
  assert.equal(destinationChangeRecipient('booking_destination_change_unknown'), null);
  assert.equal(destinationChangeRecipient('booking_payment_requested'), null);
});

function hookFixture() {
  const hooks = hookHarness(), calls = [];
  const state = { version: 1, active: true, status: { currentData: null, isError: false }, queryOptions: null,
    preview: async () => model.normalizeDestinationQuote(quote({ expiresAt: soon() }), 'b1'),
    request: async () => model.normalizeDestinationChange(change({ expiresAt: soon() })), cancel: async () => null };
  const mutation = name => () => [input => { calls.push([name, input]); return { unwrap: () => state[name](input) }; }];
  const { usePassengerDestinationChange } = loader({ react: hooks.react,
    '@/hooks/useDisplayReads': { useDisplayReadsEnabled: value => value,
      displayReadOptions: (enabled, pollingInterval) => ({ skip: !enabled, pollingInterval }) },
    '@/services/tokenSession': { getTokenSessionVersion: () => state.version },
    '@/store/api/destinationChangeApi': {
      useGetBookingDestinationChangeQuery: (id, options) => { state.queryOptions = { id, ...options };
        return { ...state.status, refetch: () => calls.push(['status']) }; },
      usePreviewBookingDestinationChangeMutation: mutation('preview'),
      useRequestBookingDestinationChangeMutation: mutation('request'),
      useCancelBookingDestinationChangeMutation: mutation('cancel'),
    },
  })('hooks/destination-change/usePassengerDestinationChange.ts');
  const props = { booking: onboard(), trip: { id: 't1', status: 'ongoing' },
    refetchBooking: () => calls.push(['booking']), refetchTrip: () => calls.push(['trip']) };
  const render = () => hooks.render(() => usePassengerDestinationChange({ ...props, active: state.active }));
  const settle = async () => { await tick(); await tick(); return render(); };
  const place = { title: 'Marché Gambela', address: 'Avenue Gambela', latitude: -4.33, longitude: 15.3 };
  return { hooks, calls, state, props, render, settle, place, names: () => calls.map(call => call[0]) };
}

for (const rejects of [false, true]) test(`closing a pending quote ignores its late ${rejects ? 'error' : 'reply'} and preserves a new attempt`, async () => {
  const f = hookFixture();
  try {
    const original = f.state.preview;
    let finish;
    f.state.preview = () => new Promise((resolve, reject) => { finish = rejects ? reject : resolve; });
    f.render().selectDestination(f.place);
    f.render().closeDraft();
    assert.equal(f.render().draft, null);
    assert.equal(f.render().busy, null);
    f.state.preview = original;
    f.render().selectDestination({ ...f.place, title: 'Nouvelle sélection' });
    await f.settle();
    const currentDraft = f.render().draft;
    finish(rejects ? new Error('late failure') : await original());
    await f.settle();
    assert.equal(f.render().draft, currentDraft);
    assert.equal(f.names().includes('request'), false);
  } finally { f.hooks.unmount(); }
});

test('an old destination draft cannot be submitted after a booking change even without remount', async () => {
  const f = hookFixture();
  try {
    f.render().selectDestination(f.place); await f.settle();
    f.props.booking = { ...f.props.booking, id: 'b2' };
    await f.render().confirm();
    assert.equal(f.names().includes('request'), false);
    assert.equal(f.render().draft, null);
  } finally { f.hooks.unmount(); }
});

test('same-tick confirm and close cannot unlock a second submission', async () => {
  const f = hookFixture();
  try {
    f.render().selectDestination(f.place); const api = await f.settle();
    let finish;
    f.state.request = () => new Promise(resolve => { finish = resolve; });
    const pending = api.confirm(); api.closeDraft(); await api.confirm();
    assert.equal(f.names().filter(name => name === 'request').length, 1);
    assert.ok(f.render().draft); assert.equal(f.render().busy, 'submit');
    finish(null); await pending;
  } finally { f.hooks.unmount(); }
});

test('passenger flow: estimate first, then an explicit confirmation carrying the price that was displayed', async () => {
  const f = hookFixture(); let api = f.render();
  assert.equal(api.canRequest, true); assert.equal(api.draft, null);
  assert.deepEqual(f.state.queryOptions, { id: 'b1', skip: false, pollingInterval: 0 });
  api.openPicker(); api = f.render();
  assert.equal(api.pickerVisible, true);
  assert.equal(api.selectDestination(f.place), true);
  assert.deepEqual(f.names(), ['preview'], 'choosing a place only asks for an estimate');
  api = await f.settle();
  assert.equal(api.draft.quote.passengerAmount, 7500); assert.equal(api.busy, null);
  await api.confirm();
  assert.deepEqual(f.calls.at(-1), ['request', { bookingId: 'b1', destination: 'Marché Gambela, Avenue Gambela',
    coordinates: { latitude: -4.33, longitude: 15.3 }, confirmedPassengerAmount: 7500 }]);
  api = await f.settle();
  assert.equal(api.draft, null);
  assert.deepEqual(f.names(), ['preview', 'request']);
  f.hooks.unmount();
});

test('a changed price is never confirmed silently: the new estimate is fetched and must be confirmed again', async () => {
  const f = hookFixture(); let api = f.render();
  api.selectDestination(f.place); api = await f.settle();
  f.state.request = async () => { throw fareChanged(); };
  f.state.preview = async () => model.normalizeDestinationQuote(quote({ passengerAmount: 8000, expiresAt: soon() }), 'b1');
  await api.confirm(); api = await f.settle();
  assert.deepEqual(f.names(), ['preview', 'request', 'preview'], 'the refusal carries no estimate: it is requested again, not resubmitted');
  assert.equal(api.draft.quote.passengerAmount, 8000);
  assert.match(api.draft.notice, /Le prix estimé a changé/);
  f.state.request = async () => model.normalizeDestinationChange(change({ expiresAt: soon() }));
  await api.confirm();
  assert.equal(f.calls.at(-1)[1].confirmedPassengerAmount, 8000);
  f.hooks.unmount();

  const g = hookFixture(); api = g.render();
  g.props.booking = onboard(); api.selectDestination(g.place); api = await g.settle();
  g.state.request = async () => { throw fareChanged({ quote: quote({ passengerAmount: 9000, expiresAt: soon() }) }); };
  await api.confirm(); api = await g.settle();
  assert.deepEqual(g.names(), ['preview', 'request'], 'an estimate delivered with the refusal is used directly');
  assert.equal(api.draft.quote.passengerAmount, 9000);
  assert.match(api.draft.notice, /confirmez à nouveau/);
  g.hooks.unmount();
});

test('any other refusal drops the estimate, and an expired estimate cannot be confirmed', async () => {
  const f = hookFixture(); let api = f.render();
  api.selectDestination(f.place); api = await f.settle();
  f.state.request = async () => { throw { status: 409, data: { code: 'BOOKING_DESTINATION_CHANGE_NOT_ALLOWED', message: 'Le paiement de ce trajet a déjà commencé.' } }; };
  await api.confirm(); api = await f.settle();
  assert.equal(api.draft.quote, null);
  assert.equal(typeof api.draft.error, 'string'); assert.ok(api.draft.error.length > 0);
  await api.confirm();
  assert.deepEqual(f.names(), ['preview', 'request'], 'nothing is sent without a fresh estimate');
  f.hooks.unmount();

  const g = hookFixture(); api = g.render();
  g.state.preview = async () => model.normalizeDestinationQuote(quote({ expiresAt: new Date(Date.now() - 1000).toISOString() }), 'b1');
  api.selectDestination(g.place); api = await g.settle();
  await api.confirm();
  assert.deepEqual(g.names(), ['preview']);
  g.state.preview = async () => null;
  api.requote(); api = await g.settle();
  assert.equal(api.draft.quote, null);
  assert.match(api.draft.error, /n’ont pas été modifiés/);
  g.hooks.unmount();
});

test('while the driver has not answered: no second request, a faster status read, and a cancellation', async () => {
  const f = hookFixture();
  f.state.status.currentData = model.normalizeDestinationChange(change({ expiresAt: soon() }));
  let api = f.render(); api = f.render();
  assert.equal(api.view.kind, 'pending'); assert.equal(api.canRequest, false);
  assert.equal(f.state.queryOptions.pollingInterval, 15_000);
  api.openPicker(); api = f.render();
  assert.equal(api.pickerVisible, false);
  await api.cancelRequest();
  assert.deepEqual(f.calls.at(-1), ['cancel', 'b1']);

  // The answer observed by polling refreshes the destination and the fare shown by the ride screen, once.
  f.state.status.currentData = model.normalizeDestinationChange(change({ status: 'accepted', respondedAt: new Date().toISOString() }));
  api = f.render(); api = f.render();
  assert.equal(api.view.kind, 'result'); assert.equal(api.canRequest, true);
  assert.equal(f.state.queryOptions.pollingInterval, 0);
  assert.deepEqual(f.names().filter(name => name === 'booking' || name === 'trip'), ['booking', 'trip']);
  api.dismissResult(); api = f.render();
  assert.equal(api.view.kind, 'none');
  f.hooks.unmount();
});

test('nothing is read or offered off screen, with an unknown status, or once the ride is no longer eligible', async () => {
  const f = hookFixture(); f.state.active = false;
  let api = f.render();
  assert.equal(f.state.queryOptions.skip, true); assert.equal(api.canRequest, false);
  api.openPicker(); assert.equal(f.render().pickerVisible, false);
  assert.equal(api.selectDestination(f.place), false);
  f.hooks.unmount();

  const g = hookFixture(); g.state.status = { currentData: undefined, isError: false };
  assert.equal(g.render().canRequest, false, 'hidden until the latest request is known');
  g.state.status = { currentData: undefined, isError: true };
  api = g.render();
  assert.equal(api.canRequest, false); assert.equal(api.statusUnavailable, true);
  g.state.status = { currentData: null, isError: false };
  g.props.booking = onboard({ paymentStatus: 'succeeded' });
  api = g.render();
  assert.equal(api.canRequest, false);
  assert.equal(g.state.queryOptions.skip, false, 'a result already decided is still displayed');
  g.props.trip = { id: 't1', status: 'completed' };
  g.render();
  assert.equal(g.state.queryOptions.skip, true);
  g.hooks.unmount();

  // A late estimate from the previous session is ignored.
  const h = hookFixture(); api = h.render();
  api.selectDestination(h.place); h.state.version = 2;
  api = await h.settle();
  assert.equal(api.draft.quote, null);
  h.hooks.unmount();
});
