// Run offline with node --test scripts/audits/probe-location-registration.cjs.
// Real Expo JS + Zwanga foreground stream. Only native I/O, activity and time are simulated.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('../../tests/helpers/loadTypeScript.cjs');
const flush = () => new Promise(resolve => setImmediate(resolve));

for (const os of ['ios', 'android']) for (const rejected of [false, true]) {
  test(os + ' GPS foreground registration, native ' + (rejected ? 'refusal' : 'success'), async t => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 100_000 });
    let attempts = 0, removals = 0;
    const bridge = {
      async watchPositionImplAsync() {
        attempts++;
        if (rejected) throw new Error('LOCATION_SETTINGS_UNSATISFIED');
      },
      async removeWatchAsync() { removals++; },
    };
    const mocks = {
      expo: { isRunningInExpoGo: () => false },
      'expo-modules-core': { createPermissionHook: () => null, Platform: { OS: os } },
      './ExpoLocation': bridge, './Location.types': {},
      './LocationEventEmitter': { LocationEventEmitter: { addListener: () => ({}), removeSubscription() {} } },
      './appActivity': { isAppActive: () => true, subscribeAppActivity: () => () => {} },
      '@/utils/throttledWarning': { warnThrottled() {} },
    };
    const load = loader(mocks);
    const subscribers = load('node_modules/expo-location/build/LocationSubscribers.js');
    mocks['./LocationSubscribers'] = subscribers;
    mocks['expo-location'] = load('node_modules/expo-location/build/Location.js');
    const { subscribeRideLocation } = load('services/rideLocationStream.ts');
    const subscription = subscribeRideLocation('driver:synthetic', {}, () => {});
    try {
      await flush();
      for (let i = 0; i < 300; i++) {
        t.mock.timers.tick(2000);
        await flush();
      }
    } finally { subscription.remove(); }
    const retained = Object.keys(subscribers.LocationSubscriber.callbacks).length;
    t.diagnostic(JSON.stringify({ simulatedSeconds: 600, attempts, removals, retained }));
    assert.ok(attempts > 0);
    assert.equal(retained, 0, 'Expo retained foreground location callbacks after unsubscribe');
    const registration = mocks['expo-location'].watchPositionAsync({}, () => {}, () => {});
    if (rejected) await assert.rejects(registration, /LOCATION_SETTINGS_UNSATISFIED/);
    else (await registration).remove();
    assert.equal(Object.keys(subscribers.LocationSubscriber.callbacks).length, 0);
    assert.equal(Object.keys(subscribers.LocationErrorSubscriber.callbacks).length, 0);
    assert.equal(removals, rejected ? 0 : attempts, 'one native removal per successful registration');
  });
}
