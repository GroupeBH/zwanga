/* global __dirname */
/* Full local/CI gate. No build, deploy, native generation or environment output. */
const { readdirSync } = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
// Let Node expand the pattern, not the shell or a Windows-sized argv list.
const REGRESSION_TEST_PATTERN = 'tests/**/*.test.js';
function testFiles(directory = path.join(root, 'tests')) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const filename = path.join(directory, entry.name);
    return entry.isDirectory() ? testFiles(filename) : entry.name.endsWith('.test.js') ? [filename] : [];
  }).sort();
}

function runGate(run = spawnSync) {
  const tests = testFiles();
  if (!tests.length) throw new Error('No regression tests found');
  const checks = [
    ['URI decoder compatibility', ['scripts/patch-query-string-decoder.cjs', '--check']],
    ['Metro image compatibility', ['scripts/patch-metro-image-size.cjs', '--check']],
    ['Dev launcher lifecycle', ['scripts/patch-expo-dev-launcher-lifecycle.cjs', '--check']],
    ['iOS Apple and Google Maps insertion', ['scripts/patch-ios-map-insertion.cjs', '--check']],
    ['GPS buffers and registration cleanup', ['scripts/patch-expo-location-batches.cjs', '--check']],
    ['Android map and location lifecycle', ['scripts/patch-android-ride-lifecycle.cjs', '--check']],
    ['Native source parity', ['scripts/check-native-sources.cjs']],
    ['TypeScript', ['node_modules/typescript/bin/tsc', '--noEmit']],
    ['ESLint (errors)', ['node_modules/eslint/bin/eslint.js', '.', '--quiet']],
    ['Network boundaries', ['scripts/check-network-boundaries.js']],
    ['Source size', ['scripts/check-source-size.cjs']],
    ['Regression tests', ['--test', '--test-concurrency=2', '--test-reporter=tap', REGRESSION_TEST_PATTERN]],
  ];
  for (const [label, args] of checks) {
    console.log(`[release-check] ${label}`);
    const result = run(process.execPath, args, { cwd: root, stdio: 'inherit', timeout: 20 * 60_000 });
    if (result.error || result.signal || result.status !== 0) {
      const reason = result.error ? `launch error: ${result.error.code || 'UNKNOWN'}`
        : result.signal ? `signal: ${result.signal}` : `exit code: ${result.status ?? 'unavailable'}`;
      console.error(`[release-check] ${label} failed (${reason}).`);
      return 1;
    }
  }
  return 0;
}

if (require.main === module) process.exitCode = runGate();
module.exports = { runGate, testFiles, REGRESSION_TEST_PATTERN };
