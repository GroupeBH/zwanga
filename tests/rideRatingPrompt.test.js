const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const { contrast } = require('./helpers/contrast.cjs');
const all = n => Array.isArray(n) ? n.flatMap(all) : n?.props ? [n, ...all(n.props.children)] : [];
const text = n => Array.isArray(n) ? n.map(text).join(' ') : typeof n === 'string' ? n : n?.props ? text(n.props.children) : '';
const native = { TouchableOpacity: 'Button', View: 'View', Text: 'Text', ActivityIndicator: 'Spinner', ScrollView: 'Scroll', StyleSheet: { create: s => s } };
const button = (tree, label) => all(tree).find(n => n.type === 'Button' && (n.props.accessibilityLabel === label || text(n).trim() === label));

function fixture(passengers) {
  const hooks = hookHarness(), calls = [];
  const env = { foreground: true, visible: true, version: 1, closed: 0, rated: [], review: async () => ({}), trip: { id: 't', driverId: 'd', driverName: 'Conducteur' } };
  const userId = passengers ? 'd' : 'p';
  const { RideRatingPrompt } = loader({
    react: { ...React, ...hooks.react, useContext: () => env.visible },
    'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/features/navigation/RideInformationAutoDismiss': { RideInformationAutoDismiss: 'Timer' },
    '@/features/navigation/rideOverlayContext': { RideOverlayVisibilityContext: {} },
    '@/hooks/useAppIsActive': { useAppIsActive: () => env.foreground },
    '@/services/tokenSession': { getTokenSessionVersion: () => env.version },
    '@/store/api/reviewApi': {
      useGetMyRatedTripsQuery: () => env.query ?? ({ currentData: { userId, ratedTripIds: env.rated } }),
      useCreateReviewMutation: () => [data => { calls.push(data); return { unwrap: env.review }; }, { isLoading: false }],
    },
    '@/store/api/tripApi': { useGetTripByIdQuery: () => ({ currentData: env.trip }) },
    '@/utils/errorHelpers': { getApiErrorMessage: (_e, message) => message },
  })('features/rating/RideRatingPrompt.tsx');
  const render = () => hooks.render(() => RideRatingPrompt({ userId, tripId: 't', passengers,
    summary: 'Reçu', details: 'Détails du reçu', onClose: () => env.closed++ }));
  const tap = label => button(render(), label).props.onPress();
  return { render, tap, calls, env, hooks };
}

test('stars open without a tap, offer details or dismissal, and never save a default review', () => {
  const f = fixture();
  assert.equal(all(f.render()).filter(n => n.props.accessibilityRole === 'radio').length, 5);
  assert.equal(all(f.render()).some(n => n.type === 'Timer'), false);
  assert.equal(button(f.render(), 'Envoyer'), undefined);
  f.tap('Reçu'); assert.match(text(f.render()), /Détails du reçu/);
  f.tap('Plus tard'); assert.equal(f.env.closed, 1); assert.deepEqual(f.calls, []);
  f.hooks.unmount();
});

test('one explicit passenger review per completed trip, double tap locked, late session ignored', async () => {
  const f = fixture(); let release;
  f.env.review = () => new Promise(resolve => { release = resolve; });
  f.tap('4 sur 5');
  const submit = button(f.render(), 'Envoyer').props.onPress;
  const pending = submit(); await submit();
  assert.deepEqual(f.calls, [{ tripId: 't', ratedUserId: 'd', rating: 4 }]);
  f.env.version++; release(); await pending;
  assert.equal(f.env.closed, 0);
  f.hooks.unmount();
});

test('shared trip advances only after success, resetting stars for the next passenger', async () => {
  const f = fixture([{ id: 'p1', name: 'Un' }, { id: 'p2', name: 'Deux' }]);
  f.env.review = async () => { throw Error('offline'); };
  f.tap('2 sur 5'); await f.tap('Envoyer');
  assert.match(text(f.render()), /Avis non envoyé/);
  f.env.review = async () => ({});
  const firstReview = button(f.render(), 'Envoyer').props.onPress;
  await firstReview(); f.env.rated = ['t'];
  assert.match(text(f.render()), /Deux/); assert.equal(f.env.closed, 0);
  assert.equal(button(f.render(), 'Envoyer'), undefined);
  await firstReview();
  assert.equal(f.calls.length, 2, 'a stale button cannot send a second review for the previous passenger');
  f.tap('5 sur 5'); await f.tap('Envoyer');
  assert.deepEqual(f.calls.map(c => [c.ratedUserId, c.rating]), [['p1', 2], ['p1', 2], ['p2', 5]]);
  assert.equal(f.env.closed, 1); f.hooks.unmount();
});

test('reopening a shared ride skips prior ratings even after a new submission and a refresh', async () => {
  const f = fixture([{ id: 'p1', name: 'Un' }, { id: 'p2', name: 'Deux' }, { id: 'p3', name: 'Trois' }]);
  const data = { userId: 'd', ratedTripIds: ['t'], ratedUserIds: ['p1'] };
  f.env.query = { currentData: data };
  assert.match(text(f.render()), /Deux/);
  f.tap('3 sur 5'); await f.tap('Envoyer');
  assert.match(text(f.render()), /Trois/);
  f.env.query = { currentData: { ...data, ratedUserIds: ['p1', 'p2', 'p3'] } };
  assert.match(text(f.render()), /Avis enregistré/);
  assert.equal(button(f.render(), '5 sur 5'), undefined);
  assert.equal(button(f.render(), 'Avis détaillé'), undefined);
  assert.deepEqual(f.calls, [{ tripId: 't', ratedUserId: 'p2', rating: 3 }]);
  f.hooks.unmount();
});

test('unavailable or stale ratings cannot be submitted from a completed ride', () => {
  const f = fixture([{ id: 'p', name: 'Un' }]);
  const cached = { userId: 'd', ratedTripIds: [], ratedUserIds: [] };
  for (const query of [{ isFetching: true, currentData: cached }, { isError: true, error: {}, currentData: cached },
    { currentData: { ...cached, userId: 'other' } }, { currentData: { ...cached, ratedUserIds: ['p'] } }]) {
    f.env.query = query;
    assert.equal(button(f.render(), '5 sur 5'), undefined);
    assert.equal(button(f.render(), 'Avis détaillé'), undefined);
  }
  f.hooks.unmount();
});

test('already rated, wrong trip, same account and hidden panels cannot submit', () => {
  for (const change of [{ rated: ['t'] }, { trip: { id: 'other', driverId: 'd' } },
    { trip: { id: 't', driverId: 'p' } }, { visible: false }, { foreground: false }]) {
    const f = fixture(); Object.assign(f.env, change);
    assert.equal(button(f.render(), '5 sur 5'), undefined);
    assert.equal(f.calls.length, 0); f.hooks.unmount();
  }
});

test('toasts queue without blocking navigation or competing for announcements', () => {
  const store = loader()('features/navigation/rideOverlayStore.ts').createRideOverlayStore();
  const close = store.registerToast('first'), closeNext = store.registerToast('next');
  assert.equal(store.isBusy(), false);
  assert.equal(store.getActiveToast(), 'first');
  store.put({ id: 'payment', scope: 'global', priority: 70 });
  assert.equal(store.getActiveToast(), null);
  store.remove('payment');
  assert.equal(store.getActiveToast(), 'first');
  close(); assert.equal(store.getActiveToast(), 'next'); closeNext();
  assert.equal(store.getActiveToast(), null);
});

test('the payment toast does not capture the screen, yields to decisions and is readable', () => {
  const store = loader()('features/navigation/rideOverlayStore.ts').createRideOverlayStore();
  store.registerToast('first');
  const { RideToast } = loader({ 'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 24 }) },
    react: { ...React, useId: () => 'first', useContext: () => store, useLayoutEffect: () => {}, useSyncExternalStore: (_sub, snapshot) => snapshot() },
    './rideOverlayContext': { RideOverlayContext: {} },
    './RideInformationAutoDismiss': { RideInformationAutoDismiss: 'Timer' },
  })('features/navigation/RideToast.tsx');
  let closed = 0;
  const render = () => RideToast({ title: 'Payé', noticeKey: 'b', onClose: () => closed++ });
  const tree = render();
  assert.equal(tree.props.pointerEvents, 'box-none');
  const background = all(tree).find(n => n.props.accessibilityLiveRegion).props.style.backgroundColor;
  assert.ok(contrast(background, all(tree).find(n => n.type === 'Text').props.style.color) >= 4.5);
  const timer = all(tree).find(n => n.type === 'Timer');
  assert.equal(timer.props.noticeKey, 'b'); timer.props.onDismiss(); assert.equal(closed, 1);
  store.blockNative('native', true); assert.equal(render(), null);
  store.blockNative('native', false); assert.ok(render());
  store.put({ id: 'sos', scope: 'global', priority: 100 }); assert.equal(render(), null);
});
