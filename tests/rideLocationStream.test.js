const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loader } = require('./helpers/loadTypeScript.cjs');
const flush = () => new Promise(resolve => setImmediate(resolve));

function fixture(t, pending = false) {
  t.mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 100_000 });
  let active = true, activityListener;
  const watches = [], subscriptions = [];
  const stream = loader({
    'expo-location': {
      getForegroundPermissionsAsync: async () => ({ granted: pending.granted }),
      hasServicesEnabledAsync: async () => pending.enabled,
      watchPositionAsync: (options, callback, failed) => {
      const watch = { options, callback, failed, removed: 0, resolve: null };
      watches.push(watch);
      const subscription = { remove: () => watch.removed++ };
      if (pending === 'reject-first' && watches.length === 1) return Promise.reject(new Error('LOCATION_SETTINGS_UNSATISFIED'));
      if (pending.code && watches.length === 1) return Promise.reject({code:pending.code});
      return pending === true || pending.delayed ? new Promise(resolve => { watch.resolve = () => resolve(subscription); }) : Promise.resolve(subscription);
    } },
    './appActivity': {
      isAppActive: () => active,
      subscribeAppActivity: fn => { activityListener = fn; return () => { activityListener = null; }; },
    },
    '@/utils/throttledWarning': { warnThrottled() {} },
  })('services/rideLocationStream.ts');
  const subscribe = (key, callback, silenceMs, options = {}, onSignalLost) => {
    const subscription = stream.subscribeRideLocation(key, options, callback, silenceMs, onSignalLost);
    subscriptions.push(subscription);
    return subscription;
  };
  const fix = (timestamp = Date.now()) => ({ timestamp, coords: { latitude: -4.32, longitude: 15.3, accuracy: 10 } });
  t.after(() => subscriptions.forEach(subscription => subscription.remove()));
  return { ...stream, subscribe, fix, watches, active(value) { active = value; activityListener?.(); }, hasActivityListener: () => !!activityListener };
}

test('a failed registration cannot deliver or stop a later foreground watch', async t => {
  const env = fixture(t, { delayed: true, granted: true, enabled: true });
  const lost = [];
  let fixes = 0;
  env.subscribe('passenger:recovery', () => fixes++, undefined, {}, value => lost.push(value));
  await flush();
  const first = env.watches[0];
  first.failed('unavailable');
  first.resolve();
  await flush();
  assert.equal(first.removed, 1);
  assert.deepEqual(lost, [false, true]);
  env.active(false);
  t.mock.timers.tick(60000);
  await flush();
  assert.equal(env.watches.length, 1);
  env.active(true);
  await flush();
  const second = env.watches[1];
  second.resolve();
  await flush();
  first.callback(env.fix());
  first.failed('late');
  assert.equal(second.removed, 0);
  second.callback(env.fix());
  assert.equal(fixes, 1);
  assert.deepEqual(lost, [false, true, false]);
  env.publishNativeRideLocation('passenger:recovery', env.fix());
  second.failed('late');
  assert.equal(second.removed, 1);
  assert.deepEqual(lost, [false, true, false]);
});

for (const code of ['ERR_LOCATION_UNAUTHORIZED', 'ERR_DENIED_FOREGROUND_LOCATION_PERMISSION', 'ERR_LOCATION_SETTINGS_UNSATISFIED']) {
  test(code + ' pauses registration until permission and services recover without a dialog', async t => {
    const access = {code, granted:false, enabled:false};
    const env = fixture(t, access);
    env.subscribe('driver:blocked', () => {});
    await flush();
    t.mock.timers.tick(60_000); await flush();
    assert.equal(env.watches.length, 1);
    access.granted = true;
    t.mock.timers.tick(60_000); await flush();
    assert.equal(env.watches.length, 1);
    env.active(false);
    access.enabled = true;
    env.active(true); await flush();
    assert.equal(env.watches.length, 2);
    assert.equal(env.watches[1].options.mayShowUserSettingsDialog, false);
  });
}

for (const key of ['driver:trip', 'passenger:booking']) {
  test(`${key}: settings refusal never reopens a system dialog during automatic GPS retries`, async t => {
    const env = fixture(t, 'reject-first');
    const options = { accuracy: 4, timeInterval: 1000, distanceInterval: 5, mayShowUserSettingsDialog: true };
    let updates = 0;
    env.subscribe(key, () => updates++, undefined, options);
    await flush();
    assert.deepEqual(env.watches[0].options, { ...options, mayShowUserSettingsDialog: false });
    assert.equal(options.mayShowUserSettingsDialog, true, 'caller options remain untouched');
    t.mock.timers.tick(14_000); await flush();
    assert.equal(env.watches.length, 1, 'refusal retains the existing retry backoff');
    t.mock.timers.tick(2_000); await flush();
    assert.equal(env.watches.length, 2);
    assert.deepEqual(env.watches[1].options, { ...options, mayShowUserSettingsDialog: false });
    env.watches[1].callback(env.fix());
    assert.equal(updates, 1, 'a recovered foreground fix is still delivered');
    env.publishNativeRideLocation(key, env.fix());
    assert.equal(updates, 2, 'native tracking still takes over');
    assert.equal(env.watches[1].removed, 1);
  });
}

test('screens share a foreground fallback, then reuse native GPS without a second watcher', async t => {
  const env = fixture(t);
  let first = 0, second = 0;
  const a = env.subscribe('driver:trip', () => first++);
  const b = env.subscribe('driver:trip', () => second++);
  await flush();
  assert.equal(env.watches.length, 1);
  env.watches[0].callback(env.fix());
  assert.equal(first, 1); assert.equal(second, 1);
  env.publishNativeRideLocation('driver:trip', env.fix());
  assert.equal(env.watches[0].removed, 1);
  env.watches[0].callback(env.fix()); // late callback from the removed watcher
  assert.equal(first, 2); assert.equal(second, 2);
  a.remove();
  for (let i = 0; i < 1800; i++) {
    t.mock.timers.tick(2000);
    env.publishNativeRideLocation('driver:trip', env.fix());
  }
  assert.equal(env.watches.length, 1, 'no GPS subscription churn over an hour of native updates');
  assert.equal(first, 2);
  assert.equal(second, 1802);
  b.remove(); b.remove();
  assert.equal(env.hasActivityListener(), false);
  t.mock.timers.tick(60_000);
  assert.equal(env.watches.length, 1);
});

test('silent ride watchers restart twice, ignore retired callbacks and recover without parallel watches', async t => {
  const env = fixture(t);
  let fixes = 0;
  const signals = [];
  env.subscribe('driver:trip', () => fixes++, undefined, {}, lost => signals.push(lost));
  await flush();
  for (let i = 0; i < 60; i++) {
    const watch = env.watches.at(-1);
    watch.callback(env.fix(Date.now() + 1));
    watch.callback({ ...env.fix(), coords: { latitude: 91, longitude: 15 } });
    t.mock.timers.tick(2000); await flush();
    assert.equal(env.watches.filter(w => !w.removed).length, 1);
  }
  assert.deepEqual(env.watches.map(w => w.removed), [1, 1, 0]);
  assert.deepEqual(signals, [false, true]);
  env.watches[0].callback(env.fix());
  assert.equal(fixes, 0);
  for (let i = 0; i < 12; i++) {
    env.watches[2].callback(env.fix());
    t.mock.timers.tick(5000); await flush();
  }
  assert.equal(fixes, 12);
  assert.deepEqual(signals, [false, true, false]);
  assert.equal(env.watches.length, 3);
  env.publishNativeRideLocation('driver:trip', env.fix());
  assert.equal(env.watches[2].removed, 1);
});

test('nearby Home uses the slower native heartbeat without GPS churn; stop or silence restores its fallback', async t => {
  const env = fixture(t); let updates = 0;
  env.subscribe('nearby:driver', () => updates++, 120000); await flush();
  env.publishNativeRideLocation('nearby:driver', env.fix());
  assert.equal(env.watches[0].removed, 1);
  for (let i = 0; i < 60; i++) {
    t.mock.timers.tick(60000);
    env.publishNativeRideLocation('nearby:driver', env.fix());
  }
  assert.equal(env.watches.length, 1, 'one hour of nearby fixes adds no parallel foreground watcher');
  assert.equal(updates, 61);
  env.invalidateNativeRideLocation('nearby:other'); assert.equal(env.watches.length, 1);
  env.invalidateNativeRideLocation('nearby:driver'); await flush(); assert.equal(env.watches.length, 2);
  env.publishNativeRideLocation('nearby:driver', env.fix()); assert.equal(env.watches[1].removed, 1);
  t.mock.timers.tick(120000); await flush(); assert.equal(env.watches.length, 3);
});

test('a silent native task resumes foreground GPS within the boarding freshness window', async t => {
  const env = fixture(t);
  env.subscribe('passenger:booking', () => {});
  await flush();
  env.publishNativeRideLocation('passenger:booking', env.fix());
  t.mock.timers.tick(6000);
  assert.equal(env.watches.length, 1);
  t.mock.timers.tick(2000);
  await flush();
  assert.equal(env.watches.length, 2);
  env.publishNativeRideLocation('passenger:booking', env.fix());
  assert.equal(env.watches[1].removed, 1);
});

test('backgrounding stops foreground GPS and timers; returning and unmounting cleanly transfer ownership', async t => {
  const env = fixture(t);
  let updates = 0;
  const sub = env.subscribe('driver:trip', () => updates++);
  await flush();
  env.active(false);
  assert.equal(env.watches[0].removed, 1);
  env.publishNativeRideLocation('driver:trip', env.fix());
  assert.equal(updates, 0);
  t.mock.timers.tick(120_000);
  assert.equal(env.watches.length, 1);
  env.active(true);
  await flush();
  assert.equal(env.watches.length, 2);
  sub.remove();
  assert.equal(env.watches[1].removed, 1);
  env.publishNativeRideLocation('driver:trip', env.fix());
  assert.equal(updates, 0);
});

test('late watcher initialization cannot survive unmount or native takeover', async t => {
  const env = fixture(t, true);
  const sub = env.subscribe('driver:trip', () => assert.fail('late GPS callback'));
  await flush();
  env.publishNativeRideLocation('passenger:other', env.fix());
  assert.equal(env.watches[0].removed, 0);
  sub.remove();
  env.watches[0].resolve();
  await flush();
  assert.equal(env.watches[0].removed, 1);
  env.watches[0].callback(env.fix());
  let updates = 0;
  env.subscribe('driver:new', () => updates++);
  await flush();
  env.publishNativeRideLocation('driver:new', env.fix());
  env.watches[1].resolve();
  await flush();
  assert.equal(env.watches[1].removed, 1);
  assert.equal(updates, 1);
});

test('timed-out watcher cannot start duplicate native subscriptions and a late handle is removed', async t => {
  const env = fixture(t, true); let updates = 0;
  env.subscribe('driver:trip', () => updates++); await flush();
  t.mock.timers.tick(8000); await flush();
  env.watches[0].callback(env.fix()); assert.equal(updates, 0);
  t.mock.timers.tick(16000); await flush();
  assert.equal(env.watches.length, 1, 'retry waits behind the unfinished native registration');
  env.watches[0].resolve(); await flush();
  assert.equal(env.watches[0].removed, 1);
  assert.equal(env.watches.length, 2, 'retry starts only after native completion and cleanup');
  env.watches[1].resolve(); await flush();
  env.watches[1].callback(env.fix()); assert.equal(updates, 1);
});

test('stale, future and invalid native samples never shut down the working fallback', async t => {
  const env = fixture(t);
  let updates = 0;
  env.subscribe('passenger:booking', () => updates++);
  await flush();
  env.publishNativeRideLocation('passenger:booking', env.fix(Date.now() - 9000));
  env.publishNativeRideLocation('passenger:booking', env.fix(Date.now() + 30_000));
  env.publishNativeRideLocation('passenger:booking', { ...env.fix(), coords: { latitude: NaN, longitude: 15 } });
  assert.equal(updates, 0);
  assert.equal(env.watches[0].removed, 0);
});

test('an old discovery fix is not presented as a live Home position', async t => {
  const env = fixture(t); let updates = 0;
  env.subscribe('nearby:driver', () => updates++, 180000); await flush();
  env.publishNativeRideLocation('nearby:driver', env.fix(Date.now() - 60000));
  assert.equal(updates, 0);
  assert.equal(env.watches[0].removed, 0, 'keep the live fallback for the map');
  env.publishNativeRideLocation('nearby:driver', env.fix());
  assert.equal(updates, 1); assert.equal(env.watches[0].removed, 1);
});
