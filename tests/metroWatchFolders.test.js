const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const root = path.resolve(__dirname, '..');
const config = require('../metro.config');
const defaults = getDefaultConfig(root);
const isBlocked = (file) => config.resolver.blockList.some((pattern) => pattern.test(file));
const inProject = (relative, separator) => `${root.replace(/[\\/]/g, separator)}${separator}${relative.replace(/\//g, separator)}`;

test('Expo and React Native resolve the same runtime as the app, including from their own sources', () => {
  const { packages } = require('../package-lock.json');
  const runtimes = ['expo', 'react-native', 'react'];
  const origins = runtimes.map(name => path.dirname(require.resolve(`${name}/package.json`)));
  for (const name of runtimes) {
    const entry = `node_modules/${name}`;
    const copies = Object.keys(packages).filter(key => key === entry || key.endsWith('/' + entry));
    assert.deepEqual(copies, [entry], `Duplicate ${name} runtime in package-lock.json: ${copies.join(', ')}`);
    const manifest = require.resolve(`${name}/package.json`);
    assert.equal(require(manifest).version, packages[entry].version);
    for (const origin of origins) {
      assert.equal(require.resolve(`${name}/package.json`, { paths: [origin] }), manifest);
    }
  }
});

test('Metro keeps Expo resolution, transforms, assets and watch configuration', () => {
  assert.deepEqual(config.resolver.sourceExts, defaults.resolver.sourceExts);
  assert.deepEqual(config.resolver.assetExts, defaults.resolver.assetExts);
  assert.equal(config.transformer.babelTransformerPath, defaults.transformer.babelTransformerPath);
  assert.equal(config.transformer.assetRegistryPath, defaults.transformer.assetRegistryPath);
  // Expo creates a fresh serializer closure on each getDefaultConfig call.
  assert.equal(config.serializer.customSerializer.toString(), defaults.serializer.customSerializer.toString());
  assert.equal(config.serializer.customSerializer.__originalSerializer, defaults.serializer.customSerializer.__originalSerializer);
  assert.equal(config.maxWorkers, defaults.maxWorkers);
  assert.equal(config.resolver.useWatchman, defaults.resolver.useWatchman);
  assert.deepEqual(config.watcher, defaults.watcher);
  assert.deepEqual(config.watchFolders, defaults.watchFolders);
  const defaultRules = Array.isArray(defaults.resolver.blockList)
    ? defaults.resolver.blockList : [defaults.resolver.blockList].filter(Boolean);
  for (const rule of defaultRules) {
    assert.ok(config.resolver.blockList.some((pattern) => pattern.toString() === rule.toString()));
  }
});

for (const separator of ['/', '\\']) {
  test(`Metro excludes only generated trees with ${separator} paths`, () => {
    for (const relative of [
      'tmp/pdfs/deps', 'tmp/pdfs/deps/PIL/Image.py',
      '.expo/audit-backend-jest-cache/transform/entry.js',
      '.expo/jest-order-copy-cache', '.expo/payment-backend-audit-cache/index.js',
      '.expo/crash-preview/nested/package.json',
      'android/.gradle/8.14/checksums/checksums.lock',
      'android/.kotlin/sessions/entry', 'android/build/generated/source.js',
      'android/app/.cxx/cmake/source.js', 'android/app/build/generated/source.js',
      'node_modules/react-native-reanimated/android/.cxx/build.ninja',
      'node_modules/expo-modules-core/android/build/generated/source.js',
    ]) assert.ok(isBlocked(inProject(relative, separator)), relative);
  });

  test(`Metro still sees app sources, dependency JS and Expo virtual entries with ${separator} paths`, () => {
    for (const relative of [
      'index.ts', 'app/(tabs)/index.tsx', 'services/cache.ts',
      'assets/images/icon.png', 'modules/driver-navigation/index.ts',
      'node_modules/expo/build/Expo.js', 'node_modules/expo-router/build/index.js',
      'node_modules/react-native-reanimated/src/index.ts',
      'android/app/src/main/AndroidManifest.xml',
      '.expo/.virtual-metro-entry.js', '.expo/web/server/index.js',
      '.expo/static-tmp/_expo/static/js/index.js',
      '.expo/nested/cache/source.js',
      'tmp/pdfs/deps-other/source.js', 'app/.expo/audit-screen.tsx',
    ]) assert.equal(isBlocked(inProject(relative, separator)), false, relative);
    // The project's artifact rules must not hide sources from sibling packages.
    const sibling = path.resolve(root, '..', 'shared-mobile');
    assert.equal(isBlocked(`${sibling.replace(/[\\/]/g, separator)}${separator}.expo${separator}audit-source.js`), false);
  });
}
