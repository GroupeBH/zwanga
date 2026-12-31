const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const mocks = { 'expo-linking': { createURL: () => 'zwanga://payment' } };
const load = loader(mocks);
const { buildPaymentCompletionSummary: summary } = load('features/arrival-payment/buildPaymentCompletionSummary.ts');
const { selectArrivedPaymentBooking: select } = load('features/arrival-payment/paymentModel.ts');
const { resolvePaymentReceipt: receipt } = load('features/arrival-payment/resolvePaymentReceipt.ts');
const booking = { id: 'booking', tripId: 'trip', passengerId: 'passenger', status: 'completed',
  paymentMode: 'points', paymentStatus: 'succeeded', paymentAmount: 3500, paymentCurrency: 'CDF' };
const build = patch => summary({ ...booking, ...patch }, undefined, [], {});

for (const mode of ['points', 'electronic', 'cash']) {
  test(`${mode}: confirmed completed booking offers the correct driver rating, never before arrival`, () => {
    const patch = mode === 'cash' ? { paymentStatus: 'not_required', cashReceivedAt: '2026-11-03T11:00:00Z' } : {};
    assert.equal(build({ paymentMode: mode, ...patch }).ratingTripId, 'trip');
    assert.equal(build({ paymentMode: mode, ...patch, status: 'accepted' }).ratingTripId, undefined);
    assert.equal(build({ paymentMode: mode, ...patch, status: 'cancelled' }).ratingTripId, undefined);
  });
}
test('pending/failed payments, top-up and unconfirmed cash never offer a paid rating action', () => {
  for (const status of ['pending', 'failed', 'cancelled', 'not_required']) {
    assert.equal(build({ paymentStatus: status }).ratingTripId, undefined);
  }
  for (const patch of [{}, { mixedPaymentAt: 'date', mixedTokenAmount: 650 }, { tokenCashFallbackAt: 'date' }]) {
    const value = build({ ...patch, paymentMode: 'cash', paymentStatus: 'not_required' });
    assert.equal(value.cashInstructions, true); assert.equal(value.ratingTripId, undefined);
  }
  assert.equal(build({ paymentMode: 'cash', paymentStatus: 'succeeded', cashReceivedAt: null }).ratingTripId, undefined);
  assert.equal(build({ paymentAmount: 0, paymentMode: null, paymentStatus: 'not_required' }).ratingTripId, 'trip');
});
test('mixed cash receipt upgrades once the driver confirms collection; stale or unrelated lists cannot undo success', () => {
  const partial = { ...booking, paymentMode: 'cash', paymentStatus: 'not_required', mixedPaymentAt: 'date', mixedTokenAmount: 650 };
  const initial = summary(partial, undefined, [], {});
  const received = receipt(initial, { ...partial, cashReceivedAt: '2026-11-03T11:00:00Z' }, true, undefined, []);
  assert.equal(received.ratingTripId, 'trip'); assert.equal(received.cashInstructions, false);
  assert.equal(receipt(received, partial, false, undefined, []), received);
  assert.equal(receipt(received, { ...partial, id: 'other' }, false, undefined, []), received);
  const early = build({ status: 'accepted' });
  assert.equal(receipt(early, booking, true, undefined, []).ratingTripId, 'trip');
});
test('cash confirmed after closing instructions presents one actual receipt, even with clock skew', () => {
  const now = Date.parse('2026-11-03T11:00:00Z');
  const cash = { ...booking, paymentMode: 'cash', paymentStatus: 'not_required', updatedAt: new Date(now).toISOString() };
  const stored = { booking: { acknowledgedAt: new Date(now).toISOString() } };
  assert.equal(select([cash], stored, now), null);
  const paid = { ...cash, cashReceivedAt: new Date(now + 2000).toISOString() };
  assert.equal(select([paid], stored, now)?.id, 'booking');
  stored.booking.acknowledgedCashReceivedAt = paid.cashReceivedAt;
  assert.equal(select([paid], stored, now), null, 'server clock ahead must not repeatedly reopen the receipt');
});

function navigation(receiptValue = build({})) {
  const hooks = hookHarness(), events = []; let current = true;
  const read = loader({ ...mocks, react: hooks.react });
  const { useArrivalPaymentNavigation } = read('hooks/arrival-payment/useArrivalPaymentNavigation.ts');
  const { registerPassengerRideExit } = read('features/arrival-payment/passengerRideExit.ts');
  const params = { completionSummary: receiptValue, acknowledgeBooking: (...args) => events.push(['ack', ...args]),
    isSessionCurrent: () => current, setCompletionSummary: value => { events.push(['receipt', value]); params.completionSummary = value; },
    setIsClosingForNavigation: value => events.push(['closing', value]), router: {
      push: route => events.push(['route', route]), replace: route => events.push(['replace', route]),
    } };
  return { hooks, params, events, registerPassengerRideExit, invalidate: () => { current = false; }, render: () => hooks.render(() => useArrivalPaymentNavigation(params)) };
}

test('a paid passenger leaves for home once, after the rating sheet is removed', () => {
  const f = navigation();
  const actions = f.render();
  actions.handleFinishRating(); actions.handleFinishRating(); actions.handleOpenInvoice();
  assert.equal(f.events.filter(e => e[0] === 'ack').length, 1);
  assert.equal(f.events.some(e => e[0] === 'replace'), false);
  f.render().handleModalDismiss(); f.render().handleModalDismiss();
  assert.deepEqual(f.events.filter(e => ['route', 'replace'].includes(e[0])), [['replace', '/(tabs)']]);
  f.hooks.unmount();
});

test('a passenger map releases its own ride only and stale cleanup cannot detach the new screen', () => {
  for (const id of ['booking', 'different']) {
    const f = navigation();
    const old = f.registerPassengerRideExit('old', assert.fail);
    const detach = f.registerPassengerRideExit(id, () => f.events.push(['safe-exit']));
    old();
    f.render().handleFinishRating(); f.render().handleModalDismiss();
    assert.deepEqual(f.events.filter(e => ['safe-exit', 'replace'].includes(e[0])), id === 'booking' ? [['safe-exit']] : []);
    detach(); f.hooks.unmount();
  }
});

test('early or unconfirmed cash, a continuation and logout do not redirect to home', () => {
  for (const scenario of ['early', 'cash', 'continuation', 'logout']) {
    const f = navigation(scenario === 'early' ? build({ status: 'accepted' }) : scenario === 'cash'
      ? build({ paymentMode: 'cash', paymentStatus: 'not_required' }) : build({}));
    if (scenario === 'continuation') f.params.continuationBookingId = 'booking';
    f.render().handleFinishRating();
    if (scenario === 'logout') f.invalidate();
    f.render().handleModalDismiss();
    assert.equal(f.events.some(e => e[0] === 'replace'), false);
    f.hooks.unmount();
  }
});

test('a passenger can still explicitly choose detailed rating when a continuation is offered', () => {
  const f = navigation();
  f.params.continuationBookingId = 'booking';
  f.render().handleRateDriver();
  f.render().handleModalDismiss();
  assert.deepEqual(f.events.filter(e => ['route', 'replace'].includes(e[0])),
    [['route', { pathname: '/rate/[id]', params: { id: 'trip' } }]]);
  f.hooks.unmount();
});

test('continuation waits for receipt removal and targets its booking exactly once without payment', () => {
  const f = navigation(build({ paymentMode: 'cash', paymentStatus: 'not_required', cashReceivedAt: '2026-12-09T11:00:00Z' }));
  f.params.continuationBookingId = 'booking';
  f.params.declareCashPayment = () => assert.fail('already collected');
  const model = f.render(); model.handleContinueJourney(); model.handleContinueJourney(); model.handleRateDriver();
  assert.equal(f.events.filter(e => e[0] === 'ack').length, 1);
  assert.equal(f.events.some(e => e[0] === 'route'), false);
  f.render().handleModalDismiss(); f.render().handleModalDismiss();
  assert.deepEqual(f.events.filter(e => e[0] === 'route'), [['route', { pathname: '/booking/change-driver/[id]', params: { id: 'booking' } }]]);
  f.hooks.unmount();
});

for (const situation of ['early', 'unconfirmed_cash', 'other_booking', 'busy', 'logout']) test(`no receipt continuation on ${situation}`, () => {
  const value = situation === 'early' ? build({ status: 'accepted' }) : situation === 'unconfirmed_cash'
    ? build({ paymentMode: 'cash', paymentStatus: 'not_required' }) : build({});
  const f = navigation(value); f.params.continuationBookingId = situation === 'other_booking' ? 'other' : 'booking';
  if (situation === 'busy') f.params.isBusy = true;
  if (situation === 'logout') f.invalidate();
  f.render().handleContinueJourney(); f.render().handleModalDismiss(); assert.equal(f.events.length, 0); f.hooks.unmount();
});

test('logout after pressing continuation prevents delayed navigation', () => {
  const f = navigation(); f.params.continuationBookingId = 'booking';
  f.render().handleContinueJourney(); f.invalidate(); f.render().handleModalDismiss();
  assert.equal(f.events.some(e => e[0] === 'route'), false); f.hooks.unmount();
});
test('rating waits for modal removal, keeps the paid trip identity and ignores double taps', () => {
  const f = navigation(); const api = f.render();
  api.handleRateDriver(); api.handleRateDriver(); api.handleOpenInvoice(); api.handleDismissSummary();
  assert.equal(f.events.filter(e => e[0] === 'ack').length, 1);
  assert.equal(f.events.some(e => e[0] === 'route'), false);
  f.params.arrivalBooking = { id: 'other', tripId: 'other-trip' };
  const closed = f.render(); closed.handleModalDismiss(); closed.handleModalDismiss();
  assert.deepEqual(f.events.filter(e => e[0] === 'route'), [['route', { pathname: '/rate/[id]', params: { id: 'trip' } }]]);
  f.hooks.unmount();
});
test('session end cancels rating navigation; dismissing a receipt never forces rating', () => {
  const f = navigation(); f.render().handleRateDriver(); f.invalidate(); f.render().handleModalDismiss();
  assert.equal(f.events.some(e => e[0] === 'route'), false); f.hooks.unmount();
  const g = navigation(); g.render().handleDismissSummary(); g.render().handleModalDismiss();
  assert.equal(g.events.some(e => e[0] === 'route'), false); g.hooks.unmount();
});
test('early receipt uses pre-arrival acknowledgement; invoice transition remains available', () => {
  const f = navigation(build({ status: 'accepted' })); f.render().handleRateDriver(); assert.equal(f.events.length, 0);
  f.render().handleDismissSummary(); assert.deepEqual(f.events[0], ['ack', 'booking', true, undefined]);
  f.hooks.unmount();
  const g = navigation({ ...build({}), paymentHistoryId: 'invoice' });
  g.render().handleOpenInvoice(); assert.equal(g.events.some(e => e[0] === 'route'), false);
  g.render().handleModalDismiss();
  assert.deepEqual(g.events.find(e => e[0] === 'route')[1], { pathname: '/payment-history', params: { paymentId: 'invoice' } });
  g.hooks.unmount();
});

test('mixed cash instructions declare only the remainder after an explicit tap, and stay open on failure', async () => {
  const f = navigation({ ...build({ paymentMode: 'cash', paymentStatus: 'not_required' }), cashRemainder: 2850, mixedTokenAmount: 650 });
  const sent = []; let finish;
  f.params.setPaymentError = message => f.events.push(['error', message]);
  f.params.declareCashPayment = (...args) => { sent.push(args); return new Promise(resolve => { finish = resolve; }); };
  const actions = f.render(); const pending = actions.handleDismissSummary(); await actions.handleDismissSummary();
  assert.deepEqual(sent, [['booking', 2850, 'CDF']]); assert.equal(f.events.some(e => e[0] === 'ack'), false);
  finish({}); await pending; assert.equal(f.events.some(e => e[0] === 'ack'), true); f.hooks.unmount();
  const g = navigation(build({ paymentMode: 'cash', paymentStatus: 'not_required' }));
  g.params.setPaymentError = message => g.events.push(['error', message]);
  g.params.declareCashPayment = async () => { throw Error('offline'); };
  await g.render().handleDismissSummary(); assert.equal(g.events.some(e => e[0] === 'ack'), false);
  assert.ok(g.events.find(e => e[0] === 'error' && e[1])); g.hooks.unmount();
});

const all = node => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(all) : [node, ...all(node.props?.children)];
const words = node => typeof node === 'string' ? node : Array.isArray(node) ? node.map(words).join('') : words(node?.props?.children ?? '');
test('paid footer offers rating, optional dismissal and invoice without initiating another payment', () => {
  const { ArrivalPaymentActions } = loader({ react: React, '@expo/vector-icons': { Ionicons: 'Icon' },
    'react-native': { View: 'View', Text: 'Text', TouchableOpacity: 'Button', ActivityIndicator: 'Spinner',
      Keyboard: { dismiss() {} }, StyleSheet: { create: x => x, hairlineWidth: 1 } },
  })('features/arrival-payment/ArrivalPaymentActions.tsx');
  let rated = 0, closed = 0;
  const props = { completionSummary: { ...build({}), invoiceUrl: '/payment-history' },
    onRateDriver: () => rated++, onDone: () => closed++, onPay: () => assert.fail('already paid') };
  const tree = ArrivalPaymentActions(props);
  const buttons = all(tree).filter(n => n.type === 'Button');
  assert.deepEqual(buttons.map(words), ['Noter le conducteur', 'Pas maintenant', 'Voir la facture']);
  buttons[0].props.onPress(); buttons[1].props.onPress(); assert.equal(rated, 1); assert.equal(closed, 1);
  let continued = 0; props.onContinueJourney = () => continued++;
  const next = all(ArrivalPaymentActions(props)).filter(n => n.type === 'Button');
  assert.deepEqual(next.map(words), ['Continuer vers ma destination', 'Noter le conducteur', 'Pas maintenant', 'Voir la facture']);
  next[0].props.onPress(); assert.equal(continued, 1);
  props.completionSummary = build({ paymentMode: 'cash', paymentStatus: 'not_required' });
  assert.doesNotMatch(words(ArrivalPaymentActions(props)), /Continuer vers ma destination/);
  props.completionSummary = build({ status: 'accepted' });
  assert.doesNotMatch(words(ArrivalPaymentActions(props)), /Noter le conducteur/);
  assert.doesNotMatch(words(ArrivalPaymentActions(props)), /Continuer vers ma destination/);
});
