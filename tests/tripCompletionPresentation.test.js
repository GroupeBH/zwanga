const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const words = node => typeof node === 'string' || typeof node === 'number' ? String(node)
  : Array.isArray(node) ? node.map(words).join(' ') : node?.props ? words(node.props.children) : '';
const all = node => Array.isArray(node) ? node.flatMap(all) : node?.props ? [node, ...all(node.props.children)] : [];
const tick = () => new Promise(resolve => setImmediate(resolve));

test('completed trip opens rating immediately, after confirmed cash only, with one target per account', () => {
  const { NavigationTripEndModal } = loader({
    '@/features/rating/RideRatingPrompt': { RideRatingPrompt: 'Rating' },
    '@/features/driver-payments/ConfirmCashReceipt': { ConfirmCashReceipt: 'Cash' },
    '@/features/navigation/RideInformationAutoDismiss': { RideInformationAutoDismiss: 'AutoDismiss' },
    'react-native': { View: 'View', Text: 'Text', TouchableOpacity: 'Button', ActivityIndicator: 'Spinner', StyleSheet: { create: value => value } },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/features/navigation/RideModal': { RideModal: 'Modal' },
    '../screen-styles/app/trip/navigate/detail/index': { styles: {} },
    './NavigationTripRevenueSummary': { NavigationTripRevenueSummary: 'Revenue' },
  })('features/driver-navigation/NavigationTripEndModal.tsx');
  let rated = 0, dismissed = 0;
  for (const completedWhileAppInactive of [false, true]) {
    const cash = { id: 'b', passengerId: 'p', tripId: 'trip', status: 'completed', droppedOff: true, paymentMode: 'cash', paymentAmount: 3000 };
    const render = (bookings, driverId = 'driver', bottom = 0) => NavigationTripEndModal({
      tripEndNotice: { tripId: 'trip', distanceMeters: 942, completedWhileAppInactive },
      insets: { bottom }, driverId, bookings, trip: { id: 'trip', driverId: 'driver', arrival: { name: 'Destination' } },
      backgroundDisclosureVisible: false, securityModalVisible: false,
      dismissTripEndNotice: () => dismissed++, handleRatePassengersFromTripEnd: () => rated++ });
    const find = (tree, type) => all(tree).find(node => node.type === type);
    const pending = render([cash]);
    assert.equal(find(pending, 'Cash').props.booking, cash);
    assert.equal(find(pending, 'Rating'), undefined);
    assert.equal(find(pending, 'AutoDismiss'), undefined);
    const paid = { ...cash, cashReceivedAt: 'date' };
    for (const bottom of [0, 16, 34, 48]) {
      const sheet = all(render([paid], 'driver', bottom)).find(node => Array.isArray(node.props.style) &&
        node.props.style.some(style => style?.maxHeight === '90%'));
      assert.equal(sheet.props.style.at(-1).paddingBottom, Math.max(bottom, 24) + 24);
    }
    const tree = render([paid, { ...paid, id: 'b2' }, { ...paid, id: 'b3', passengerId: 'p2' }]);
    assert.equal(find(tree, 'AutoDismiss'), undefined);
    const form = find(tree, 'Rating').props;
    assert.deepEqual(form.passengers.map(item => item.id), ['p', 'p2']);
    assert.equal(form.tripId, 'trip');
    assert.equal(find(render([paid], 'another'), 'Rating'), undefined);
    assert.equal(find(render([{ ...paid, paymentMode: 'points', paymentStatus: 'pending' }]), 'Rating'), undefined);
    assert.ok(find(render([]), 'AutoDismiss'));
    assert.doesNotMatch(words(tree), /automatiquement|942|Arrivée détectée|embarquement|veille/);
    form.onMore();
    form.onClose();
  }
  assert.equal(rated, 2); assert.equal(dismissed, 2);
});

function completion() {
  const hooks = hookHarness(), spoken = [], dialogs = [], stopped = [], notices = [];
  const summary = { ledgerVerified: true, cashReceivedAmount: 1200, cashToCollectAmount: 0 };
  const { useDriverCompletionActions } = loader({
    react: hooks.react,
    'react-native': { Platform: { OS: 'android' } },
    '@/utils/navigationSpeech': { NavigationSpeech: { stop: async () => {}, speak: text => spoken.push(text) } },
    '@/services/driverBackgroundLocationTask': { stopDriverBackgroundLocationTracking: async id => stopped.push(id) },
    '@/store/hooks': { useAppDispatch: () => () => {} },
    '@/store/api/baseApi': { baseApi: { util: { invalidateTags: tags => tags } } },
  })('hooks/driver-navigation/useDriverCompletionActions.ts');
  const args = { isMountedRef: { current: true }, presentedTripDestinationKeysRef: { current: new Set() },
    tripEndNoticeRef: { current: null }, setTripEndNotice: notice => notices.push(notice),
    showDialog: dialog => dialogs.push(dialog), getDriverTripRevenueSummary: () => ({ unwrap: async () => summary }),
    tripArrivalCoordinate: null, currentLocationRef: { current: null }, lastAcceptedDriverCoordinateRef: { current: null },
    tripId: 'trip', completedDuringInactiveCandidateRef: { current: false }, activeNavigationDestination: null,
    routeCoordinatesRef: { current: [] }, tripDepartureCoordinate: null, autoCompletingTripRef: { current: false },
    trip: { id: 'trip', status: 'ongoing' }, completeTrip: () => ({ unwrap: async () => ({ status: 'completed' }) }),
    reconcileTripStatus: async () => null, refetchTrip() {}, refetchBookings() {} };
  return { hook: hooks.render(() => useDriverCompletionActions(args)), render: () => hooks.render(() => useDriverCompletionActions(args)), hooks, args, spoken, dialogs, stopped, notices };
}

test('failed automatic completion cannot loop on REST rerenders or repeated GPS fixes', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 100_000 });
  const f = completion(); let requests = 0;
  f.args.completeTrip = () => ({ unwrap: async () => { requests++; throw { status: 409 }; } });
  for (let i = 0; i < 50; i++) { f.render().tryCompleteTripFromNavigation(5); await tick(); }
  assert.equal(requests, 1);
  t.mock.timers.tick(29_999); f.render().tryCompleteTripFromNavigation(5); await tick();
  assert.equal(requests, 1);
  t.mock.timers.tick(1); f.render().tryCompleteTripFromNavigation(5); await tick();
  assert.equal(requests, 2, 'a later GPS fix can retry without a permanent lock');
  f.args.tripId = 'next-trip'; f.render().tryCompleteTripFromNavigation(5); await tick();
  assert.equal(requests, 3, 'a different trip has its own retry budget');
  f.hooks.unmount();
});

test('confirmed automatic completion is not submitted twice while REST status catches up', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 100_000 });
  const f = completion(); let requests = 0;
  f.args.completeTrip = () => ({ unwrap: async () => { requests++; return { status: 'completed' }; } });
  f.render().tryCompleteTripFromNavigation(5); await tick();
  t.mock.timers.tick(60_000);
  f.render().tryCompleteTripFromNavigation(5); await tick();
  assert.equal(requests, 1);
  f.hooks.unmount();
});

test('a late confirmed completion still stops that trip GPS without showing UI after unmount', async () => {
  const f = completion(); let resolve;
  f.args.completeTrip = () => ({ unwrap: () => new Promise(done => { resolve = done; }) });
  f.render().tryCompleteTripFromNavigation(5);
  f.args.isMountedRef.current = false;
  resolve({ status: 'completed' }); await tick();
  assert.deepEqual(f.stopped, ['trip']);
  assert.deepEqual(f.notices, []); assert.deepEqual(f.spoken, []);
  f.hooks.unmount();
});

test('server-confirmed completion uses neutral speech once and hydrates the real cash receipt', async () => {
  const f = completion();
  assert.equal(f.hook.presentCompletedTripFromServerSync({ status: 'ongoing' }), false);
  assert.equal(f.hook.presentCompletedTripFromServerSync({ status: 'completed' }), true);
  await tick();
  assert.equal(f.spoken.length, 1);
  assert.match(f.spoken[0], /Le trajet est terminé/);
  assert.doesNotMatch(f.spoken[0], /automatiquement|destination finale|veille/);
  assert.equal(f.notices.at(-1).revenueSummary.cashReceivedAmount, 1200);
  f.hook.presentCompletedTripFromServerSync({ status: 'completed' }); await tick();
  assert.equal(f.spoken.length, 1, 'REST/socket repeats remain deduplicated');
  assert.ok(f.stopped.includes('trip'));
});

test('approach notices and automatic completion still work; unmount suppresses late speech', async () => {
  const f = completion();
  f.hook.presentTripDestinationNotice({ type: 'driver_near_destination', tripId: 'trip', distanceMeters: 10 });
  await tick();
  assert.equal(f.dialogs.length, 1); assert.match(f.dialogs[0].message, /automatiquement après 10 minutes/);
  assert.match(f.spoken[0], /Zone d'arrivée/);
  f.hook.tryCompleteTripFromNavigation(10); await tick();
  assert.equal(f.spoken.length, 2); assert.match(f.spoken[1], /Le trajet est terminé/);
  assert.equal(f.args.autoCompletingTripRef.current, false);
  const off = completion(); off.hook.presentCompletedTripFromServerSync({ status: 'completed' });
  off.args.isMountedRef.current = false; await tick(); assert.equal(off.spoken.length, 0);
});
