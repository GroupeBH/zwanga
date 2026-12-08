const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { patchLifecycle, relativeFile, marker, leave, apply } = require('../scripts/patch-expo-dev-launcher-lifecycle.cjs');

const root = path.resolve(__dirname, '..');
const source = () => fs.readFileSync(path.join(root, relativeFile), 'utf8');
const original = () => source().replace(new RegExp(`  // Zwanga: the dev launcher NOP delegate has no ReactDelegate to notify\\.\\r?\\n`), '')
  .replace(/  override fun onUserLeaveHint\(\) \{\}\r?\n/, '');

test('installed NOP delegate overrides the callback that crashes without a ReactDelegate', () => {
  // Regression for the actual TECNO stack: ReactActivityDelegate.onUserLeaveHint -> requireNonNull.
  assert(source().includes(leave), 'native dev-launcher leave guard must be installed');
  assert.doesNotThrow(() => apply(root, true));
  const base = fs.readFileSync(path.join(root, 'node_modules/react-native/ReactAndroid/src/main/java/com/facebook/react/ReactActivityDelegate.java'), 'utf8');
  assert.match(base, /void onUserLeaveHint\(\)\s*\{\s*Objects.requireNonNull\(mReactDelegate\).onUserLeaveHint\(\)/);
});

test('only the intentionally inert delegate changes; all other lifecycle methods are retained', () => {
  const before = original(), after = patchLifecycle(before);
  assert(!before.includes('onUserLeaveHint'));
  assert(after.includes(marker));
  assert.equal(after.replace(new RegExp(`  // Zwanga: the dev launcher NOP delegate has no ReactDelegate to notify\\.\\r?\\n`), '').replace(/  override fun onUserLeaveHint\(\) \{\}\r?\n/, ''), before);
  assert(!after.includes('catch ('), 'never swallow arbitrary lifecycle failures');
});

test('patch is idempotent and keeps Windows line endings', () => {
  for (const eol of ['\n', '\r\n']) {
    const before = original().replace(/\r?\n/g, eol), after = patchLifecycle(before);
    assert.equal(patchLifecycle(after), after);
    if (eol === '\r\n') assert(!after.replace(/\r\n/g, '').includes('\n'));
  }
});

test('an upstream no-op is retained but an unknown implementation fails closed', () => {
  assert.equal(patchLifecycle(source()), source());
  const upstream = original().replace('  override fun onPause() {}', '  override fun onPause() {}\n'+leave);
  assert.equal(patchLifecycle(upstream), upstream);
  assert.throws(() => patchLifecycle(upstream.replace(leave, '  override fun onUserLeaveHint() { super.onUserLeaveHint() }')), /callback changed/);
  assert.throws(() => patchLifecycle('unknown upstream'), /source changed/);
  assert.throws(() => patchLifecycle(original().replace('activity, null', 'activity, "main"')), /source changed/);
});

test('redirect delegate inherits the fix and normal Expo app lifecycle is not disabled', () => {
  const directory = path.dirname(path.join(root, relativeFile));
  const redirect = fs.readFileSync(path.join(directory, 'DevLauncherReactActivityRedirectDelegate.kt'), 'utf8');
  assert.match(redirect, /:\s*DevLauncherReactActivityNOPDelegate\(activity\)/);
  const wrapper = fs.readFileSync(path.join(root, 'node_modules/expo/android/src/main/java/expo/modules/ReactActivityDelegateWrapper.kt'), 'utf8');
  assert.match(wrapper, /override fun onUserLeaveHint\(\)[\s\S]*?delegate.onUserLeaveHint\(\)/);
});

test('postinstall and the release check enforce the native patch', () => {
  assert.match(require('../package.json').scripts.postinstall, /patch-expo-dev-launcher-lifecycle\.cjs/);
  assert.match(fs.readFileSync(path.join(root, 'scripts/check-release.cjs'), 'utf8'), /patch-expo-dev-launcher-lifecycle\.cjs', '--check'/);
});
