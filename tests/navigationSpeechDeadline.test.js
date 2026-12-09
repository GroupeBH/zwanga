const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

test('a stalled speech-status bridge is bounded and shared, then recovers when native resolves', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let nativeCalls = 0, resolveNative;
  const native = new Promise(resolve => { resolveNative = resolve; });
  const { NavigationSpeech } = loader({ 'expo-device': { isDevice: true },
    'expo-speech': { isSpeakingAsync: () => { nativeCalls++; return native; } },
    'react-native': { AppState: { currentState: 'active' } },
    '@/services/rideAudioFocus': {},
  })('utils/navigationSpeech.ts');
  const first = NavigationSpeech.isSpeakingAsync(), duplicate = NavigationSpeech.isSpeakingAsync();
  await flush(); assert.equal(nativeCalls, 1);
  t.mock.timers.tick(1500);
  assert.deepEqual(await Promise.all([first, duplicate]), [false, false]);
  const next = NavigationSpeech.isSpeakingAsync(); await flush();
  assert.equal(nativeCalls, 1, 'no repeated native calls while original remains pending');
  assert.equal(await next, false, 'reuse bounded fallback without another timer or stalled subscription');
  resolveNative(true);
  await flush(); assert.equal(await NavigationSpeech.isSpeakingAsync(), true); assert.equal(nativeCalls, 2);
});
