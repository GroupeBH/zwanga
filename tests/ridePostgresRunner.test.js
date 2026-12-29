const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { runRidePostgres, suites } = require('../scripts/check-ride-postgres.cjs');

const root = path.resolve('synthetic-backend');
const bin = path.resolve('synthetic-binaries');
const env = { AUDIT_POSTGRES_BIN: bin, DATABASE_URL: 'unused', PGHOST: 'unused', NODE_OPTIONS: 'unused' };
const success = (group = 'candidate cash compatibility with legacy writes') => ({ success: true, testResults: suites.map(file => ({
  name: path.resolve(root, file), status: 'passed', startTime: 50, endTime: 120,
  assertionResults: file.endsWith('driver-finance-postgres.spec.ts')
    ? [1, 2, 3].map(() => ({ status: 'passed', ancestorTitles: [group] }))
    : [{ status: 'passed', duration: 12 }, { status: 'passed', duration: 23 }],
})) });

test('one serial invocation for rides and finance, local network and no inherited application credentials', () => {
  let calls = 0;
  const rows = runRidePostgres(root, env, (node, args, options) => {
    calls++;
    assert.equal(node, process.execPath);
    assert.ok(args.includes('--runInBand'));
    assert.equal(args[0], '--require');
    assert.equal(path.basename(args[1]), 'localOnlyNetwork.cjs');
    assert.deepEqual(args.slice(-suites.length), suites.map(file => path.resolve(root, file)));
    assert.equal(options.env.AUDIT_TEST_POSTGRES_BIN, bin);
    assert.equal(options.env.DRIVER_FINANCE_TEST_POSTGRES_BIN, bin);
    assert.ok(!('DEPLOYED_BACKEND_AUDIT_COMMIT' in options.env));
    for (const key of ['DATABASE_URL', 'PGHOST', 'NODE_OPTIONS']) assert.ok(!(key in options.env));
    return { status: 0, stdout: JSON.stringify(success()) };
  }, () => true);
  assert.equal(calls, 1);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].tests, 2);
  assert.equal(rows[0]['hors scénarios (ms)'], 35);
});

test('a requested Git revision must be explicit and must actually exercise the deployed code', () => {
  const invoke = (sha, run) => runRidePostgres(root, { ...env, DEPLOYED_BACKEND_AUDIT_COMMIT: sha }, run, () => true);
  for (const invalid of ['', 'HEAD', 'abc1234', 'x'.repeat(40)]) {
    assert.throws(() => invoke(invalid, assert.fail), /SHA Git/);
  }
  const sha = 'a'.repeat(40);
  assert.throws(() => invoke(sha, () => ({ status: 0, stdout: JSON.stringify(success()) })), /financière incomplète/);
  const report = success('mixed-version deployment compatibility audit');
  const run = (_, args, options) => {
    assert.equal(options.env.DEPLOYED_BACKEND_AUDIT_COMMIT, sha);
    return { status: 0, stdout: JSON.stringify(report) };
  };
  assert.equal(invoke(sha, run).length, 3);
  report.testResults.at(-1).assertionResults.pop();
  assert.throws(() => invoke(sha, run), /financière incomplète/);
});

test('missing binaries stop execution before Jest can silently skip PostgreSQL', () => {
  for (const input of [{}, { AUDIT_TEST_POSTGRES_BIN: 'relative' }, env]) {
    assert.throws(() => runRidePostgres(root, input, assert.fail, () => false), /binaires PostgreSQL/);
  }
});

test('interruption, missing suite, empty suite and skipped cases cannot be reported as a pass', () => {
  const invoke = result => runRidePostgres(root, env, () => result, () => true);
  for (const result of [{ status: 1 }, { signal: 'SIGTERM' }, { error: Error('test') }, { status: 0, stdout: '' }]) {
    assert.throws(() => invoke(result));
  }
  for (const alter of [
    r => r.testResults.pop(),
    r => { r.testResults[0].assertionResults = []; },
    r => { r.testResults[0].assertionResults[0].status = 'pending'; },
    r => { r.numTodoTests = 1; },
  ]) {
    const report = success();
    alter(report);
    assert.throws(() => invoke({ status: 0, stdout: JSON.stringify(report) }), /incomplète/);
  }
});
