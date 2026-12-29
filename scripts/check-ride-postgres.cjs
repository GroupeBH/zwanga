/* global __dirname */
// One serial Jest process, a disposable cluster per suite.
const { spawnSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const path = require('node:path');
const backend = path.resolve(__dirname, '../../zwanga-backend');
const suites = [
  'src/trips/driver-interruption.postgres.spec.ts',
  'src/bookings/destination-changes/destination-recovery-postgres.spec.ts',
  'src/database/driver-finance-postgres.spec.ts',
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
  const revision = env.DEPLOYED_BACKEND_AUDIT_COMMIT;
  if (revision !== undefined && !/^[a-f0-9]{40}$/i.test(revision)) {
    throw Error('DEPLOYED_BACKEND_AUDIT_COMMIT doit être un SHA Git complet.');
  }
  const childEnv = {
    NODE_ENV: 'test', AUDIT_TEST_POSTGRES_BIN: bin, DRIVER_FINANCE_TEST_POSTGRES_BIN: bin,
    ...(revision ? { DEPLOYED_BACKEND_AUDIT_COMMIT: revision } : {}),
  };
  for (const key of ['SystemRoot', 'WINDIR', 'PATH', 'PATHEXT', 'TEMP', 'TMP', 'TMPDIR', 'TZ']) {
    if (env[key]) childEnv[key] = env[key];
  }
  const guard = path.resolve(__dirname, '../tests/helpers/localOnlyNetwork.cjs');
  const result = run(process.execPath, ['--require', guard, jest, '--ci', '--runInBand', '--silent', '--json', '--runTestsByPath', ...files], {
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
    if (path.basename(file) === 'driver-finance-postgres.spec.ts') {
      const group = revision ? 'mixed-version deployment compatibility audit' : 'candidate cash compatibility with legacy writes';
      if (suite.assertionResults.filter(t => t.ancestorTitles?.includes(group)).length < 3) {
        throw Error('Vérification financière incomplète pour la révision demandée.');
      }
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
    console.log(process.env.DEPLOYED_BACKEND_AUDIT_COMMIT
      ? 'Compatibilité financière vérifiée avec la révision fournie.'
      : 'Compatibilité financière vérifiée sur le code local uniquement.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
module.exports = { runRidePostgres, suites };
