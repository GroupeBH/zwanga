const fs = require('node:fs');
const path = require('node:path');

// Release builds compile Hermes from source (see android/settings.gradle). GitHub now redirects
// facebook/hermes tarballs to meta/hermes, whose top-level folder is `meta-hermes-<sha>`.
// React Native 0.81 only flattens `facebook-hermes-`, leaving sdks/hermes without CMakeLists.txt.
const marker = 'ZWANGA_HERMES_TARBALL_PREFIX';
const before = '          if (this.path.startsWith("facebook-hermes-")) {';
const after = [
  `          // ${marker}: facebook/hermes tarballs now unpack as meta-hermes-<sha>.`,
  '          if (this.path.startsWith("facebook-hermes-") || this.path.startsWith("meta-hermes-")) {',
].join('\n');

// CMake interprets backslashes in values embedded in the generated Hermes
// import file. Use slash-separated paths for the host compiler AND Android.
const cmakePaths = [
  ['"-DJSI_DIR=" + jsiDir.absolutePath', '"-DJSI_DIR=" + jsiDir.absoluteFile.invariantSeparatorsPath'],
  ['"-DJSI_DIR=${jsiDir}"', '"-DJSI_DIR=${jsiDir.invariantSeparatorsPath}"'],
  ['"-DIMPORT_HERMESC=${File(hermesBuildDir, "ImportHermesc.cmake").toString()}"',
    '"-DIMPORT_HERMESC=${File(hermesBuildDir, "ImportHermesc.cmake").invariantSeparatorsPath}"'],
];

function patchHermesBuild(input, platform = process.platform) {
  let source = input;
  if (!source.includes(marker)) {
    source = source.replace(/\r\n/g, '\n');
    if (source.split(before).length !== 2) {
      throw new Error('[hermes-tarball-patch] React Native Hermes unzip code changed; review this patch.');
    }
    source = source.replace(before, after);
  }
  if (platform === 'win32') {
    for (const [original, fixed] of cmakePaths) {
      const matches = source.split(original).length + source.split(fixed).length - 2;
      if (matches !== 1) throw new Error('[hermes-tarball-patch] Unexpected CMake arguments in Hermes.');
      source = source.replace(original, fixed);
    }
  }
  return source;
}

function run(root = process.cwd()) {
  const target = path.join(root, 'node_modules', 'react-native', 'ReactAndroid', 'hermes-engine', 'build.gradle.kts');
  if (!fs.existsSync(target)) {
    throw new Error(`[hermes-tarball-patch] React Native source not found: ${target}`);
  }
  const source = fs.readFileSync(target, 'utf8');
  const patched = patchHermesBuild(source);
  if (source === patched) {
    console.log('[hermes-tarball-patch] Already applied.');
    return;
  }
  fs.writeFileSync(target, patched, 'utf8');
  console.log('[hermes-tarball-patch] Hermes source build prepared for', process.platform);
}

if (require.main === module) run();

module.exports = { marker, patchHermesBuild };
