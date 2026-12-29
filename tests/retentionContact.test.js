const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

for (const enabled of [false, true]) {
  test('foreground retention contact has no polling and honors flag and account changes: ' + enabled, async () => {
    const hooks = hookHarness();
    const auth = { isAuthenticated: false, user: null };
    const config = { online: true };
    let active = true;
    const calls = [];
    const record = ({ signedIn }) => {
      calls.push(signedIn);
      return { unwrap: async () => ({ changed: true }), reset() {}, abort() {} };
    };
    const renderContact = loader({
      react: hooks.react,
      '@/store/hooks': { useAppSelector: select => select({ auth, zwangaApi: { config } }) },
      '@/hooks/useAppIsActive': { useAppIsActive: () => active },
      '@/features/app-updates/nativeVersion': { readInstalledApp: () => ({ version: '1.0', platform: 'ios', build: '7' }) },
      '@/store/api/retentionApi': { retentionEnabled: enabled, useRecordMobileContactMutation: () => [record] },
    })('hooks/useRetentionContact.ts').useRetentionContact;
    const render = async () => { hooks.render(renderContact); await new Promise(resolve => setImmediate(resolve)); };
    await render();
    active = false; await render();
    active = true; await render();
    assert.deepEqual(calls, enabled ? [false] : []);
    auth.user = { id: 'first' }; auth.isAuthenticated = true; await render();
    config.online = false; auth.user = { id: 'second' }; await render();
    assert.deepEqual(calls, enabled ? [false, true] : []);
    config.online = true; await render();
    auth.isAuthenticated = false; await render();
    assert.deepEqual(calls, enabled ? [false, true, true, false] : []);
    hooks.unmount();
  });
}
