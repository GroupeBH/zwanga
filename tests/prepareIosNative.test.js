const test = require('node:test');
const assert = require('node:assert/strict');
const { prepareIosNative } = require('../scripts/prepare-ios-native.cjs');
test('unsupported hosts cannot synthesize a lock or run CocoaPods', () => {
  assert.equal(prepareIosNative(() => { throw Error('must not run'); }, 'win32'), 1);
});
test('macOS resolves pods, validates and checks a frozen reinstall without publishing', () => {
  const calls = [];
  assert.equal(prepareIosNative((command, args, options) => { calls.push({ command, args, options }); return { status: 0 }; }, 'darwin'), 0);
  assert.match(calls[0].args[0], /validate-ios-toolchain/);
  assert.match(calls[1].args[0], /check-native-sources/);
  assert.deepEqual(calls[2].args, ['scripts/patch-ios-map-insertion.cjs', '--check']);
  assert.deepEqual(calls[3].args, ['scripts/patch-expo-location-batches.cjs', '--check']);
  assert.equal(calls[4].command, 'pod'); assert.deepEqual(calls[4].args, ['install']);
  assert.match(calls[5].args[0], /validate-ios-crashlytics/);
  assert.equal(calls[6].command, 'pod');
  assert.deepEqual(calls[6].args, ['install', '--deployment']);
  assert.equal(calls[6].options.cwd, calls[4].options.cwd);
  assert.ok(calls.every(call => call.options.shell === false));
});
test('a validation error or changed lock blocks native preparation', () => {
  for (const failure of [6, 7]) {
    let calls = 0;
    assert.equal(prepareIosNative(() => ({ status: ++calls === failure ? 1 : 0 }), 'darwin'), 1);
    assert.equal(calls, failure);
  }
});
test('a failed install stops the sequence and cannot report readiness', () => {
  let calls = 0;
  assert.equal(prepareIosNative(() => ({ status: ++calls === 5 ? 1 : 0 }), 'darwin'), 1);
  assert.equal(calls, 5);
});

test('source drift stops before CocoaPods, so a mismatched native policy cannot be labelled ready', () => {
  for (const failure of [2, 3, 4]) {
    let calls = 0;
    assert.equal(prepareIosNative(() => ({ status: ++calls === failure ? 1 : 0 }), 'darwin'), 1);
    assert.equal(calls, failure);
  }
});
