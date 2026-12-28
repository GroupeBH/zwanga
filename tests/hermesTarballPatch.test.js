const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { marker, patchHermesBuild } = require('../scripts/patch-react-native-hermes-tarball.cjs');

const gradleSource = () => fs.readFileSync('node_modules/react-native/ReactAndroid/hermes-engine/build.gradle.kts', 'utf8');

test('Hermes source unzip flattens both facebook-hermes and meta-hermes tarball folders', () => {
  const source = gradleSource();
  assert(source.includes(marker));
  assert(source.includes('this.path.startsWith("facebook-hermes-") || this.path.startsWith("meta-hermes-")'));
  assert.equal(patchHermesBuild(source), source);
  assert.match(fs.readFileSync('package.json', 'utf8'), /patch-react-native-hermes-tarball\.cjs/);
});

test('Hermes tarball patch rejects an unknown upstream build script instead of silently skipping', () => {
  assert.throws(() => patchHermesBuild('unknown version'), /unzip code changed/);
});

test('Windows upgrades existing installs and normalizes both Hermes builds exactly once', () => {
  const source = [
    '// ' + marker,
    '"-DJSI_DIR=" + jsiDir.absolutePath,',
    '"-DIMPORT_HERMESC=${File(hermesBuildDir, "ImportHermesc.cmake").toString()}",',
    '"-DJSI_DIR=${jsiDir}",',
  ].join('\r\n');
  for (const platform of ['linux', 'darwin']) assert.equal(patchHermesBuild(source, platform), source);
  const fixed = patchHermesBuild(source, 'win32');
  assert.equal(fixed.match(/invariantSeparatorsPath/g).length, 3);
  assert.equal(patchHermesBuild(fixed, 'win32'), fixed);
  assert.throws(() => patchHermesBuild(source.replace('IMPORT_HERMESC', 'other'), 'win32'), /CMake/);
  assert.throws(() => patchHermesBuild(source + source, 'win32'), /CMake/);
});
