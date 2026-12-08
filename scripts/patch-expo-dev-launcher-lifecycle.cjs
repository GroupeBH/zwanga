/* global __dirname */
const fs = require('node:fs');
const path = require('node:path');

const relativeFile = 'node_modules/expo-dev-launcher/android/src/main/java/expo/modules/devlauncher/react/activitydelegates/DevLauncherReactActivityNOPDelegate.kt';
const marker = '// Zwanga: the dev launcher NOP delegate has no ReactDelegate to notify.';
const pause = '  override fun onPause() {}';
const leave = '  override fun onUserLeaveHint() {}';

function patchLifecycle(source) {
  if (!/open class DevLauncherReactActivityNOPDelegate\(activity: ReactActivity\)\s*:\s*ReactActivityDelegate\(activity, null\)/.test(source) ||
      source.split(pause).length !== 2 || !source.includes('override fun onCreate(savedInstanceState: Bundle?) {}')) {
    throw new Error('Expo dev launcher NOP source changed; review the lifecycle patch.');
  }
  if (source.includes('onUserLeaveHint')) {
    if (source.split('onUserLeaveHint').length === 2 && source.includes(leave)) return source;
    throw new Error('Expo dev launcher leave callback changed; review instead of overwriting.');
  }
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  return source.replace(pause, [pause, `  ${marker}`, leave].join(eol));
}

function apply(root = path.resolve(__dirname, '..'), check = false) {
  const file = path.join(root, relativeFile);
  const before = fs.readFileSync(file, 'utf8');
  const after = patchLifecycle(before);
  if (check && before !== after) throw new Error('Expo dev launcher lifecycle guard missing; run npm run postinstall and rebuild the dev APK.');
  if (!check && before !== after) fs.writeFileSync(file, after);
}

if (require.main === module) {
  apply(undefined, process.argv.includes('--check'));
  console.log('[dev-launcher-patch] NOP leave callback guarded; rebuild dev APKs to install the native change.');
}
module.exports = { apply, patchLifecycle, relativeFile, marker, leave };
