const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { apply, patchMapInsertion, patchGoogleInsertion } = require('../scripts/patch-ios-map-insertion.cjs');
const { runGate } = require('../scripts/check-release.cjs');

const root = path.resolve(__dirname, '..');
const maps = 'node_modules/react-native-maps';
const file = 'ios/AirMaps/AIRMap.m';
const googleFile = 'ios/AirGoogleMaps/AIRGoogleMap.m';
const google = fs.readFileSync(path.join(root, maps, googleFile), 'utf8');
const googleOriginal = google.replace(/  if \(subview == nil\) return;\r?\n/g, '')
  .replace(/NSUInteger index = atIndex < 0 [^\n]*\n  \[_reactSubviews insertObject:\(UIView \*\)subview atIndex:index\];/,
    '[_reactSubviews insertObject:(UIView *)subview atIndex:(NSUInteger) atIndex];');

test('Google Maps validates before changing collections, bounds the final index and preserves removals', () => {
  assert.match(google, /insertReactSubview:[^\n]*\n  if \(subview == nil\) return;/);
  assert.match(google, /removeReactSubview:[^\n]*\n  if \(subview == nil\) return;/);
  assert.match(google, /MIN\(\(NSUInteger\)atIndex, _reactSubviews.count\);\s+\[_reactSubviews insertObject:\(UIView \*\)subview atIndex:index\]/);
  for (const ending of ['\n', '\r\n']) {
    const output = patchGoogleInsertion(googleOriginal.replace(/\r?\n/g, ending));
    assert.equal(output, google.replace(/\r?\n/g, ending));
    assert.equal(patchGoogleInsertion(output), output);
  }
  assert.throws(() => patchGoogleInsertion(google.replace('atIndex:index];', 'atIndex:atIndex];')), /Unexpected AIRGoogleMap/);
});
const original = '    [_reactSubviews insertObject:(UIView *)subview atIndex:(NSUInteger) atIndex];';
const installed = fs.readFileSync(path.join(root, maps, file), 'utf8');
const unpatched = installed.replace(/    \/\/ Zwanga: a deferred Fabric mount[^]*?\n    }/, original);

test('the installed Apple Maps source guards nil and limits insertion to the current child count', () => {
  apply(root, true);
  assert.match(installed, /if \(subview != nil\) \{\s+NSUInteger index = atIndex < 0 \? 0 : MIN\(\(NSUInteger\)atIndex, _reactSubviews.count\);\s+\[_reactSubviews insertObject:\(UIView \*\)subview atIndex:index\];\s+}/);
  assert.ok(!installed.includes(original));
  assert.ok(unpatched.includes(original));
  assert.equal(patchMapInsertion(unpatched), installed);
});

test('postinstall is idempotent on macOS and Windows and refuses ambiguous or damaged sources', () => {
  for (const ending of ['\n', '\r\n']) {
    const input = unpatched.replace(/\r?\n/g, ending);
    const output = patchMapInsertion(input);
    assert.equal(output, installed.replace(/\r?\n/g, ending));
    assert.equal(patchMapInsertion(output), output);
  }
  for (const input of ['', unpatched + unpatched, unpatched.replace(original, original + original),
    installed.replace('atIndex:index];', 'atIndex:atIndex];')]) {
    assert.throws(() => patchMapInsertion(input), /Unexpected AIRMap/);
  }
});

test('the release check never repairs missing protection or patches another maps version', t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zwanga-map-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const target = path.join(tmp, maps, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const manifest = path.join(tmp, maps, 'package.json');
  fs.writeFileSync(manifest, JSON.stringify({ version: '1.20.1' }));
  fs.writeFileSync(target, unpatched);
  const googleTarget = path.join(tmp, maps, googleFile);
  fs.mkdirSync(path.dirname(googleTarget), { recursive: true });
  fs.writeFileSync(googleTarget, googleOriginal);
  assert.throws(() => apply(tmp, true), /Missing AIRMap/);
  assert.equal(fs.readFileSync(target, 'utf8'), unpatched);
  apply(tmp);
  apply(tmp, true);
  assert.equal(fs.readFileSync(target, 'utf8'), installed);
  assert.equal(fs.readFileSync(googleTarget, 'utf8'), google);
  fs.writeFileSync(googleTarget, googleOriginal);
  assert.throws(() => apply(tmp, true), /Missing AIRGoogleMap/);
  assert.equal(fs.readFileSync(googleTarget, 'utf8'), googleOriginal);
  fs.writeFileSync(manifest, JSON.stringify({ version: '2.0.0' }));
  assert.throws(() => apply(tmp), /version changed/);
  assert.match(require('../package.json').scripts.postinstall, /patch-ios-map-insertion\.cjs/);
  const commands = [];
  runGate((_bin, args) => { commands.push(args); return { status: 0 }; });
  assert.ok(commands.some(args => args[0] === 'scripts/patch-ios-map-insertion.cjs' && args[1] === '--check'));
});
