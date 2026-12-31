const test = require('node:test');
const assert = require('node:assert/strict');
const { prepareIosNative } = require('../scripts/prepare-ios-native.cjs');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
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

function repairFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zwanga-pods-'));
  const ios = path.join(root, 'ios');
  const lock = path.join(ios, 'Podfile.lock');
  const backup = lock + '.zwanga-backup';
  fs.mkdirSync(ios);
  fs.writeFileSync(lock, 'old');
  t.after(() => {
    for (const file of [lock, backup]) fs.rmSync(file, { force: true });
    fs.rmdirSync(ios);
    fs.rmdirSync(root);
  });
  const run = fn => prepareIosNative(fn, 'darwin', { root, refreshLock: true });
  return { lock, backup, run };
}

test('manual iOS repair keeps only a verified lock after both CocoaPods installs', t => {
  const { lock, backup, run } = repairFixture(t);
  const commands = [];
  assert.equal(run((command, args) => {
    commands.push(args);
    if (command === 'pod' && args.length === 1) {
      assert.equal(fs.existsSync(lock), false);
      assert.equal(fs.readFileSync(backup, 'utf8'), 'old');
      fs.writeFileSync(lock, 'resolved');
    }
    return { status: 0 };
  }), 0);
  assert.deepEqual(commands.slice(4), [
    ['install'], ['scripts/validate-ios-crashlytics.cjs'],
    ['install', '--deployment'], ['scripts/validate-ios-crashlytics.cjs'],
  ]);
  assert.equal(fs.readFileSync(lock, 'utf8'), 'resolved');
  assert.equal(fs.existsSync(backup), false);
});

test('repair restores the original after any failed check, incomplete resolve or interrupted pod process', t => {
  const { lock, backup, run } = repairFixture(t);
  for (const failure of [1, 5, 6, 7, 8, 'empty', 'missing', 'signal']) {
    let calls = 0;
    assert.equal(run(() => {
      calls++;
      if (calls === 5 && failure !== 'missing') fs.writeFileSync(lock, failure === 'empty' ? '' : 'partial');
      if (calls === 7 && failure === 'signal') return { signal: 'SIGTERM', status: null };
      return { status: calls === failure ? 1 : 0 };
    }), 1);
    assert.equal(fs.readFileSync(lock, 'utf8'), 'old');
    assert.equal(fs.existsSync(backup), false);
  }
  assert.throws(() => run(command => {
    if (command === 'pod') throw Error('simulated abort');
    return { status: 0 };
  }), /simulated abort/);
  assert.equal(fs.readFileSync(lock, 'utf8'), 'old');
});

test('repair never overwrites a previous interrupted backup', t => {
  const { lock, backup, run } = repairFixture(t);
  fs.writeFileSync(backup, 'interrupted');
  assert.equal(run(() => assert.fail('no native command expected')), 1);
  assert.equal(fs.readFileSync(lock, 'utf8'), 'old');
  assert.equal(fs.readFileSync(backup, 'utf8'), 'interrupted');
});
