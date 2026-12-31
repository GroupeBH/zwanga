const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

function nodes(tree) {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  return React.isValidElement(tree) ? [tree, ...nodes(tree.props.children)] : [];
}
function text(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(text).join('');
  return React.isValidElement(node) ? text(node.props.children) : '';
}
function fixture(patch = {}) {
  const h = hookHarness(), calls = [];
  const load = loader({ react: { ...React, ...h.react },
    'react-native': { View: 'View', Text: 'Text', TouchableOpacity: 'Button', ActivityIndicator: 'Spinner',
      StyleSheet: { create: x => x, hairlineWidth: 1 } }, '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/features/request-detail/WithdrawRequestDriverButton': { TripDriverWithdrawal: 'Withdrawal' },
    '@/features/driver-navigation/NavigationTripEndModal': { NavigationTripEndModal: 'EndSheet' },
    '@/features/manage-trip/ManageTripBookings': { ManageTripBookings: 'Bookings' },
    '@/features/manage-trip/ManageTripBookingsReadState': { ManageTripBookingsReadState: 'ReadState' },
    '@/features/manage-trip/ManageTripInterruptionNotice': { ManageTripInterruptionNotice: 'InterruptionNotice' },
  });
  const trip = { id: 'trip', price: 2500, status: 'upcoming', departureTime: '2030-01-01T09:00:00Z',
    acceptedPaymentModes: ['cash', 'points'], ...patch };
  const w = { ready: true, busy: false, state: { trip, bookings: [], pendingRatingIds: [], isScreenActive: true, isOwner: true,
    router: { push: route => calls.push(route) }, refetchBookings() {} }, bookingsActions: {},
    actions: Object.fromEntries(['handleStartTrip', 'handleOpenNavigation', 'handleCancelTrip', 'handleOpenTripEdit', 'handlePauseTrip']
      .map(name => [name, () => calls.push(name)])) };
  const model = { data: { trip, tripBookings: [], passengersFirst: false }, config: { label: 'À venir', color: 'green' },
    presentation: { routeLabels: { departure: { title: 'Avenue des Aviateurs', context: 'Gombe', reference: 'Portail bleu' },
      arrival: { title: 'Kintambo Magasin', context: 'Kinshasa' } }, tripPriceLabel: '2 500 FC', tripSeatsLabel: '3 places',
      tripVehicleLabel: 'Voiture', tripVehicleMetaLabel: 'Voiture · Gris', tripVehicleIconName: 'car', tripRouteDistanceLabel: '8 km' },
    bookingState: { setVehicleDetailModalVisible: () => calls.push('vehicle') } };
  const render = (file, props) => h.render(() => load(`features/trip-detail/${file}.tsx`)[file](props));
  return { h, load, w, model, calls, render, header: () => render('DriverTripHeaderActions', { workspace: w }),
    bar: () => render('DriverTripActionsBar', { workspace: w, bottomInset: 24, goHome: () => {} }),
    content: () => render('DriverTripDetailContent', { workspace: w, model }) };
}

test('published owner header exposes named edit/cancel icon buttons; footer only starts the trip', () => {
  const f = fixture(); const header = nodes(f.header()).filter(n => n.type === 'Button');
  assert.deepEqual(header.map(n => n.props.accessibilityLabel), ['Modifier le trajet', 'Annuler le trajet']);
  assert.equal(text(f.header()), '');
  header.forEach(button => button.props.onPress()); assert.deepEqual(f.calls, ['handleOpenTripEdit', 'handleCancelTrip']);
  const separate = fixture(), buttons = nodes(separate.bar()).filter(n => n.type === 'Button');
  assert.deepEqual(buttons.map(n => n.props.accessibilityLabel), ['Démarrer le trajet']);
  assert.equal(text(separate.bar()).includes('Gérer'), false);
  assert.ok(f.load('features/trip-detail/DriverTripWorkspace.styles.ts').driverTripStyles.headerIcon.width >= 44);
  f.h.unmount(); separate.h.unmount();
});

test('a paused trip clearly offers to resume the same trip', () => {
  const f = fixture({ startedAt: '2030-01-01T09:05:00Z' });
  const button = nodes(f.bar()).find(n => n.type === 'Button');
  assert.equal(button.props.accessibilityLabel, 'Reprendre le trajet');
  button.props.onPress();
  assert.deepEqual(f.calls, ['handleStartTrip']);
  f.h.unmount();
});

test('unready or busy owner actions are disabled; ongoing interruption replaces upcoming cancellation', () => {
  for (const patch of [{ ready: false }, { busy: true }]) {
    const f = fixture(); Object.assign(f.w, patch);
    assert.equal(nodes(f.header()).find(n => n.props.accessibilityLabel === 'Annuler le trajet').props.disabled, true);
    const b = fixture(); Object.assign(b.w, patch);
    assert.equal(nodes(b.bar()).find(n => n.type === 'Button').props.disabled, true);
  }
  const f = fixture({ status: 'ongoing' });
  assert.deepEqual(nodes(f.header()).filter(n => n.type === 'Button').map(n => n.props.accessibilityLabel), ['Modifier le trajet', 'Interrompre le trajet']);
  const b = fixture({ status: 'ongoing' }); assert.equal(text(b.bar()), 'Reprendre la navigation');
});

test('completed, expired and request-linked trips retain their dedicated actions', () => {
  const completed = fixture({ status: 'completed' });
  assert.equal(nodes(completed.header()).filter(n => n.type === 'Button').length, 0);
  const done = fixture({ status: 'completed' });
  assert.equal(done.bar(), null);
  done.w.state.pendingRatingIds = ['first', 'second'];
  assert.equal(text(done.bar()), 'Évaluer les passagers');
  done.w.state.pendingRatingIds = ['second'];
  const rating = nodes(done.bar()).find(n => n.props.accessibilityLabel === 'Évaluer les passagers');
  rating.props.onPress(); assert.deepEqual(done.calls, ['/rate/trip']);
  done.w.state.pendingRatingIds = [];
  assert.equal(done.bar(), null);
  assert.deepEqual(done.calls, ['/rate/trip']);
  const expired = fixture({ canReprogram: true, isExpired: true }); assert.equal(text(expired.bar()), 'Reprogrammer le trajet');
  const cancelled = fixture({ status: 'cancelled' }); assert.equal(cancelled.bar(), null);
  const request = fixture({ tripRequestId: 'request' });
  assert.equal(nodes(request.header()).some(n => n.props.accessibilityLabel === 'Annuler le trajet'), false);
  const r = fixture({ tripRequestId: 'request' }); assert.equal(nodes(r.bar()).filter(n => n.type === 'Withdrawal').length, 1);
});

test('device time alone does not remove the existing owner start/edit/cancel actions', () => {
  const late = fixture({ departureTime: '2000-01-01T09:00:00Z' });
  assert.equal(text(late.bar()), 'Démarrer le trajet');
  const header = fixture({ departureTime: '2000-01-01T09:00:00Z' });
  assert.deepEqual(nodes(header.header()).filter(n => n.type === 'Button').map(n => n.props.accessibilityLabel),
    ['Modifier le trajet', 'Annuler le trajet']);
});

test('conflicting upcoming trip offers edit/cancel and a return link without starting or accepting anything', () => {
  const f = fixture(); f.w.returnToRequest = () => f.calls.push('return');
  const tree = f.bar(), buttons = nodes(tree).filter(n => n.type === 'Button');
  assert.deepEqual(buttons.map(text), ['Modifier le trajet', 'Annuler ce trajet']);
  buttons.forEach(button => button.props.onPress());
  assert.deepEqual(f.calls, ['handleOpenTripEdit', 'handleCancelTrip']);
  const Return = f.load('features/request-detail/ConflictRequestReturnButton.tsx').ConflictRequestReturnButton;
  const link = nodes(tree).find(n => n.type === Return);
  assert.equal(link.props.disabled, false);
  const renderedLink = Return(link.props);
  assert.equal(text(renderedLink), 'Revenir à la nouvelle demande');
  renderedLink.props.onPress(); assert.equal(f.calls.at(-1), 'return');
  f.w.busy = true;
  assert.ok(nodes(f.bar()).filter(n => n.type === 'Button').every(n => n.props.disabled));
  assert.equal(nodes(f.bar()).find(n => n.type === Return).props.disabled, true);
});

test('the cancellation link focuses review, never cancelling automatically or starting a trip', () => {
  const f = fixture();
  f.w.returnToRequest = () => f.calls.push('return');
  f.w.state.reviewCancellation = true;
  const buttons = nodes(f.bar()).filter(n => n.type === 'Button');
  assert.deepEqual(buttons.map(text), ['Annuler ce trajet']);
  assert.deepEqual(f.calls, []);
  buttons[0].props.onPress();
  assert.deepEqual(f.calls, ['handleCancelTrip']);
});

test('conflict return preserves the guarded withdrawal and never offers upcoming cancellation during a ride', () => {
  const request = fixture({ tripRequestId: 'request' });
  request.w.returnToRequest = () => request.calls.push('return');
  const withdrawal = nodes(request.bar()).find(n => n.type === 'Withdrawal');
  assert.equal(withdrawal.props.onWithdrawn, request.w.returnToRequest);
  assert.equal(text(request.bar()).includes('Annuler ce trajet'), false);
  const ongoing = fixture({ status: 'ongoing' }); ongoing.w.returnToRequest = () => {};
  assert.equal(text(ongoing.bar()).includes('Reprendre la navigation'), true);
  assert.equal(text(ongoing.bar()).includes('Annuler ce trajet'), false);
  const cancelled = fixture({ status: 'cancelled' }); cancelled.w.returnToRequest = () => {};
  assert.ok(cancelled.bar(), 'return link remains after closure');
});

test('secondary vehicle/payment details collapse without losing the addresses, reference or original fare unit', () => {
  const f = fixture(); let view = f.content();
  const route = nodes(view).find(n => n.props.labels === f.model.presentation.routeLabels);
  assert.equal(route.props.showContext, false);
  assert.ok(text(view).includes('2 500 FC / place')); assert.equal(text(view).includes('Paiements'), false);
  nodes(view).find(n => n.props.accessibilityLabel === 'Véhicule, adresses et paiements').props.onPress();
  view = f.content(); assert.equal(nodes(view).find(n => n.props.labels).props.showContext, true);
  assert.ok(text(view).includes('Paiements : Cash · Jetons'));
  const request = fixture({ tripRequestId: 'request' }); assert.ok(text(request.content()).includes('2 500 FC pour le trajet'));
});

test('pending passenger actions open in the same detail and are disabled during stale reads', () => {
  const f = fixture(); f.model.data.tripBookings = [{ id: 'booking', status: 'pending' }];
  f.w.ready = false; const view = f.content(), bookings = nodes(view).find(n => n.type === 'Bookings');
  assert.ok(text(view).includes('1 à confirmer'));
  assert.equal(bookings.props.compact, true); assert.equal(bookings.props.actionsDisabled, true);
  assert.equal(bookings.props.bookingsActions, f.w.bookingsActions);
  assert.equal(bookings.props.tracking.visibleBookings, f.model.data.tripBookings);
});

test('compact address context is opt-in, full accessibility label and pickup reference remain intact', () => {
  const f = fixture();
  const render = showContext => {
    const C = f.load('components/trip/RouteLocationDetails.tsx').RouteLocationDetails.type;
    const tree = C({ labels: f.model.presentation.routeLabels, showContext });
    return nodes(tree).flatMap(n => typeof n.type === 'function' ? nodes(n.type(n.props)) : [n]);
  };
  assert.ok(render(false).some(n => n.props.accessibilityLabel?.includes('Gombe')));
  assert.ok(render(false).some(n => text(n) === 'Référence : Portail bleu'));
  assert.equal(render(false).some(n => n.type === 'Text' && text(n) === 'Gombe'), false);
  assert.ok(render(undefined).some(n => n.type === 'Text' && text(n) === 'Gombe'));
});


const cashBooking = { id: 'b', passengerId: 'p', tripId: 'trip', droppedOff: true, status: 'completed',
  paymentMode: 'cash', paymentAmount: 2500, paymentCurrency: 'CDF' };
test('new cash to collect reveals the booking without needing a tap', () => {
  const f = fixture({ status: 'ongoing' });
  const open = () => nodes(f.content()).some(node => node.type === 'Bookings');
  assert.equal(open(), false);
  f.model.data.tripBookings = [cashBooking];
  f.content(); assert.ok(open());
  nodes(f.content()).find(node => node.props.accessibilityLabel === 'Voir les réservations des passagers').props.onPress();
  f.model.data.tripBookings = [{ ...cashBooking }];
  f.content(); assert.equal(open(), false);
  f.h.unmount();
});

function ratingFixture(status = 'ongoing') {
  const f = fixture({ status, driverId: 'd' });
  const state = f.w.state;
  state.userId = 'd'; state.bookings = [cashBooking];
  state.router.replace = path => f.calls.push(['replace', path]);
  const sheet = () => f.render('DriverTripEndRating', { workspace: f.w })?.props;
  const render = () => { sheet(); return sheet(); };
  const finish = () => { state.trip = { ...state.trip, status: 'completed' }; };
  const collect = () => { state.bookings = [{ ...cashBooking, cashReceivedAt: '2026-01-01T00:00:00Z' }]; };
  return { ...f, render, state, finish, collect };
}

test('driver detail waits for both completion and cash before offering ratings once', () => {
  for (const cashFirst of [false, true]) {
    const f = ratingFixture();
    f.render();
    (cashFirst ? f.collect : f.finish)();
    assert.ok(!f.render()?.tripEndNotice);
    f.w.ready = false;
    (cashFirst ? f.finish : f.collect)();
    assert.ok(!f.render()?.tripEndNotice);
    f.w.ready = true;
    const prompt = f.render();
    assert.equal(prompt.tripEndNotice.tripId, 'trip');
    assert.equal(prompt.bookings[0].passengerId, 'p');
    if (cashFirst) {
      prompt.handleRatePassengersFromTripEnd();
      assert.deepEqual(f.calls, []);
      f.render().onDismiss(); f.render().onDismiss();
      assert.deepEqual(f.calls, ['/rate/trip']);
    } else {
      prompt.dismissTripEndNotice();
      assert.deepEqual(f.calls, []);
      f.render().onDismiss(); f.render().onDismiss();
      assert.deepEqual(f.calls, [['replace', '/(tabs)']]);
    }
    f.collect(); assert.ok(!f.render()?.tripEndNotice);
    f.h.unmount();
  }
});

test('no automatic rating on historical details, inactive screens or wrong owner', () => {
  for (const scenario of ['history', 'blur', 'other']) {
    const f = ratingFixture(scenario === 'history' ? 'completed' : 'ongoing');
    f.render();
    if (scenario === 'blur') { f.state.isScreenActive = false; f.render(); f.state.isScreenActive = true; }
    if (scenario === 'other') f.state.userId = 'other';
    f.collect(); f.finish();
    assert.ok(!f.render()?.tripEndNotice);
    f.h.unmount();
  }
});
