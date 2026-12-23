const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');

function fixture(saved) {
  const counts = { reads: 0, writes: 0, removes: 0 };
  let stored = saved ?? JSON.stringify({ tripId: 'trip', arrivalCoordinate: { latitude: -4.4, longitude: 15.4 },
    lastDriverCoordinate: { latitude: -4.3, longitude: 15.3 }, nearDestinationSinceMs: null,
    autoCompleteDistanceMeters: null, autoCompleteDwellMs: null });
  const load = loader({
    '../nearbyDriverLocation': { pauseNearbyDriverLocation: async () => {} },
    '@react-native-async-storage/async-storage': {
      getItem: async () => { counts.reads++; return stored; },
      setItem: async (_key, value) => { counts.writes++; stored = value; },
      removeItem: async () => { counts.removes++; stored = null; },
    },
    'expo-location': {}, 'react-native': { Platform: { OS: 'ios' } },
    './driverTaskLifecycle': { stopRegisteredDriverBackgroundLocationTask: async () => {} },
    './driverGpsProfile': { stopDriverGpsProfile: async () => {} },
    '@/services/tokenRefresh': { hasRecoverableSession: async () => true },
    '@/store': { store: { dispatch: () => Object.assign(Promise.resolve({ data: {} }), { reset() {}, abort() {} }) } },
    '@/store/api/tripApi': { tripApi: { endpoints: { completeTrip: { initiate: id => id } } } },
  });
  return { counts, value: () => stored, session: load('services/driverBackgroundLocationSession.ts'),
    completion: load('services/background/driverTripCompletion.ts') };
}

test('moving checkpoints are spaced in transit and immediate within 500 m', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 100000 });
  const f = fixture();
  const sample = async latitude => {
    await f.completion.evaluateBackgroundTripEnd('trip', [{
      timestamp: Date.now(), coords: { latitude, longitude: 15.4, accuracy: 5 },
    }]);
    t.mock.timers.tick(1000);
  };
  for (let i = 0; i < 60; i++) await sample(-4.392 - i * 0.00005);
  assert.equal(f.counts.writes, 6);
  assert.equal(JSON.parse(f.value()).lastDriverFixAt, 150000);
  await sample(-4.397);
  await sample(-4.39705);
  assert.equal(f.counts.writes, 8);
  assert.equal(JSON.parse(f.value()).lastDriverFixAt, 161000);
});

test('a restart preserves a fresh crossing after cruising and rejects an expired one', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const sample = (f, latitude) => f.completion.evaluateBackgroundTripEnd('trip', [{
    timestamp: Date.now(), coords: { latitude, longitude: 15.4, accuracy: 5 },
  }]);
  const before = fixture();
  await sample(before, -4.394);
  t.mock.timers.tick(1000);
  await sample(before, -4.3941);
  assert.equal(before.counts.writes, 1);
  t.mock.timers.tick(1000);
  assert.equal(await sample(before, -4.399), false);
  assert.equal(JSON.parse(before.value()).lastDriverFixAt, Date.now());
  const resumed = fixture(before.value());
  assert.equal(await resumed.completion.evaluateBackgroundTripEnd('trip', [{
    timestamp: Date.now() - 500, coords: { latitude: -4.401, longitude: 15.4, accuracy: 5 },
  }]), false, 'a delayed point cannot create a reverse crossing');
  assert.equal(resumed.counts.writes, 0);
  t.mock.timers.tick(8000);
  assert.equal(await sample(fixture(before.value()), -4.401), true);
  t.mock.timers.tick(23000);
  assert.equal(await sample(fixture(before.value()), -4.401), false);
});

test('one hour of identical samples loads once and writes no identical checkpoint', async () => {
  const f = fixture();
  for (let i = 0; i < 1800; i++) await f.completion.evaluateBackgroundTripEnd('trip', [{
    timestamp: Date.now(), coords: { latitude: -4.3, longitude: 15.3, accuracy: 5 },
  }]);
  assert.deepEqual(f.counts, { reads: 1, writes: 0, removes: 0 });
});

test('changed fixes and dwell state remain durable; concurrent writes cannot restore a stopped trip', async () => {
  const f = fixture();
  await f.session.updateActiveDriverBackgroundTripSession(current => ({ ...current,
    nearDestinationSinceMs: 123, lastDriverCoordinate: { latitude: -4.39, longitude: 15.39 } }));
  assert.equal(JSON.parse(f.value()).nearDestinationSinceMs, 123); assert.equal(f.counts.writes, 1);
  await Promise.all([
    f.session.updateActiveDriverBackgroundTripSession(current => ({ ...current, nearDestinationSinceMs: 456 })),
    f.session.clearActiveDriverBackgroundTripId('trip'),
    f.session.updateActiveDriverBackgroundTripSession(current => ({ ...current, nearDestinationSinceMs: 789 })),
  ]);
  assert.equal(f.value(), null); assert.equal(await f.session.getActiveDriverBackgroundTripSession(), null);
});

test('stopping the previous ride never deletes a newly started ride', async () => {
  const f = fixture();
  await f.session.setActiveDriverBackgroundTripId('new-trip');
  assert.equal(await f.session.clearActiveDriverBackgroundTripId('trip'), false);
  assert.equal(JSON.parse(f.value()).tripId, 'new-trip');
});
