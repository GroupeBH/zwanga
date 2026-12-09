/* global __dirname */
// Explicitly approved local-test operation: no application bootstrap or other migration.
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '../../../zwanga-backend');
const backend = createRequire(path.join(root, 'package.json'));
const stamp = 1780000164000;
const name = `DestinationRecovery${stamp}`;

async function main() {
  const apply = process.argv.includes('--apply');
  if (apply && !process.argv.includes('--confirm-local-test')) throw Error('EXPLICIT_LOCAL_TEST_CONFIRMATION_REQUIRED');
  const config = backend('dotenv').parse(fs.readFileSync(path.join(root, '.env')));
  const url = config.DATABASE_URL ? new URL(config.DATABASE_URL) : null;
  const host = url?.hostname ?? config.DATABASE_HOST ?? 'localhost';
  if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host)) throw Error('LOCAL_DATABASE_REQUIRED');
  const localHost = host === 'localhost' ? '127.0.0.1' : host;
  if (url) url.hostname = localHost;
  const port = Number(url?.port || config.DATABASE_PORT || 5432);
  const guard = backend(path.join(root, 'test/load/isolation.cjs')).restrictConnections([port]);
  backend('ts-node').register({ transpileOnly: true, project: path.join(root, 'tsconfig.json') });
  const db = new (backend('typeorm').DataSource)({ type: 'postgres',
    ...(url ? { url: url.href } : { host: localHost, port, username: config.DATABASE_USER,
      password: config.DATABASE_PASSWORD, database: config.DATABASE_NAME }),
    synchronize: false, migrationsRun: false, logging: false,
    extra: { connectionTimeoutMillis: 4000, statement_timeout: 30000, max: 1 },
  });
  let runner;
  try {
    await db.initialize(); runner = db.createQueryRunner(); await runner.connect();
    await runner.startTransaction();
    if (!apply) await runner.query('SET TRANSACTION READ ONLY');
    await runner.query("SET LOCAL lock_timeout = '5s'");
    await runner.query("SET LOCAL statement_timeout = '30s'");
    if (apply) await runner.query("SELECT pg_advisory_xact_lock(hashtext('zwanga-local-destination-recovery-migration'))");
    const recorded = await runner.query('SELECT name FROM typeorm_migrations WHERE name=$1', [name]);
    const [shape] = await runner.query("SELECT to_regclass('public.booking_destination_recoveries') IS NOT NULL AS present");
    const report = { localOnly: true, migration: name, mode: apply ? 'apply' : 'inspect',
      alreadyRecorded: recorded.length === 1, tablePresentBefore: shape.present, applied: false };
    if (shape.present !== report.alreadyRecorded || recorded.length > 1) throw Error('SCHEMA_HISTORY_MISMATCH');
    if (apply && !report.alreadyRecorded) {
      const Migration = backend(path.join(root, `src/database/migrations/${stamp}-DestinationRecovery.ts`))[name];
      // This migration only creates its own table, indexes and foreign keys; no ride/financial row updates.
      await new Migration().up(runner);
      await runner.query('INSERT INTO typeorm_migrations(timestamp,name) VALUES($1,$2)', [stamp, name]);
      const [created] = await runner.query('SELECT count(*)::int AS rows FROM booking_destination_recoveries');
      if (created.rows !== 0) throw Error('NEW_TABLE_NOT_EMPTY');
      await runner.commitTransaction(); report.applied = true;
    } else await runner.rollbackTransaction();
    console.log(JSON.stringify({ ...report, blockedExternalConnections: guard.count() }));
  } finally {
    if (runner?.isTransactionActive) await runner.rollbackTransaction();
    if (runner) await runner.release();
    if (db.isInitialized) await db.destroy();
    guard.restore();
  }
}
main().catch(error => {
  // Never print credentials, SQL parameters or user records.
  console.error('Local migration failed:', /^[A-Z_]{5,}$/.test(error.message) ? error.message : error.code || 'CHECK_TRANSACTION_PRECONDITIONS');
  process.exitCode = 1;
});
