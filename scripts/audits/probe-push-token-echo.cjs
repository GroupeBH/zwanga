/* Local audit only: actual service, mocked native/network I/O, bounded echoes. */
const assert = require('node:assert/strict');
const { loader } = require('../../tests/helpers/loadTypeScript.cjs');
const tick = () => new Promise(resolve => setImmediate(resolve));

async function probe(platform) {
  const cap = 12;
  let receive = null;
  let stored = null;
  let lookups = 0;
  let echoes = 0;
  let callbacks = 0;
  let conversions = 0;
  const nativeToken = { type: platform, data: 'synthetic-native-token' };
  const lookup = async () => {
    lookups++;
    // Both installed native token implementations emit the token on lookup.
    // Expo token conversion internally looks up the native token unless supplied.
    if (lookups < cap) setImmediate(() => {
      if (receive) { echoes++; receive(nativeToken); }
    });
    return nativeToken;
  };
  const service = loader({
    'expo-constants': { appOwnership: 'standalone', expoConfig: { extra: { eas: { projectId: 'audit' } } } },
    'react-native': { Platform: { OS: platform }, AppState: { currentState: 'active' } },
    './tokenStorage': { getStoredFcmToken: async () => stored, storeFcmToken: async value => { stored = value; } },
    './iosFirebaseMessaging': { obtainIosFirebaseToken: async () => undefined, subscribeIosFirebaseToken: () => () => {} },
    'expo-notifications': {
      AndroidImportance: { MAX: 5 },
      setNotificationChannelAsync: async () => {},
      getPermissionsAsync: async () => ({ status: 'granted' }),
      getDevicePushTokenAsync: lookup,
      getExpoPushTokenAsync: async options => {
        conversions++;
        if (!options?.devicePushToken) await lookup();
        return { data: 'synthetic-expo-token' };
      },
      addPushTokenListener: fn => { receive = fn; return { remove: () => { receive = null; } }; },
    },
  })('services/pushNotifications.ts');
  const stop = service.subscribeToFcmRefresh(() => { callbacks++; });
  try {
    await service.obtainFcmToken({ requestPermission: false });
    for (let i = 0; i < cap * 3; i++) await tick();
    return { platform, lookups, conversions, echoes, callbacks, stoppedAtArtificialCap: lookups === cap };
  } finally { stop(); }
}

(async () => {
  const android = await probe('android');
  const ios = await probe('ios');
  assert.equal(android.lookups, 1, 'Android must ignore its own token echo');
  assert.equal(ios.lookups, 1, 'iOS conversion must reuse the APNs event without another native lookup');
  console.log(JSON.stringify({ android, ios, nativeDeviceTest: false, networkCalls: 0 }, null, 2));
  // No device performance claim: native lookups and HTTP conversions are mocked.
})().catch(error => { console.error(error.message); process.exitCode = 1; });
