const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const tick = () => new Promise(resolve => setImmediate(resolve));

function fixture(t) {
  const hooks = hookHarness(), calls = [];
  const app = { currentState: 'active' }, env = { foreground: true, background: false, disclosure: null, startResult: true };
  const params = {
    data: { isFocused: true, isTripOngoing: true, tripId: 'synthetic-trip',
      showDialog: () => calls.push('error'), router: {} },
    mapState: { isMountedRef: { current: true }, locationSubscription: { current: null } },
    refs: { isExitingRef: { current: false }, tripDestinationNearSinceMsRef: { current: null } },
    exitActions: { navigateBackSafely() {}, cleanupNavigationUi() {} },
    promptBackgroundDisclosure: async () => { calls.push('disclosure'); return env.disclosure ? await env.disclosure : true; },
    sendDriverLocationToTracking() {},
  };
  const { useDriverLocationTracking } = loader({ react: hooks.react,
    'react-native': { AppState: app, Platform: { OS: 'ios' } },
    '@/hooks/useAppIsActive': { useAppIsActive: () => app.currentState === 'active' },
    '@/services/appActivity': { isAppActive: () => app.currentState === 'active' },
    'expo-location': { Accuracy: { High: 4 },
      getForegroundPermissionsAsync: async () => ({ status: env.foreground ? 'granted' : 'undetermined' }),
      requestForegroundPermissionsAsync: async () => { calls.push('foreground'); return { status: 'granted' }; },
      getBackgroundPermissionsAsync: async () => env.pendingRead ?? ({ status: env.background ? 'granted' : 'undetermined' }),
      requestBackgroundPermissionsAsync: async () => { calls.push('background'); return { status: 'granted' }; },
      hasServicesEnabledAsync: async () => true,
    },
    '../../features/driver-navigation/driverLocationListener': { createDriverLocationListener: () => () => {} },
    '@/services/driverBackgroundLocationTask': {
      startDriverBackgroundLocationTracking: async () => { calls.push('start'); return env.startResult; },
      stopDriverBackgroundLocationTracking: async () => calls.push('stop'),
    },
    '@/services/rideLocationBootstrap': { subscribeBootstrappedRideLocation: () => {
      calls.push('subscribe'); return { remove: () => calls.push('unsubscribe') };
    } },
  })('hooks/driver-navigation/useDriverLocationTracking.ts');
  t.after(() => hooks.unmount());
  return { app, env, calls, params, render: () => hooks.render(() => useDriverLocationTracking(params)) };
}

test('driver navigation does not present a location dialog after leaving during disclosure', async t => {
  const f = fixture(t); let release;
  f.env.disclosure = new Promise(resolve => { release = resolve; });
  f.render(); await tick(); assert.deepEqual(f.calls, ['subscribe', 'disclosure']);
  f.app.currentState = 'background'; f.render(); release(true); await tick();
  assert.deepEqual(f.calls, ['subscribe', 'disclosure', 'unsubscribe']);
  f.app.currentState = 'active'; f.env.disclosure = null; f.render(); await tick();
  assert.deepEqual(f.calls, ['subscribe', 'disclosure', 'unsubscribe', 'subscribe', 'disclosure', 'background', 'start']);
});

test('a pending background permission read cannot delay live navigation or start late', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture(t);
  let release;
  f.env.pendingRead = new Promise(resolve => { release = resolve; });
  f.render(); await tick();
  assert.deepEqual(f.calls, ['subscribe']);
  t.mock.timers.tick(8100); await tick();
  assert.equal(f.render().backgroundTrackingUnavailable, true);
  release({ status: 'granted' }); await tick();
  assert.deepEqual(f.calls, ['subscribe']);
});

test('background GPS start failure is visible without disabling foreground GPS; resume can recover', async t => {
  const f = fixture(t); f.env.background = true; f.env.startResult = false;
  f.render(); await tick(); assert.equal(f.render().backgroundTrackingUnavailable, true);
  assert.ok(f.calls.includes('subscribe'));
  f.app.currentState = 'background'; f.render();
  f.app.currentState = 'active'; f.env.startResult = true; f.render(); await tick();
  assert.equal(f.render().backgroundTrackingUnavailable, false);
  assert.ok(!f.calls.includes('stop'), 'no background GPS stop on screen lock');
});

test('navigation never requests a fresh permission on an inactive screen and preserves live background GPS', async t => {
  const f = fixture(t); f.app.currentState = 'background'; f.env.foreground = false;
  f.render(); await tick(); assert.deepEqual(f.calls, []);
  f.app.currentState = 'active'; f.env.foreground = true; f.env.background = true;
  f.render(); await tick(); assert.deepEqual(f.calls, ['subscribe', 'start']);
  f.app.currentState = 'background'; f.render();
  assert.deepEqual(f.calls, ['subscribe', 'start', 'unsubscribe']);
  f.params.data.isTripOngoing = false; f.render(); assert.ok(f.calls.includes('stop'));
});
