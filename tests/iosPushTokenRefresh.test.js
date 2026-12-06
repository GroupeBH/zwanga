const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const tick = () => new Promise(resolve => setImmediate(resolve));
const event = data => ({ type: 'ios', data });
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

function fixture() {
  const io = { receive: null, nativeReads: 0, conversions: [], stored: [], delivered: [], permissions: 'granted',
    nativeToken: 'apns-1', wait: null, storageWait: null, fail: false, firebase: undefined, firebaseListener: null, firebaseStops: 0 };
  const service = loader({
    'expo-constants': { appOwnership: 'standalone', expoConfig: { extra: { eas: { projectId: 'test-project' } } } },
    'react-native': { Platform: { OS: 'ios' }, AppState: { currentState: 'active' } },
    './tokenStorage': { getStoredFcmToken: async () => {
      if (io.storageWait) await io.storageWait.promise;
      return io.stored.at(-1);
    }, storeFcmToken: async token => { io.stored.push(token); } },
    './iosFirebaseMessaging': {
      obtainIosFirebaseToken: async () => io.firebase,
      subscribeIosFirebaseToken: fn => { io.firebaseListener = fn; return () => { io.firebaseStops++; }; },
    },
    'expo-notifications': {
      getPermissionsAsync: async () => ({ status: io.permissions }),
      requestPermissionsAsync: async () => { throw Error('refresh must not prompt'); },
      getExpoPushTokenAsync: async options => {
        // Mirror the installed Expo SDK: a conversion WITHOUT the native token
        // requests it and emits another listener event. Bound faulty old code.
        if (!options?.devicePushToken) {
          io.nativeReads++;
          if (io.nativeReads < 12) setImmediate(() => io.receive?.(event(io.nativeToken)));
        }
        const native = options?.devicePushToken?.data ?? io.nativeToken;
        io.conversions.push(native);
        if (io.wait) await io.wait.promise;
        if (io.fail) throw Error('synthetic offline');
        return { data: `expo-${native}` };
      },
      addPushTokenListener: fn => { io.receive = fn; return { remove: () => { io.receive = null; } }; },
    },
  })('services/pushNotifications.ts');
  const stop = service.subscribeToFcmRefresh(token => { io.delivered.push(token); });
  return { io, service, stop };
}

test('iOS initial lookup cannot feed a native token loop; repeated APNs events are deduplicated', async t => {
  const f = fixture(); t.after(f.stop);
  assert.equal(await f.service.obtainFcmToken({ requestPermission: false }), 'expo-apns-1');
  for (let i = 0; i < 30; i++) await tick();
  assert.equal(f.io.nativeReads, 1);
  assert.deepEqual(f.io.conversions, ['apns-1', 'apns-1'], 'one initial conversion plus one event conversion, never a native reread');
  assert.deepEqual(f.io.delivered, ['expo-apns-1']);
  for (let i = 0; i < 10; i++) f.io.receive(event('apns-1'));
  await tick(); assert.equal(f.io.conversions.length, 2);
  f.io.receive(event('apns-2')); await tick();
  assert.equal(f.io.nativeReads, 1);
  assert.deepEqual(f.io.delivered, ['expo-apns-1', 'expo-apns-2']);
});

test('a burst of iOS rotations serializes conversions and retains only the newest pending token', async t => {
  const f = fixture(); t.after(f.stop);
  const wait = deferred(); f.io.wait = wait;
  f.io.receive(event('a')); await tick();
  f.io.receive(event('b')); f.io.receive(event('c')); f.io.receive(event('c'));
  await tick(); assert.deepEqual(f.io.conversions, ['a']);
  f.io.wait = null; wait.resolve(); await tick();
  assert.deepEqual(f.io.conversions, ['a', 'c']);
  assert.deepEqual(f.io.stored, ['expo-c'], 'superseded results must not overwrite token storage');
  assert.deepEqual(f.io.delivered, ['expo-c']);
  assert.equal(f.io.nativeReads, 0);
});

test('unsubscribe prevents late iOS token storage and callbacks, including a late Firebase event', async () => {
  const f = fixture(); const wait = deferred(); f.io.wait = wait;
  f.io.receive(event('a')); await tick(); const staleListener = f.io.receive;
  f.stop(); wait.resolve(); await tick();
  staleListener(event('b')); await f.io.firebaseListener('late-firebase'); await tick();
  assert.deepEqual(f.io.stored, []); assert.deepEqual(f.io.delivered, []);
  assert.deepEqual(f.io.conversions, ['a']); assert.equal(f.io.firebaseStops, 1);
  assert.equal(f.io.receive, null);
});

test('denied permission or network failure can retry on a subsequent APNs event without spinning', async t => {
  const f = fixture(); t.after(f.stop);
  f.io.permissions = 'denied'; f.io.receive(event('a')); await tick();
  assert.deepEqual(f.io.conversions, []);
  f.io.permissions = 'granted'; f.io.fail = true; f.io.receive(event('a')); await tick();
  assert.deepEqual(f.io.conversions, ['a']); assert.deepEqual(f.io.delivered, []);
  for (let i = 0; i < 10; i++) await tick();
  assert.equal(f.io.conversions.length, 1);
  f.io.fail = false; f.io.receive(event('a')); await tick();
  assert.deepEqual(f.io.delivered, ['expo-a']);
});

test('unsubscribe while token storage is being read prevents a later write', async () => {
  const f = fixture(); const wait = deferred(); f.io.storageWait = wait;
  f.io.receive(event('a')); await tick();
  assert.deepEqual(f.io.conversions, ['a']);
  f.stop(); wait.resolve(); await tick();
  assert.deepEqual(f.io.stored, []); assert.deepEqual(f.io.delivered, []);
});

test('a stalled iOS refresh expires, preserves the latest rotation, and ignores the old result', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture(); t.after(f.stop);
  const wait = deferred(); f.io.wait = wait;
  f.io.receive(event('a')); await tick();
  f.io.receive(event('b')); f.io.wait = null;
  t.mock.timers.tick(30_000); await tick();
  assert.deepEqual(f.io.delivered, ['expo-b']);
  wait.resolve(); await tick();
  assert.deepEqual(f.io.stored, ['expo-b']);
});

test('Firebase iOS transport is retained and malformed APNs events do not trigger conversion', async t => {
  const f = fixture(); t.after(f.stop); f.io.firebase = 'firebase-1';
  for (const invalid of [undefined, {}, event(''), event(42), { type: 'android', data: 'other' }]) f.io.receive(invalid);
  await tick(); assert.deepEqual(f.io.stored, []);
  f.io.receive(event('a')); await tick();
  assert.deepEqual(f.io.delivered, ['firebase-1']); assert.deepEqual(f.io.conversions, []);
  await f.io.firebaseListener('firebase-2'); assert.deepEqual(f.io.delivered, ['firebase-1', 'firebase-2']);
});

test('a rejected refresh callback is caught and can retry the same native event', async () => {
  const { createIosPushTokenRefresh } = loader()('services/iosPushTokenRefresh.ts');
  let calls = 0;
  const queue = createIosPushTokenRefresh(async () => 'expo', async () => { if (++calls === 1) throw Error('offline'); });
  try {
    queue.receive(event('a')); await tick();
    queue.receive(event('a')); await tick();
    assert.equal(calls, 2);
    queue.receive(event('a')); await tick(); assert.equal(calls, 2);
  } finally { queue.dispose(); }
});
