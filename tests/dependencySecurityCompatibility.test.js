/* global __dirname */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');

test('modern glob dependencies are patched without replacing legacy callback APIs', async () => {
  const { createRequire } = require('node:module');
  const semver = require('semver');
  const lock = require('../package-lock.json');
  for (const [name, pkg] of Object.entries(lock.packages)) {
    if (name.endsWith('/minimatch') && semver.gte(pkg.version, '7.0.0'))
      assert.ok(semver.gte(pkg.version, '11.0.8'), `${name}: ${pkg.version}`);
    if (name.endsWith('/glob') && semver.gte(pkg.version, '9.0.0'))
      assert.ok(semver.gte(pkg.version, '14.0.6'), `${name}: ${pkg.version}`);
  }
  const fromExpo = createRequire(require.resolve('@expo/config-plugins/package.json'));
  const glob = fromExpo('glob');
  const options = { cwd: path.join(root, 'tests') };
  assert.ok(glob.globSync('dependency*.test.js', options).includes('dependencySecurityCompatibility.test.js'));
  assert.deepEqual(await glob.glob('dependency*.test.js', options), glob.globSync('dependency*.test.js', options));
  const controller = new AbortController(); controller.abort(new Error('test cancellation'));
  await assert.rejects(glob.glob('**/*', { ...options, signal: controller.signal }), /test cancellation/);
});

test('Semver 7 is patched even in the private copies used by Router and Worklets', () => {
  const { createRequire } = require('node:module');
  const semver = require('semver');
  const { packages } = require('../package-lock.json');
  for (const [name, pkg] of Object.entries(packages)) {
    if (name.endsWith('/semver') && semver.major(pkg.version) === 7)
      assert.ok(semver.gte(pkg.version, '7.8.6'), `${name}: ${pkg.version}`);
  }
  for (const name of ['expo-router', 'react-native-worklets']) {
    const fromConsumer = createRequire(require.resolve(`${name}/package.json`));
    const local = fromConsumer('semver');
    assert.ok(local.satisfies('0.81.5', '^0.81.0'));
    assert.equal(local.satisfies('0.82.0', '^0.81.0'), false);
  }
});

test('patched URI decoder preserves route parameters and handles malformed input without hanging', () => {
  const result = spawnSync(process.execPath, ['-e', `
    const assert = require('node:assert/strict');
    const query = require('query-string');
    const input = { destination: 'Gare Centrale · Gombe', requestId: 'request-test', literal: 'a+b & c' };
    assert.deepEqual({ ...query.parse(query.stringify(input)) }, input);
    assert.deepEqual(query.parse('seat=1&seat=2').seat, ['1', '2']);
    const value = '%C1'.repeat(50000);
    assert.equal(typeof query.parse('destination=' + value).destination, 'string');
    console.log('route decoding passed');
  `], { cwd: root, encoding: 'utf8', timeout: 10_000 });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /route decoding passed/);
});

test('Metro reads real image assets with the patched image-size dependency', () => {
  const metroRoot = path.dirname(require.resolve('metro/package.json'));
  const { getAssetSize } = require(path.join(metroRoot, 'src/Assets.js'));
  const file = path.join(root, 'assets/images/zwanga.png');
  const size = getAssetSize('png', fs.readFileSync(file), file);
  assert.ok(size.width > 0 && size.height > 0);
  assert.throws(() => getAssetSize('png', Buffer.alloc(0), 'empty.png'), /empty/);
});

test('Metro exports file-based assets with the patched image-size file API', async () => {
  const metroRoot = path.dirname(require.resolve('metro/package.json'));
  const { getAssetData, getAssetSize } = require(path.join(metroRoot, 'src/Assets.js'));
  for (const relative of ['assets/images/zwanga.png', 'node_modules/expo-router/assets/file.png']) {
    const file = path.join(root, relative);
    const expected = getAssetSize('png', fs.readFileSync(file), file);
    const data = await getAssetData(file, relative, [], 'ios', '/assets');
    assert.equal(data.width, expected.width);
    assert.equal(data.height, expected.height);
    assert.ok(data.hash && data.files.includes(file));
  }
});

test('updated Xcode parser can round-trip the existing project in memory', () => {
  const xcode = require('xcode');
  const project = xcode.project(path.join(root, 'ios/zwanga.xcodeproj/project.pbxproj'));
  project.parseSync();
  const output = project.writeSync();
  assert.ok(output.includes(`MARKETING_VERSION = ${require('../package.json').version}`));
  assert.match(output, /RNFBCrashlytics|Crashlytics/);
  assert.match(output, /driver_ring.wav/);
});

test('patched PostCSS still transforms styles and generates source maps', async () => {
  const postcss = require('postcss');
  const result = await postcss([{
    postcssPlugin: 'zwanga-security-compatibility-test',
    Declaration(declaration) { if (declaration.prop === 'color') declaration.value = 'green'; },
  }]).process('.notice { color: red; }', {
    from: 'notice.css', to: 'output.css', map: { inline: false },
  });
  assert.match(result.css, /color: green/);
  assert.ok(result.map.toJSON().sources.includes('notice.css'));
});

test('Expo, Codegen and Metro each resolve the Hermes parser their package declares', () => {
  const { createRequire } = require('node:module');
  const semver = require('semver');
  for (const name of ['@expo/metro-config', '@react-native/codegen', 'metro', 'metro-babel-transformer']) {
    const manifest = require.resolve(`${name}/package.json`);
    const fromConsumer = createRequire(manifest);
    const range = require(manifest).dependencies['hermes-parser'];
    const parser = fromConsumer.resolve('hermes-parser/package.json');
    const version = require(parser).version;
    assert.ok(semver.satisfies(version, range), `${name} requires ${range}, got ${version}`);
    assert.equal(createRequire(parser)('hermes-estree/package.json').version, version);
  }
});

test('React Native SVG still applies selectors through its own XML adapter', () => {
  const { loader } = require('./helpers/loadTypeScript.cjs');
  const { inlineStyles } = loader({ 'react-native-svg': { camelCase: name => name } })(
    'node_modules/react-native-svg/src/css/css.tsx',
  );
  const svg = { tag: 'svg', props: {}, parent: null, children: [] };
  const marker = { tag: 'path', props: { id: 'pin' }, children: [], parent: svg };
  const other = { tag: 'path', props: {}, children: [], parent: svg };
  const style = { tag: 'style', props: {}, children: ['#pin { fill: #abcdef; }'], parent: svg };
  svg.children.push(style, marker, other);
  inlineStyles(svg);
  assert.equal(marker.props.style.fill, '#abcdef');
  assert.equal(other.props.style?.fill, undefined);
});

test('Expo CLI can still extract an archive through the installed tar API', async t => {
  const { createRequire } = require('node:module');
  const fromCli = createRequire(require.resolve('@expo/cli'));
  const tar = fromCli('tar');
  const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'zwanga-expo-tar-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const file = path.join(tmp, 'sample.tar');
  const cwd = path.join(tmp, 'unpacked');
  fs.mkdirSync(cwd);
  fs.writeFileSync(path.join(tmp, 'asset.txt'), 'local');
  await tar.create({ cwd: tmp, file }, ['asset.txt']);
  await tar.extract({ cwd, file });
  assert.equal(fs.readFileSync(path.join(cwd, 'asset.txt'), 'utf8'), 'local');
});

test('Node version is aligned across local configuration, engine constraints and EAS profiles', () => {
  const version = fs.readFileSync(path.join(root, '.nvmrc'), 'utf8').trim();
  const pkg = require('../package.json');
  const eas = require('../eas.json');
  const semver = require('semver');
  assert.ok(semver.satisfies(version, pkg.engines.node));
  assert.equal(eas.build.dev.node, version);
  assert.equal(eas.build.production.node, version);
  assert.equal(eas.build['dev-device'].extends, 'dev');
  assert.equal(eas.build['ride-alerts-test'].extends, 'production');
});
