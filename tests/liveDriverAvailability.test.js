const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');

function fixture() {
  const calls = [];
  const state = { enabled: true, ride: false, granted: true, current: true,
    fix: { timestamp: Date.now(), coords: { latitude: -4.3, longitude: 15.3, accuracy: 10 } } };
  const controller = new AbortController();
  const { changeDriverAvailability } = loader({
    'expo-location': {
      hasServicesEnabledAsync: async () => true,
      getForegroundPermissionsAsync: async () => ({ granted: state.granted, canAskAgain: false }),
    },
    '@/services/locationPermissionWait': { waitForLocationPermission: value => value },
    '@/services/nearbyDriverPositionDelivery': {
      acknowledgeDiscoveryPosition: (userId, fix) => { state.ack = [userId, fix]; },
    },
    '@/services/currentLocationRequest': { requestCurrentLocation: async (_, signal, options) => {
      assert.equal(signal, controller.signal);
      assert.equal(options.fallback, false);
      calls.push('gps');
      state.afterFix?.();
      return state.fix;
    } },
    '@/services/nearbyDriverLocation': {
      isNearbyDriverLocationEnabled: async () => state.enabled,
      hasActiveRideLocationSession: async () => state.ride,
      pauseNearbyDriverLocation: async () => calls.push('pause'),
    },
  })('features/home/changeDriverAvailability.ts');
  return { state, calls, toggle: enabled => changeDriverAvailability('driver', enabled, controller.signal,
    () => state.current, async body => { calls.push(body); return { driverOnline: body.available }; }) };
}

test('one fresh fix enables the driver, opting out uses no GPS and keeps ride tracking separate', async () => {
  const f = fixture();
  assert.equal(await f.toggle(true), undefined);
  assert.deepEqual(f.state.ack, ['driver', f.state.fix]);
  assert.deepEqual(f.calls, ['gps', { available: true, position: { ...f.state.fix.coords,
    recordedAt: new Date(f.state.fix.timestamp).toISOString() } }]);
  f.state.ride = true;
  assert.equal(await f.toggle(false), undefined);
  assert.deepEqual(f.calls.slice(2), [{ available: false }, 'pause']);
});

test('missing consent, existing ride, stale GPS or account change never activate dispatch', async () => {
  for (const change of [{ enabled: false }, { granted: false }, { ride: true }, { fix: null },
    { fix: { timestamp: Date.now() - 18000, coords: { latitude: 0, longitude: 0, accuracy: 10 } } }]) {
    const f = fixture();
    Object.assign(f.state, change);
    assert.ok(await f.toggle(true));
    assert.deepEqual(f.calls, 'fix' in change ? ['gps'] : []);
  }
  const f = fixture();
  f.state.afterFix = () => { f.state.current = false; };
  await f.toggle(true);
  assert.deepEqual(f.calls, ['gps']);
});
