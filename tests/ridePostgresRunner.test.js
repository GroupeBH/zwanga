const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { runRidePostgres, suites } = require('../scripts/check-ride-postgres.cjs');

const root = path.resolve('synthetic-backend');
const bin = path.resolve('synthetic-binaries');
const env = { AUDIT_POSTGRES_BIN: bin, DATABASE_URL: 'unused', PGHOST: 'unused', NODE_OPTIONS: 'unused' };
const success = () => ({ success: true, testResults: suites.map(file => ({
  name: path.resolve(root, file), status: 'passed', startTime: 50, endTime: 120,
  assertionResults: [{ status: 'passed', duration: 12 }, { status: 'passed', duration: 23 }],
})) });

test('one serial invocation for both ride suites, explicit local binaries, no inherited application credentials', () => {
  let calls = 0;
  const rows = runRidePostgres(root, env, (node, args, options) => {
    calls++;
    assert.equal(node, process.execPath);
    assert.ok(args.includes('--runInBand'));
    assert.deepEqual(args.slice(-2), suites.map(file => path.resolve(root, file)));
    assert.equal(options.env.AUDIT_TEST_POSTGRES_BIN, bin);
    for (const key of ['DATABASE_URL', 'PGHOST', 'NODE_OPTIONS']) assert.ok(!(key in options.env));
    return { status: 0, stdout: JSON.stringify(success()) };
  }, () => true);
  assert.equal(calls, 1);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].tests, 2);
  assert.equal(rows[0]['hors scénarios (ms)'], 35);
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
