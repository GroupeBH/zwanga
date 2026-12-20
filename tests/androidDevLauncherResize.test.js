const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, mkdir, readFile, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { AndroidConfig } = require('@expo/config-plugins');
const { updateDebugManifests } = require('../plugins/withAndroidDevLauncherResize');

test('Expo debug resize overlay survives prebuild without changing the release manifest', async t => {
  const root = await mkdtemp(join(tmpdir(), 'zwanga-resize-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const manifests = ['main', 'debug', 'debugOptimized'];
  const file = variant => join(root, 'app', 'src', variant, 'AndroidManifest.xml');
  for (const variant of manifests) {
    await mkdir(join(root, 'app', 'src', variant), { recursive: true });
    const source = await readFile(join(__dirname, '..', 'android', 'app', 'src', variant, 'AndroidManifest.xml'), 'utf8');
    // Simulate a fresh Expo template with no MainActivity overlay for debug.
    await writeFile(file(variant), variant === 'debug' ? source.replace(/<activity [^>]+\/>/, '') : source);
  }
  const main = await readFile(file('main'), 'utf8');
  const read = AndroidConfig.Manifest.readAndroidManifestAsync;
  const activity = AndroidConfig.Manifest.getMainActivityOrThrow;
  const inherited = activity(await read(file('main'))).$['android:configChanges'].split('|');
  await updateDebugManifests(root);
  await updateDebugManifests(root);
  assert.equal(await readFile(file('main'), 'utf8'), main);
  for (const variant of manifests.slice(1)) {
    const doc = await read(file(variant));
    const entries = doc.manifest.application[0].activity.filter(item => item.$['android:name'] === '.MainActivity');
    assert.equal(entries.length, 1);
    assert.deepEqual(entries[0].$['android:configChanges'].split('|'),
      [...new Set([...inherited, 'density', 'smallestScreenSize'])]);
    assert.equal(entries[0].$['tools:replace'], 'android:configChanges');
    const checkedIn = await read(join(__dirname, '..', 'android', 'app', 'src', variant, 'AndroidManifest.xml'));
    assert.deepEqual(checkedIn.manifest.application[0].activity, doc.manifest.application[0].activity);
  }
});
