const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const { patchMap, patchConsumer, patchService } = require('../scripts/patch-android-ride-lifecycle.cjs');
const fs = require('node:fs');
require('../scripts/audits/probe-mobile-production-2026-12-31.cjs');

test('Android ride guards survive reinstall checks and reject partial patches', () => {
  const android = 'node_modules/expo-location/android/src/main/java/expo/modules/location/';
  for (const [file, patch, token] of [
    ['node_modules/react-native-maps/android/src/main/java/com/rnmaps/maps/MapView.java', patchMap, 'polylineMap.remove(feature.getFeature());'],
    [android + 'taskConsumers/LocationTaskConsumer.kt', patchConsumer, 'LocationTaskService.release(app, task.appScopeKey'],
    [android + 'services/LocationTaskService.kt', patchService, 'startForeground(activeOptions)'],
  ]) {
    const input = fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
    assert.equal(patch(input), input);
    assert.ok(input.includes(token));
    assert.throws(() => patch(input.replace(token, 'changed unexpectedly')));
  }
});

test('trip estimates ignore impossible times and retain a valid fractional ETA', () => {
  const { arrivalAfter } = loader({})('utils/routes/routeMetrics.ts');
  for (const value of [0, -1, NaN, Infinity, '5', {}, Number.MAX_SAFE_INTEGER]) {
    assert.equal(arrivalAfter(0, value), null);
  }
  assert.equal(arrivalAfter(NaN, 60), null);
  assert.equal(arrivalAfter(0, 60, -0.1), null);
  assert.equal(arrivalAfter(0, 60, 0.25).getTime(), 15000);
});

function camera(t, platform, prepareDocumentPhoto) {
  const h = hookHarness();
  t.after(() => h.unmount());
  const attempts = [], discarded = [], captures = [], available = [];
  const hook = loader({
    react: h.react,
    'react-native': { Platform: { OS: platform } },
    'expo-camera': {},
    'expo-image-picker': {
      requestCameraPermissionsAsync: async () => ({ status: 'granted' }),
      launchCameraAsync: async options => {
        attempts.push(options);
        return { canceled: false, assets: [{ uri: 'picker' }] };
      },
    },
    '../../features/identity/kycCaptureModel': {
      wait: async () => {}, KYC_CAPTURE_MAX_EDGE: 1600, KYC_CAPTURE_QUALITY: 0.6,
    },
    '../../features/pro-services/documentPhoto': {
      prepareDocumentPhoto, discardDocumentPhoto: async uri => discarded.push(uri),
    },
  })('hooks/identity/useKycCaptureActions.ts').useKycCaptureActions;
  const noop = () => {};
  const props = {
    manualFallbackTimerRef: {}, stabilityTimerRef: {}, lastMeasurementRef: {},
    cameraRef: { current: { takePictureAsync: async () => ({ uri: 'embedded' }) } },
    isCapturingRef: { current: false },
    setManualCaptureAvailable: value => available.push(value),
    setIsDeviceStable: noop, setCaptureCountdown: noop, setIsCameraReady: noop,
    setIsCapturing: noop, setIsNativeCameraOpening: noop,
    setCaptures: fn => captures.push(fn({})),
  };
  const render = currentCaptureKey => h.render(() => hook({ ...props, currentCaptureKey }));
  return { attempts, discarded, captures, available, render };
}

test('Android KYC crops before bounded JPEG encoding and keeps both aspect ratios', async t => {
  const args = [];
  const env = camera(t, 'android', async (...values) => { args.push(values); return 'copy'; });
  for (const key of ['front', 'selfie']) await env.render(key).handleManualCapture();
  assert.deepEqual(env.attempts.map(p => [p.quality, p.aspect, p.allowsEditing]), [[1, [3, 2], true], [1, [1, 1], true]]);
  assert.deepEqual(args[0][3], { maxEdge: 1600, qualities: [0.6] });
  assert.deepEqual(env.captures, [{ front: 'copy' }, { selfie: 'copy' }]);
});

test('Android KYC discards an obsolete copy and allows a retry when conversion fails', async t => {
  let finish;
  const env = camera(t, 'android', () => new Promise(resolve => { finish = resolve; }));
  const first = env.render('front').handleManualCapture();
  await new Promise(resolve => setImmediate(resolve));
  env.render(null);
  const next = env.render('front').handleManualCapture();
  finish('late');
  await first;
  finish(null);
  await next;
  assert.deepEqual(env.discarded, ['late']);
  assert.deepEqual(env.captures, []);
  assert.equal(env.available.at(-1), true);
});

test('manual capture on iOS continues to use the embedded camera', async t => {
  const env = camera(t, 'ios', assert.fail);
  await env.render('selfie').handleManualCapture();
  assert.deepEqual(env.attempts, []);
  assert.deepEqual(env.captures, [{ selfie: 'embedded' }]);
});
