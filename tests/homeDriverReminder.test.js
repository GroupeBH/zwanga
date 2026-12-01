const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const { homeDriverSetupNotice } = loader()('features/home/homeDriverSetupNotice.ts');
const summary = (role = 'passenger', status = null, vehicles = 0) => ({
  user: { id: 'test-account', role }, identity: status ? { status } : null, stats: { vehicles },
});

test('driver reminder distinguishes KYC, pending review, vehicle and activation without guessing unknown data', () => {
  for (const status of [null, 'rejected']) assert.equal(homeDriverSetupNotice(summary('passenger', status), 'test-account').key, 'identity');
  assert.equal(homeDriverSetupNotice(summary('driver'), 'test-account').key, 'identity');
  const pending = homeDriverSetupNotice(summary('passenger', 'pending'), 'test-account');
  assert.equal(pending.key, 'pending'); assert.equal(pending.startOnboarding, false);
  assert.equal(homeDriverSetupNotice(summary('passenger', 'approved'), 'test-account').key, 'vehicle');
  assert.equal(homeDriverSetupNotice(summary('passenger', 'approved', 1), 'test-account').key, 'activate');
  for (const role of ['driver', 'both']) assert.equal(homeDriverSetupNotice(summary(role, 'approved'), 'test-account'), null);
  for (const data of [undefined, { user: { id: 'test-account', role: 'driver' } }, summary()]) {
    assert.equal(homeDriverSetupNotice(data, 'different-account'), null);
  }
  assert.equal(homeDriverSetupNotice({ ...summary(), identity: undefined }, 'test-account'), null);
  assert.equal(homeDriverSetupNotice({ ...summary('passenger', 'approved'), stats: {} }, 'test-account'), null);
  const approved = { ...summary(), profileState: { version: 1, userId: 'test-account',
    identity: { status: 'approved', rejectionReason: null }, driver: { status: 'vehicle_required', nextAction: 'add_vehicle',
      activeVehicleCount: 0, requested: true, canPublish: false } } };
  assert.equal(homeDriverSetupNotice(approved, 'test-account').key, 'vehicle', 'server contract wins over stale legacy identity');
  approved.profileState.driver.status = 'restricted';
  assert.equal(homeDriverSetupNotice(approved, 'test-account'), null, 'do not advertise onboarding as a way around restrictions');
});

function timerFixture(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = hookHarness(); t.after(() => h.unmount());
  const { useHomeDriverReminder } = loader({ react: h.react })('hooks/home/useHomeDriverReminder.ts');
  const props = { enabled: true, userId: 'test-account', noticeKey: 'identity', busy: false };
  return { props, h, draw: () => h.render(() => useHomeDriverReminder(props)), tick: ms => t.mock.timers.tick(ms) };
}

test('reminder opens at ten seconds, closes and does not repeat after switching or refocusing', t => {
  const f = timerFixture(t);
  assert.equal(f.draw().visible, false); f.tick(9999); assert.equal(f.draw().visible, false);
  f.tick(1); assert.equal(f.draw().visible, true);
  f.props.busy = true; assert.equal(f.draw().visible, true, 'its own overlay must not close it');
  f.draw().dismiss(); f.props.busy = false; assert.equal(f.draw().visible, false);
  f.props.enabled = false; f.draw(); f.props.enabled = true; f.draw(); f.tick(60000);
  assert.equal(f.draw().visible, false);
});

test('leaving driver Home, backgrounding, an active ride or another modal cancels the countdown', t => {
  const f = timerFixture(t);
  f.draw(); f.tick(9000); f.props.enabled = false; f.draw(); f.tick(60000); assert.equal(f.draw().visible, false);
  f.props.enabled = true; f.draw(); f.tick(9999); assert.equal(f.draw().visible, false);
  f.props.busy = true; f.draw(); f.tick(60000); assert.equal(f.draw().visible, false);
  f.props.busy = false; f.draw(); f.tick(10000); assert.equal(f.draw().visible, true);
  f.props.enabled = false; assert.equal(f.draw().visible, false);
  f.props.enabled = true; assert.equal(f.draw().visible, false);
});

test('unknown identity, changed account and completed KYC invalidate obsolete callbacks and notices', t => {
  const f = timerFixture(t);
  f.draw(); f.tick(9000); f.props.noticeKey = undefined; f.draw(); f.tick(60000); assert.equal(f.draw().visible, false);
  f.props.noticeKey = 'vehicle'; f.draw(); f.tick(9000); f.props.userId = 'second-account'; f.draw();
  f.tick(1000); assert.equal(f.draw().visible, false); f.tick(9000); assert.equal(f.draw().visible, true);
  f.props.noticeKey = undefined; assert.equal(f.draw().visible, false);
  f.h.unmount(); f.tick(10000);
});

const nodes = element => Array.isArray(element) ? element.flatMap(nodes)
  : React.isValidElement(element) ? [element, ...nodes(element.props.children)] : [];
const text = node => typeof node === 'string' ? node : Array.isArray(node) ? node.map(text).join('')
  : React.isValidElement(node) ? text(node.props.children) : '';

test('real reminder uses an in-app overlay, correct profile journey and dismissible actions with no mutation', t => {
  const h = hookHarness(); t.after(() => h.unmount());
  let data = summary(), noticeProps, queryOptions, fetching = false, failed = false;
  const routes = [], closed = [];
  const { HomeDriverSetupReminder } = loader({ react: { ...React, ...h.react, useSyncExternalStore: (_s, get) => get() },
    'react-native': { View: 'View', Text: 'Text', ScrollView: 'Scroll', TouchableOpacity: 'Button', StyleSheet: { create: s => s } },
    '@expo/vector-icons': { Ionicons: 'Icon' }, 'expo-router': { useRouter: () => ({ push: route => routes.push(route) }) },
    '@/store/api/userApi': { useGetProfileSummaryQuery: (_args, options) => { queryOptions = options; return { data, isFetching: fetching, isError: failed }; } },
    '@/hooks/useDisplayReads': { useDisplayReadsEnabled: enabled => enabled },
    '@/hooks/home/useHomeDriverReminder': { useHomeDriverReminder: props => { noticeProps = props; return { visible: true, dismiss: () => closed.push(true) }; } },
    '@/features/navigation/RideOverlayProvider': { useRideOverlayStore: () => null },
    '@/features/navigation/RideModal': { RideModal: 'Modal' },
  })('components/home/HomeDriverSetupReminder.tsx');
  const draw = (enabled = true) => h.render(() => HomeDriverSetupReminder({ enabled, userId: 'test-account' }));
  for (const status of [null, 'pending', 'approved']) {
    data = summary('passenger', status);
    const tree = draw(); assert.equal(tree.props.inApp, true);
    const buttons = nodes(tree).filter(n => n.type === 'Button');
    assert.equal(buttons.length, 2); assert.equal(text(buttons[1]), 'Plus tard');
    buttons[0].props.onPress(); buttons[1].props.onPress(); tree.props.onRequestClose();
    assert.deepEqual(routes.pop(), status === 'pending' ? '/profile' : { pathname: '/profile', params: { openDriverOnboarding: '1' } });
    assert.equal(noticeProps.enabled, true); assert.equal(queryOptions.pollingInterval, 0);
  }
  assert.equal(closed.length, 9);
  draw(false); assert.equal(queryOptions.skip, true); assert.equal(noticeProps.enabled, false);
  fetching = true; draw(); assert.equal(noticeProps.enabled, false);
  fetching = false; failed = true; draw(); assert.equal(noticeProps.enabled, false);
});
