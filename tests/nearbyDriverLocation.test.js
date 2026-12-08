const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const fix = (now, latitude = 0) => ({ timestamp: now, coords: { latitude, longitude: 0, accuracy: 20 } });
const policy = loader()('services/nearbyDriverLocationPolicy.ts');

test('discovery accepts old positions without an age limit', () => {
  const now = Date.now();
  for (const age of [0, 30000, 30001, 60000, 300000, 86400000, 90 * 86400000]) {
    assert.equal(policy.isUsableNearbyDriverPosition(fix(now - age), now), true, `age ${age}`);
  }
});

test('GPS policy still rejects inaccurate, future, mocked and malformed fixes', () => {
  const now = 100000;
  assert.equal(policy.isUsableNearbyDriverPosition(fix(now), now), true);
  for (const value of [fix(now + 5001), fix(NaN), fix(Infinity), fix(-Infinity), fix(-1e20), fix(now, NaN), fix(now, 91),
    { ...fix(now), coords: { ...fix(now).coords, longitude: 181 } },
    { ...fix(now), mocked: true }, ...[null, -1, Infinity, 251].map(accuracy => ({
      ...fix(now), coords: { ...fix(now).coords, accuracy },
    }))]) assert.equal(policy.isUsableNearbyDriverPosition(value, now), false);
});

test('moving and stationary drivers update every 3 minutes, only with a newer fix', () => {
  const start = 100000, previous = fix(start);
  assert.equal(policy.shouldSendNearbyDriverPosition(null, previous, 0, start), true);
  assert.equal(policy.shouldSendNearbyDriverPosition(previous, fix(start + 59999, 1), start, start + 59999), false);
  assert.equal(policy.shouldSendNearbyDriverPosition(previous, fix(start + 60000, 0.002), start, start + 60000), false);
  assert.equal(policy.shouldSendNearbyDriverPosition(previous, fix(start + 60000, 0.0001), start, start + 60000), false);
  assert.equal(policy.shouldSendNearbyDriverPosition(previous, fix(start + 179999), start, start + 179999), false);
  assert.equal(policy.shouldSendNearbyDriverPosition(previous, fix(start + 180000), start, start + 180000), true);
  assert.equal(policy.shouldSendNearbyDriverPosition(previous, fix(start + 180000), start + 20000, start + 180000), true, 'HTTP response latency does not double the period');
  assert.equal(policy.shouldSendNearbyDriverPosition(previous, previous, start, start + 120000), false);
});

test('old discovery fixes keep ordering and the 3-minute upload cadence', () => {
  const now = Date.now(), previous = fix(now - 86400000);
  assert.equal(policy.shouldSendNearbyDriverPosition(null, previous, 0, now), true);
  assert.equal(policy.shouldSendNearbyDriverPosition(previous, fix(previous.timestamp + 1000), now, now + 1000), false);
  assert.equal(policy.shouldSendNearbyDriverPosition(previous, fix(previous.timestamp + 1000), now, now + 180000), true);
  assert.equal(policy.shouldSendNearbyDriverPosition(previous, previous, now, now + 180000), false);
  assert.equal(policy.shouldSendNearbyDriverPosition(previous, fix(previous.timestamp - 1), now, now + 180000), false);
});

const OWNER_KEY = 'zwanga.nearbyDriverLocationConsent.v1';
const disabledKey = id => `zwanga.nearbyDriverLocationDisabled.v1:${id}`;
function fixture({ savedOwner = 'driver', platform = 'android', disk = new Map(), initialRunning = false, interval = 180000 } = {}) {
  if (savedOwner && !disk.has(OWNER_KEY)) disk.set(OWNER_KEY, savedOwner);
  let version = 0, trip = null, passenger = null, running = initialRunning, permission = true;
  let waitStart, waitPermission, waitRead, waitRemove, account = 'driver';
  let foregroundService = { killServiceOnDestroy: true };
  let distanceInterval = 0;
  const starts = [], stops = [], sends = [], definitions = [], permissionReads = [], publications = [];
  const appState = { currentState: 'active' };
  const load = loader({
    '@react-native-async-storage/async-storage': {
      getItem: async key => { const value = disk.get(key) ?? null; if (waitRead) await waitRead; return value; },
      setItem: async (key, value) => { disk.set(key, value); },
      removeItem: async key => { if (waitRemove) await waitRemove; disk.delete(key); },
    },
    'react-native': { Platform: { OS: platform }, AppState: appState },
    'expo-location': {
      Accuracy: { Balanced: 3 }, ActivityType: { Other: 1 },
      getBackgroundPermissionsAsync: async () => { permissionReads.push(1); if (waitPermission) await waitPermission; return { granted: permission }; },
      hasServicesEnabledAsync: async () => true,
      hasStartedLocationUpdatesAsync: async () => running,
      startLocationUpdatesAsync: async (name, options) => {
        starts.push({ name, options }); if (waitStart) await waitStart;
        running = true; interval = options.timeInterval; foregroundService = options.foregroundService;
        distanceInterval = options.distanceInterval;
      },
      stopLocationUpdatesAsync: async () => { stops.push('stop'); running = false; },
    },
    'expo-task-manager': { isAvailableAsync: async () => true, isTaskDefined: () => false,
      getTaskOptionsAsync: async () => ({ timeInterval: interval, deferredUpdatesInterval: interval, foregroundService, distanceInterval }),
      defineTask: (name, handler) => definitions.push({ name, handler }) },
    './driverBackgroundLocationSession': { getActiveDriverBackgroundTripSession: async () => trip },
    './background/passengerTaskLifecycle': { getActiveTrackingSession: async () => passenger },
    './tokenStorage': { getTokens: async () => ({ accessToken: 'test' }) },
    './tokenSession': { getTokenSessionVersion: () => version },
    '@/utils/jwt': { decodeJWT: () => ({ sub: account }) },
    './nearbyDriverPositionDelivery': { sendNearbyDriverPosition: async (...args) => { sends.push(args); return 'sent'; } },
    './rideLocationStream': { publishNativeRideLocation: (...args) => publications.push(args), invalidateNativeRideLocation() {} },
  });
  return { api: load('services/nearbyDriverLocation.ts'), starts, stops, sends, definitions, appState, permissionReads, publications,
    disk, saved: () => disk.get(OWNER_KEY) ?? null, running: () => running, setTrip: value => { trip = value; },
    setPassenger: value => { passenger = value; }, setPermission: value => { permission = value; },
    setAccount: value => { account = value; version++; },
    waitStart: value => { waitStart = value; }, waitPermission: value => { waitPermission = value; },
    waitRead: value => { waitRead = value; },
    waitRemove: value => { waitRemove = value; },
  };
}

test('cancelled queued activation keeps opt-out, including a native storage write finishing late', async () => {
  for (const blocked of ['read', 'write']) {
    const f = fixture({ disk: new Map([[disabledKey('driver'), '1']]) }), pending = deferred();
    let allowed = true;
    if (blocked === 'read') f.waitRead(pending.promise); else f.waitRemove(pending.promise);
    const task = f.api.setNearbyDriverLocationEnabled('driver', true, 0, () => allowed);
    await tick(); allowed = false; pending.resolve(); await task;
    assert.equal(await f.api.isNearbyDriverLocationEnabled('driver'), false);
    assert.equal(f.disk.get(disabledKey('driver')), '1'); assert.equal(f.starts.length, 0);
  }
});

test('cancelling a queued GPS activation stops it before native start', async () => {
  const f = fixture(), pending = deferred(); let allowed = true; f.waitPermission(pending.promise);
  const task = f.api.ensureNearbyDriverLocation('driver', () => allowed);
  await tick(); allowed = false; pending.resolve(); assert.equal(await task, false);
  assert.equal(f.starts.length, 0);
});

test('stuck permission read expires, releases the nearby queue and does not run a late start', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture(), pending = deferred(); f.waitPermission(pending.promise);
  const start = assert.rejects(f.api.ensureNearbyDriverLocation('driver'), /LOCATION_NATIVE_TIMEOUT/);
  await tick(); const stopped = f.api.pauseNearbyDriverLocation();
  t.mock.timers.tick(8000); await start; await stopped;
  pending.resolve(); await tick(); assert.equal(f.starts.length, 0);
  f.waitPermission(null); assert.equal(await f.api.ensureNearbyDriverLocation('driver'), true);
});

test('timed-out nearby start is stopped when native completes before another profile can take over', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture(), pending = deferred(); f.waitStart(pending.promise);
  const start = assert.rejects(f.api.ensureNearbyDriverLocation('driver'), /LOCATION_NATIVE_TIMEOUT/);
  await tick(); t.mock.timers.tick(8000); await start;
  let stopped = false;
  const stop = f.api.pauseNearbyDriverLocation().then(() => { stopped = true; }); await tick();
  assert.equal(stopped, false); pending.resolve(); await stop;
  assert.equal(f.running(), false); assert.equal(f.starts.length, 1);
});

test('authorized drivers start by default without a profile opt-in, bound to the authenticated account', async () => {
  for (const savedOwner of [null, 'someone-else']) {
    const f = fixture({ savedOwner });
    assert.equal(await f.api.isNearbyDriverLocationEnabled('driver'), true);
    assert.equal(await f.api.ensureNearbyDriverLocation('driver'), true);
    assert.equal(f.starts.length, 1); assert.equal(f.saved(), 'driver');
  }
});

test('automatic start still requires system permission, foreground and the correct account', async () => {
  const f = fixture(); f.setPermission(false);
  assert.equal(await f.api.ensureNearbyDriverLocation('driver'), false);
  f.setPermission(true); f.appState.currentState = 'background';
  assert.equal(await f.api.ensureNearbyDriverLocation('driver'), false);
  assert.equal(f.starts.length, 0);
  f.appState.currentState = 'active'; f.setAccount('someone-else');
  assert.equal(await f.api.ensureNearbyDriverLocation('driver'), false);
  assert.equal(f.starts.length, 0);
});

test('balanced profile is started once, with visible indicator and Android foreground notification', async () => {
  const f = fixture();
  assert.equal(await f.api.ensureNearbyDriverLocation('driver'), true);
  assert.equal(await f.api.ensureNearbyDriverLocation('driver'), true);
  assert.equal(f.starts.length, 1);
  const options = f.starts[0].options;
  assert.equal(options.accuracy, 3); assert.equal(options.timeInterval, 180000);
  assert.equal(options.deferredUpdatesInterval, 180000); assert.equal(options.showsBackgroundLocationIndicator, true);
  assert.equal(options.foregroundService.killServiceOnDestroy, false);
  assert.equal(options.distanceInterval, 0); assert.equal(options.pausesUpdatesAutomatically, false);
  const ios = fixture({ platform: 'ios' }); await ios.api.ensureNearbyDriverLocation('driver');
  assert.equal(ios.starts[0].options.foregroundService, undefined);
});

test('an existing native registration adopts the 3-minute cadence once on foreground return', async () => {
  const f = fixture({ initialRunning: true, interval: 60000 });
  await f.api.ensureNearbyDriverLocation('driver');
  await f.api.ensureNearbyDriverLocation('driver');
  assert.equal(f.stops.length, 1); assert.equal(f.starts.length, 1);
  assert.equal(f.starts[0].options.timeInterval, 180000);
});

test('iOS migrates stationary discovery to a 50m filter once without pausing availability or altering Android', async () => {
  const f = fixture({ platform: 'ios', initialRunning: true });
  await f.api.ensureNearbyDriverLocation('driver');
  await f.api.ensureNearbyDriverLocation('driver');
  assert.equal(f.starts.length, 1); assert.equal(f.stops.length, 1);
  assert.equal(f.starts[0].options.distanceInterval, 50);
  assert.equal(f.starts[0].options.pausesUpdatesAutomatically, false);
  assert.equal(f.starts[0].options.accuracy, 3);
  assert.equal(f.starts[0].options.timeInterval, 180000);
});

test('iOS discovery batches foreground processing but preserves timestamps, opt-out and ride takeover', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 100000 });
  const f = fixture({ platform: 'ios' }); await f.api.ensureNearbyDriverLocation('driver');
  for (let i = 0; i < 100; i++) {
    t.mock.timers.tick(100);
    await f.api.handleNearbyDriverLocations([fix(Date.now())]);
  }
  assert.equal(f.publications.length, 1); assert.equal(f.sends.length, 1);
  t.mock.timers.tick(15000);
  const next = fix(Date.now()); await f.api.handleNearbyDriverLocations([next]);
  assert.equal(f.publications.length, 2);
  assert.equal(f.sends[1][1].timestamp, next.timestamp);
  await f.api.setNearbyDriverLocationEnabled('driver', false);
  await f.api.handleNearbyDriverLocations([fix(Date.now())]);
  assert.equal(f.publications.length, 2); assert.equal(f.running(), false);
  await f.api.setNearbyDriverLocationEnabled('driver', true);
  await f.api.ensureNearbyDriverLocation('driver');
  await f.api.handleNearbyDriverLocations([fix(Date.now())]);
  assert.equal(f.publications.length, 3, 'reactivation is not held by a previous throttle');
  f.setTrip({ tripId: 'active' });
  await f.api.pauseNearbyDriverLocation();
  await f.api.handleNearbyDriverLocations([fix(Date.now())]);
  assert.equal(f.publications.length, 3); assert.equal(f.running(), false);
});

test('a registered task delivers a fresh position while the app is backgrounded or locked', async () => {
  const f = fixture(); await f.api.ensureNearbyDriverLocation('driver');
  f.appState.currentState = 'background';
  await f.definitions[0].handler({ data: { locations: [fix(Date.now())] } });
  assert.equal(f.sends.length, 1); assert.equal(f.running(), true);
});

test('a delayed native batch sends only the newest position, even older than 30 seconds', async () => {
  const f = fixture(); await f.api.ensureNearbyDriverLocation('driver');
  f.appState.currentState = 'background';
  const newest = fix(Date.now() - 86400000, 1);
  await f.definitions[0].handler({ data: { locations: [
    fix(newest.timestamp - 180000), newest, fix(newest.timestamp - 60000),
  ] } });
  assert.equal(f.sends.length, 1);
  assert.equal(f.sends[0][1], newest, 'preserve the native timestamp, never pretend it is current');
});

test('starting a ride pauses discovery before precise GPS; no second reader or upload during rides', async () => {
  for (const passenger of [false, true]) {
    const f = fixture(); await f.api.ensureNearbyDriverLocation('driver');
    if (passenger) f.setPassenger({ bookingId: 'ride' }); else f.setTrip({ tripId: 'ride' });
    await f.api.pauseNearbyDriverLocation();
    assert.equal(f.running(), false);
    assert.equal(await f.api.ensureNearbyDriverLocation('driver'), false);
    await f.api.handleNearbyDriverLocations([fix(Date.now())]);
    await f.api.handleNearbyDriverLocations([fix(Date.now() - 86400000)]);
    assert.equal(f.starts.length, 1); assert.equal(f.sends.length, 0);
  }
});

test('a logout during a delayed native start stops it and clears its runtime owner', async () => {
  const f = fixture(), delay = deferred(); f.waitStart(delay.promise);
  const start = f.api.ensureNearbyDriverLocation('driver'); await tick();
  const stop = f.api.clearNearbyDriverLocation(); delay.resolve();
  assert.equal(await start, false); await stop;
  assert.equal(f.running(), false); assert.equal(f.saved(), null);
  await f.api.handleNearbyDriverLocations([fix(Date.now())]); assert.equal(f.sends.length, 0);
  assert.equal(await f.api.ensureNearbyDriverLocation('driver'), false, 'late foreground return during logout stays stopped');
  f.setAccount('driver');
  assert.equal(await f.api.ensureNearbyDriverLocation('driver'), true, 'a fresh authenticated session restores the default');
});

test('an account switch clears the former task without blocking the newly authenticated driver', async () => {
  const f = fixture(); await f.api.ensureNearbyDriverLocation('driver');
  f.setAccount('next-driver'); await f.api.clearNearbyDriverLocation({ endSession: false });
  assert.equal(f.running(), false); assert.equal(f.saved(), null);
  assert.equal(await f.api.ensureNearbyDriverLocation('next-driver'), true);
  assert.equal(f.saved(), 'next-driver');
});

test('logout while permission/read awaits cannot resurrect native tracking', async () => {
  for (const kind of ['waitPermission', 'waitRead']) {
    const f = fixture(), delay = deferred(); f[kind](delay.promise);
    const start = f.api.ensureNearbyDriverLocation('driver'); await tick();
    const stop = f.api.clearNearbyDriverLocation(); delay.resolve(); await start; await stop;
    assert.equal(f.starts.length, 0); assert.equal(f.saved(), null);
    assert.equal(await f.api.isNearbyDriverLocationEnabled('driver'), true);
  }
});

test('a delayed permission acceptance cannot enable GPS for a switched account', async () => {
  const f = fixture({ savedOwner: null }); f.setAccount('new-driver');
  await f.api.setNearbyDriverLocationEnabled('driver', true, 0);
  assert.equal(f.saved(), null);
  await f.api.setNearbyDriverLocationEnabled('driver', true, 1);
  assert.equal(f.saved(), null);
});

test('explicit opt-out stops tracking and survives foreground reconciliation, logout and cold restart', async () => {
  const f = fixture(); await f.api.ensureNearbyDriverLocation('driver');
  await f.api.setNearbyDriverLocationEnabled('driver', false);
  assert.equal(f.running(), false); assert.equal(f.saved(), null);
  assert.equal(await f.api.isNearbyDriverLocationEnabled('driver'), false);
  assert.equal(await f.api.ensureNearbyDriverLocation('driver'), false);
  await f.api.clearNearbyDriverLocation();
  const restored = fixture({ savedOwner: null, disk: f.disk });
  assert.equal(await restored.api.isNearbyDriverLocationEnabled('driver'), false);
  assert.equal(await restored.api.ensureNearbyDriverLocation('driver'), false);
  restored.setAccount('another-driver');
  assert.equal(await restored.api.ensureNearbyDriverLocation('another-driver'), true);
  assert.equal(await restored.api.isNearbyDriverLocationEnabled('driver'), false);
});

test('re-enabling only removes the opt-out; system permission is still necessary', async () => {
  const f = fixture(); await f.api.setNearbyDriverLocationEnabled('driver', false);
  await f.api.setNearbyDriverLocationEnabled('driver', true);
  f.setPermission(false);
  assert.equal(await f.api.isNearbyDriverLocationEnabled('driver'), true);
  assert.equal(await f.api.ensureNearbyDriverLocation('driver'), false);
  f.setPermission(true); assert.equal(await f.api.ensureNearbyDriverLocation('driver'), true);
});

test('a stale disk read cannot undo an opt-out completed in the same revision', async () => {
  const f = fixture(), pending = deferred(); f.waitRead(pending.promise);
  const disable = f.api.setNearbyDriverLocationEnabled('driver', false);
  const read = f.api.isNearbyDriverLocationEnabled('driver');
  await disable; pending.resolve();
  assert.equal(await read, false);
  assert.equal(await f.api.isNearbyDriverLocationEnabled('driver'), false);
  assert.equal(f.disk.get(disabledKey('driver')), '1');
});

test('opt-out racing a delayed native start cannot be undone by automatic reconciliation', async () => {
  const f = fixture(), delay = deferred(); f.waitStart(delay.promise);
  const start = f.api.ensureNearbyDriverLocation('driver'); await tick();
  const disable = f.api.setNearbyDriverLocationEnabled('driver', false); delay.resolve();
  assert.equal(await start, false); await disable;
  assert.equal(f.running(), false); assert.equal(await f.api.ensureNearbyDriverLocation('driver'), false);
});

test('a cold native callback stops a leftover registration for an opted-out account', async () => {
  const disk = new Map([[disabledKey('driver'), '1']]);
  const f = fixture({ disk, initialRunning: true });
  await f.api.handleNearbyDriverLocations([fix(Date.now())]);
  assert.equal(f.sends.length, 0);
  assert.equal(f.running(), false); assert.equal(f.stops.length, 1);
});

test('native callback selects only the latest fix and rechecks revoked permission within 30 seconds', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 100000 });
  const f = fixture(), now = Date.now();
  assert.equal(f.definitions.length, 1);
  await f.api.ensureNearbyDriverLocation('driver');
  await f.definitions[0].handler({ data: { locations: [fix(now - 60000), fix(now), fix(now - 100)] } });
  assert.equal(f.sends.length, 1); assert.equal(f.sends[0][1].timestamp, now);
  f.setPermission(false); t.mock.timers.tick(30000);
  await f.api.handleNearbyDriverLocations([fix(Date.now())]);
  assert.equal(f.running(), false); assert.equal(f.sends.length, 1);
});

test('100 foreground callbacks share one permission lookup and publish usable map fixes before network delivery', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 100000 });
  const f = fixture(); await f.api.ensureNearbyDriverLocation('driver');
  const initialReads = f.permissionReads.length;
  for (let i = 0; i < 100; i++) {
    t.mock.timers.tick(100);
    await f.api.handleNearbyDriverLocations([fix(Date.now())]);
  }
  assert.equal(f.permissionReads.length - initialReads, 1);
  assert.equal(f.publications.length, 100); assert.equal(f.publications[0][0], 'nearby:driver');
  t.mock.timers.tick(30000); await f.api.handleNearbyDriverLocations([fix(Date.now())]);
  assert.equal(f.permissionReads.length - initialReads, 2);
  await f.api.setNearbyDriverLocationEnabled('driver', false);
  await f.api.handleNearbyDriverLocations([fix(Date.now())]);
  assert.equal(f.publications.length, 101, 'opt-out is immediate, never delayed by the permission cache');
});

test('Android migrates the former stop-on-removal profile once, even at the same cadence', async () => {
  const f = fixture({ initialRunning: true });
  await f.api.ensureNearbyDriverLocation('driver');
  await f.api.ensureNearbyDriverLocation('driver');
  assert.equal(f.starts.length, 1); assert.equal(f.stops.length, 1);
  assert.equal(f.starts[0].options.foregroundService.killServiceOnDestroy, false);
});

test('a silent registration is recovered on foreground after two missed intervals, not on every check', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const f = fixture();
  await f.api.ensureNearbyDriverLocation('driver');
  t.mock.timers.tick(180000); await f.api.ensureNearbyDriverLocation('driver');
  assert.equal(f.starts.length, 1);
  t.mock.timers.tick(180000); await f.api.ensureNearbyDriverLocation('driver');
  assert.equal(f.starts.length, 2);
  await f.api.ensureNearbyDriverLocation('driver'); assert.equal(f.starts.length, 2);
  t.mock.timers.tick(180000); await f.api.handleNearbyDriverLocations([fix(Date.now())]);
  t.mock.timers.tick(180000); await f.api.ensureNearbyDriverLocation('driver');
  assert.equal(f.starts.length, 2, 'healthy native observations do not restart GPS');
  f.appState.currentState = 'background';
  t.mock.timers.tick(360000); await f.api.ensureNearbyDriverLocation('driver');
  assert.equal(f.starts.length, 2, 'never attempt a foreground-service restart from background');
});

test('a newer unusable fix does not hide a valid fix in the native batch', async () => {
  const f = fixture(); await f.api.ensureNearbyDriverLocation('driver');
  const valid = fix(Date.now() - 1000);
  await f.api.handleNearbyDriverLocations([valid, { ...fix(Date.now()), mocked: true }, null]);
  assert.equal(f.sends.length, 1); assert.equal(f.sends[0][1], valid);
});

test('re-enabling after a long pause starts a new recovery grace period', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const f = fixture(); await f.api.ensureNearbyDriverLocation('driver');
  await f.api.setNearbyDriverLocationEnabled('driver', false);
  t.mock.timers.tick(3_600_000);
  await f.api.setNearbyDriverLocationEnabled('driver', true);
  await f.api.ensureNearbyDriverLocation('driver');
  await f.api.ensureNearbyDriverLocation('driver');
  assert.equal(f.starts.length, 2);
});
