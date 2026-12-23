const { existsSync } = require('node:fs');
const { join } = require('node:path');
const { AndroidConfig, withDangerousMod } = require('@expo/config-plugins');

// A density change can otherwise recreate MainActivity while Expo Dev Launcher
// is still creating its first React context. Keep release lifecycle unchanged.
async function updateDebugManifests(androidRoot) {
  const { readAndroidManifestAsync, writeAndroidManifestAsync, getMainActivityOrThrow } = AndroidConfig.Manifest;
  const src = join(androidRoot, 'app', 'src');
  const main = getMainActivityOrThrow(await readAndroidManifestAsync(join(src, 'main', 'AndroidManifest.xml'))).$;
  for (const variant of ['debug', 'debugOptimized']) {
    const file = join(src, variant, 'AndroidManifest.xml');
    if (!existsSync(file)) continue;
    const doc = await readAndroidManifestAsync(file);
    const app = doc.manifest.application[0];
    const activities = app.activity ??= [];
    let activity = activities.find(item => item.$['android:name'] === main['android:name']);
    if (!activity) {
      activity = { $: { 'android:name': main['android:name'] } };
      activities.push(activity);
    }
    const attrs = activity.$;
    const changes = [main['android:configChanges'], attrs['android:configChanges'], 'density', 'smallestScreenSize'];
    attrs['android:configChanges'] = [...new Set(changes.filter(Boolean).flatMap(value => value.split('|')))].join('|');
    const replace = (attrs['tools:replace'] || '').split(',').map(key => key.trim()).filter(Boolean);
    attrs['tools:replace'] = [...new Set([...replace, 'android:configChanges'])].join(',');
    await writeAndroidManifestAsync(file, doc);
  }
}

module.exports = config => withDangerousMod(config, ['android', async mod => {
  await updateDebugManifests(mod.modRequest.platformProjectRoot);
  return mod;
}]);
module.exports.updateDebugManifests = updateDebugManifests;
