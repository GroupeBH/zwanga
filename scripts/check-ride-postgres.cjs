/* global __dirname */
// Run both backend suites in one Jest process. Each suite owns its disposable cluster.
const { spawnSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const path = require('node:path');
const backend = path.resolve(__dirname, '../../zwanga-backend');
const suites = [
  'src/trips/driver-interruption.postgres.spec.ts',
  'src/bookings/destination-changes/destination-recovery-postgres.spec.ts',
];

function runRidePostgres(root = backend, env = process.env, run = spawnSync, exists = existsSync) {
  const bin = env.AUDIT_TEST_POSTGRES_BIN || env.AUDIT_POSTGRES_BIN;
  const extension = process.platform === 'win32' ? '.exe' : '';
  if (!bin || !path.isAbsolute(bin) ||
      !['initdb', 'pg_ctl', 'postgres'].every(file => exists(path.join(bin, file + extension)))) {
    throw Error('Indiquez le dossier des binaires PostgreSQL dans AUDIT_TEST_POSTGRES_BIN.');
  }
  const modules = path.join(root, 'node_modules');
  const jest = path.join(modules, 'jest/bin/jest.js');
  const files = suites.map(file => path.resolve(root, file));
  if (![jest, ...files].every(exists)) throw Error('Jest ou une suite de tests du backend est introuvable.');
  // Do not pass application credentials, service URLs or a pre-existing PG connection to Jest.
  const childEnv = { NODE_ENV: 'test', AUDIT_TEST_POSTGRES_BIN: bin };
  for (const key of ['SystemRoot', 'WINDIR', 'PATH', 'PATHEXT', 'TEMP', 'TMP', 'TMPDIR', 'TZ']) {
    if (env[key]) childEnv[key] = env[key];
  }
  const result = run(process.execPath, [jest, '--ci', '--runInBand', '--silent', '--json', '--runTestsByPath', ...files], {
    cwd: root, env: childEnv, encoding: 'utf8', windowsHide: true,
    stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.signal || result.status !== 0) throw Error('Échec des tests PostgreSQL.');
  const report = JSON.parse(result.stdout);
  if (!report.success || report.numPendingTests || report.numTodoTests ||
      report.testResults.length !== files.length) throw Error('Exécution PostgreSQL incomplète.');
  return files.map(file => {
    const suite = report.testResults.find(s => path.resolve(s.name) === file);
    if (suite?.status !== 'passed' || !suite.assertionResults.length ||
        suite.assertionResults.some(t => t.status !== 'passed')) {
      throw Error(`Suite absente ou incomplète — ${path.basename(file)}`);
    }
    const duration = suite.endTime - suite.startTime;
    const scenarios = suite.assertionResults.reduce((sum, t) => sum + (t.duration ?? 0), 0);
    return { suite: path.basename(file), tests: suite.assertionResults.length,
      'total (ms)': duration, 'scénarios (ms)': scenarios, 'hors scénarios (ms)': duration - scenarios };
  });
}

if (require.main === module) {
  try {
    console.table(runRidePostgres());
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
module.exports = { runRidePostgres, suites };
