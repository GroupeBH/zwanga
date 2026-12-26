const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const yaml = require('yaml');

const read = file => fs.readFileSync(file, 'utf8');
const workflow = yaml.parse(read('.eas/workflows/beta-stores.yml'));
const { jobs } = workflow;
const { build, submit, cli } = require('../eas.json');

test('store beta only runs on release pushes and manual requests, without interrupting uploads', () => {
  assert.deepEqual(Object.keys(workflow.on).sort(), ['push', 'workflow_dispatch']);
  assert.deepEqual(workflow.on.push, { branches: ['release'] });
  const { platform } = workflow.on.workflow_dispatch.inputs;
  assert.equal(platform.type, 'choice');
  assert.deepEqual(platform.options, ['all', 'android', 'ios']);
  assert.equal(platform.default, 'all');
  assert.deepEqual(workflow.concurrency, {
    group: 'zwanga-beta-stores', cancel_in_progress: false, queue: 'max',
  });
  const compileOnly = yaml.parse(read('.eas/workflows/create-production-builds.yml'));
  assert.ok(!Object.values(compileOnly.jobs).some(job => ['submit', 'testflight'].includes(job.type)));
});

test('each store waits for its own checked build and submits exactly that artifact', () => {
  assert.deepEqual(Object.keys(jobs).sort(), ['build_android', 'build_ios', 'play_internal', 'quality', 'testflight']);
  assert.deepEqual(jobs.quality.steps.map(step => step.uses ?? step.run),
    ['eas/checkout', 'eas/install_node_modules', 'npm run check:release']);
  // The beta workflow must not ship separately from the fix for the crash in iOS build 190.
  assert.match(require('../package.json').scripts.postinstall, /patch-ios-map-insertion\.cjs/);
  assert.match(read('scripts/check-release.cjs'), /patch-ios-map-insertion\.cjs', '--check'/);
  assert.ok(fs.existsSync('scripts/patch-ios-map-insertion.cjs'));
  assert.equal(workflow.defaults.tools.node, read('.nvmrc').trim());
  assert.equal(build.production.node, workflow.defaults.tools.node);
  assert.equal(cli.appVersionSource, 'remote');
  assert.equal(build.production.autoIncrement, true);
  assert.equal(build.production.distribution, 'store');
  assert.equal(build.production.android.buildType, 'app-bundle');
  assert.equal(build.production.ios.simulator, false);
  for (const [platform, other, destination] of [['android', 'ios', 'play_internal'], ['ios', 'android', 'testflight']]) {
    const id = 'build_' + platform;
    assert.equal(jobs[id].type, 'build');
    assert.deepEqual(jobs[id].needs, ['quality']);
    assert.equal(jobs[id].if, "${{ inputs.platform != '" + other + "' }}");
    assert.deepEqual(jobs[id].params, { platform, profile: 'production' });
    assert.deepEqual(jobs[destination].needs, [id]);
    assert.equal(jobs[destination].type, 'submit');
    assert.deepEqual(jobs[destination].params, {
      build_id: '${{ needs.' + id + '.outputs.build_id }}', profile: 'beta',
    });
  }
});

test('beta pins the internal Play track and the existing Apple app without groups or local keys', () => {
  assert.deepEqual(submit.beta.android, {
    applicationId: 'com.zwanga', track: 'internal', releaseStatus: 'completed',
  });
  assert.deepEqual(submit.beta.ios, { bundleIdentifier: 'com.biso.zwanga', ascAppId: '6756211830' });
  assert.ok(read('android/app/build.gradle').includes("applicationId '" + submit.beta.android.applicationId + "'"));
  assert.ok(read('ios/zwanga.xcodeproj/project.pbxproj').includes('PRODUCT_BUNDLE_IDENTIFIER = ' + submit.beta.ios.bundleIdentifier + ';'));
  assert.ok(read('app.config.js').includes('apps.apple.com/app/id' + submit.beta.ios.ascAppId));
});
