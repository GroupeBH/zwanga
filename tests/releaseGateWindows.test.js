const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { runGate, testFiles, REGRESSION_TEST_PATTERN } = require('../scripts/check-release.cjs');

test('the short Node glob selects exactly the existing release suite, including nested tests', () => {
  const root = path.resolve(__dirname, '..');
  const actual = fs.globSync(REGRESSION_TEST_PATTERN, { cwd: root }).map(file => path.resolve(root, file)).sort();
  assert.deepEqual(actual, testFiles());
  const commands = [];
  assert.equal(runGate((bin, args, options) => { commands.push({ bin, args, options }); return { status: 0 }; }), 0);
  const regression = commands.find(command => command.args.includes('--test'));
  assert.equal(regression.options.cwd, root);
  assert.equal(regression.args.at(-1), REGRESSION_TEST_PATTERN);
  assert.ok([regression.bin, ...regression.args].join(' ').length < 1000);
  assert.ok(regression.args.includes('--test-concurrency=2'));
});

test('Node expands the glob without a shell and propagates a nested test failure', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'zwanga-release-glob-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const nested = path.join(directory, 'tests', 'nested with spaces');
  fs.mkdirSync(nested, { recursive: true });
  fs.writeFileSync(path.join(directory, 'tests', 'first.test.js'), "require('node:test')('first', () => {});");
  const second = path.join(nested, 'second.test.js');
  fs.writeFileSync(second, "require('node:test')('second', () => { throw Error('synthetic failure'); });");
  fs.writeFileSync(path.join(nested, 'helper.js'), "throw Error('not a test');");
  // This child is a new top-level runner, not another worker of this test.
  const childEnv = { ...process.env };
  delete childEnv.NODE_TEST_CONTEXT;
  const run = () => spawnSync(process.execPath, ['--test', '--test-reporter=tap', REGRESSION_TEST_PATTERN],
    { cwd: directory, encoding: 'utf8', shell: false, env: childEnv, timeout: 15_000 });
  const failure = run();
  assert.ifError(failure.error); assert.equal(failure.status, 1);
  assert.match(failure.stdout, /# tests 2\b/); assert.match(failure.stdout, /# fail 1\b/);
  fs.writeFileSync(second, "require('node:test')('second', () => {});");
  const success = run();
  assert.ifError(success.error); assert.equal(success.status, 0);
  assert.match(success.stdout, /# pass 2\b/);
});

test('release gate reports spawn errors, timeouts, signals and failed exits without continuing', t => {
  const messages = [];
  t.mock.method(console, 'error', message => messages.push(message));
  const cases = [
    [{ error: { code: 'ENAMETOOLONG' }, status: null }, 'launch error: ENAMETOOLONG'],
    [{ error: { code: 'ETIMEDOUT' }, signal: 'SIGTERM', status: null }, 'launch error: ETIMEDOUT'],
    [{ signal: 'SIGTERM', status: null }, 'signal: SIGTERM'],
    [{ status: 1 }, 'exit code: 1'],
  ];
  for (const [failure, expected] of cases) {
    let runs = 0;
    assert.equal(runGate(() => { runs++; return failure; }), 1);
    assert.equal(runs, 1); assert.ok(messages.at(-1).includes(expected));
  }
});
