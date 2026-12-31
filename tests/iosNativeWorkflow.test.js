const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { parse } = require('yaml');

const workflow = parse(readFileSync('.github/workflows/ios-native-check.yml', 'utf8'));
const { pods } = workflow.jobs;

test('the macOS check is manual, read-only and uses the repository Node and Xcode policies', () => {
  assert.deepEqual(Object.keys(workflow.on), ['workflow_dispatch']);
  assert.deepEqual(Object.keys(workflow.jobs), ['pods']);
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  assert.match(pods['runs-on'], /^macos-/);
  assert.equal(workflow.on.workflow_dispatch.inputs.refresh_pods.default, false);
  const [checkout, node, xcode] = pods.steps;
  assert.equal(checkout.with['persist-credentials'], false);
  assert.equal(node.with['node-version-file'], '.nvmrc');
  assert.match(xcode.run, /node scripts\/validate-ios-toolchain\.cjs/);
  assert.match(xcode.run, /DEVELOPER_DIR=.*GITHUB_ENV/);
  assert.doesNotMatch(JSON.stringify(pods), /secrets\.|eas (build|submit)|git push|continue-on-error/);
});

test('only a verified Podfile.lock is retained, including when the final drift check fails', () => {
  const [, , , install, refresh, prepare, validate, artifact, drift] = pods.steps;
  assert.match(install.run, /^npm ci --strict-peer-deps\b/);
  assert.equal(refresh.if, 'inputs.refresh_pods');
  assert.equal(refresh.run, 'npm run repair:ios-native');
  assert.equal(require('../package.json').scripts['repair:ios-native'], 'node ./scripts/prepare-ios-native.cjs --refresh-lock');
  assert.equal(prepare.if, 'inputs.refresh_pods == false');
  assert.equal(prepare.run, 'npm run prepare:ios-native');
  assert.equal(validate.run, 'npm run check:ios-crashlytics');
  assert.match(artifact.uses, /^actions\/upload-artifact@[0-9a-f]{40}$/);
  assert.equal(artifact.if, undefined);
  assert.equal(artifact.with.path, 'ios/Podfile.lock');
  assert.equal(artifact.with['if-no-files-found'], 'error');
  assert.match(drift.run, /git diff --exit-code HEAD -- ios\/Podfile\.lock/);
  assert.match(drift.run, /exit 1/);
});
