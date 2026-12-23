const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const { applyEnergyPod } = require('../plugins/withIosEnergyMonitor');
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }

function fixture(platform = 'ios', installed = true) {
  const requests = [], events = new Set(), activity = new Set(), hooks = hookHarness();
  const app = { currentState: 'active', addEventListener: (_name, callback) => {
    activity.add(callback); return { remove: () => activity.delete(callback) };
  } };
  let emitters = 0;
  const load = loader({ react: hooks.react, 'react-native': {
    Platform: { OS: platform }, AppState: app,
    NativeModules: installed ? { ZwangaEnergy: { getState: () => {
      const pending = deferred(); requests.push(pending); return pending.promise;
    } } } : {},
    NativeEventEmitter: class {
      constructor() { emitters++; }
      addListener(name, callback) { assert.equal(name, 'energyStateChanged'); events.add(callback); return { remove: () => events.delete(callback) }; }
    },
  } });
  const service = load('services/deviceEnergy.ts');
  const { useEnergyPolicy } = load('hooks/useEnergyPolicy.ts');
  return { ...service, requests, events, activity, app, hooks,
    render: active => hooks.render(() => useEnergyPolicy(active)), emitters: () => emitters,
    emit: state => [...events].forEach(callback => callback(state)),
    foreground(value) { app.currentState = value; [...activity].forEach(callback => callback(value)); },
  };
}

test('iOS energy monitor shares one native listener/read, accepts events and discards older initial reads', async () => {
  const app = fixture(); let notifications = 0;
  const a = app.subscribeDeviceEnergy(() => notifications++);
  const b = app.subscribeDeviceEnergy(() => notifications++);
  await settle(); assert.equal(app.requests.length, 1); assert.equal(app.emitters(), 1);
  app.emit({ thermal: 'serious', lowPower: false });
  app.requests[0].resolve({ thermal: 'nominal', lowPower: false }); await settle();
  assert.equal(app.getDeviceEnergy().thermal, 'serious'); assert.equal(notifications, 2);
  app.emit({ thermal: 'serious', lowPower: false });
  app.emit({ thermal: 'bogus', lowPower: true }); assert.equal(notifications, 2);
  a(); assert.equal(app.events.size, 1);
  b(); assert.equal(app.events.size, 0); assert.equal(app.activity.size, 0);
});

test('resume rereads power state once, and an unmounted or replaced consumer ignores delayed results', async () => {
  const app = fixture(); const a = app.subscribeDeviceEnergy(() => {}); await settle();
  app.requests[0].resolve({ thermal: 'fair', lowPower: true }); await settle();
  app.foreground('background'); app.foreground('inactive'); await settle(); assert.equal(app.requests.length, 1);
  app.foreground('active'); app.foreground('active'); await settle(); assert.equal(app.requests.length, 2);
  a(); const b = app.subscribeDeviceEnergy(() => {}); await settle();
  app.requests[2].resolve({ thermal: 'critical', lowPower: true }); await settle();
  app.requests[1].resolve({ thermal: 'nominal', lowPower: false }); await settle();
  assert.equal(app.getDeviceEnergy().thermal, 'critical'); b();
});

test('a stalled/failed native read never produces a retry loop or clears a known hot state', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const app = fixture(); const stop = app.subscribeDeviceEnergy(() => {}); await settle();
  app.emit({ thermal: 'serious', lowPower: false });
  t.mock.timers.tick(60_000);
  for (let i = 0; i < 20; i++) { app.foreground('background'); app.foreground('active'); }
  await settle(); assert.equal(app.requests.length, 1);
  app.requests[0].reject(new Error('native unavailable')); await settle();
  assert.equal(app.getDeviceEnergy().thermal, 'serious');
  stop(); assert.equal(app.events.size, 0);
});

test('native timeout rejects a late initial result without spawning another call', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const app = fixture(); const stop = app.subscribeDeviceEnergy(() => {}); await settle();
  t.mock.timers.tick(2000); app.requests[0].resolve({ thermal: 'fair', lowPower: true }); await settle();
  assert.equal(app.getDeviceEnergy().thermal, 'unknown'); assert.equal(app.requests.length, 1);
  assert.equal(app.getDeviceEnergy().monitorUnavailable, true);
  app.emit({ thermal: 'nominal', lowPower: false });
  assert.deepEqual(app.getDeviceEnergy(), { thermal: 'nominal', lowPower: false });
  stop();
});

for (const [platform, installed] of [['android', true], ['web', true], ['ios', false]]) {
  test(`${platform}/${installed}: no native calls without a supported thermal bridge`, async () => {
    const app = fixture(platform, installed); const stop = app.subscribeDeviceEnergy(() => {}); await settle();
    assert.equal(app.requests.length, 0); assert.equal(app.emitters(), 0);
    assert.deepEqual(app.getDeviceEnergy(), { thermal: 'unknown', lowPower: false,
      ...(platform === 'ios' ? { monitorUnavailable: true } : {}) });
    const policy = app.render(true);
    assert.equal(policy.discoveryPollMultiplier, platform === 'ios' ? 2 : 1);
    assert.equal(policy.reduceMotion, platform === 'ios');
    assert.equal(policy.homeCameraIntervalMs, 0);
    assert.equal(policy.rideMapIntervalMs, 2000);
    app.hooks.unmount(); stop();
  });
}

test('energy hook unsubscribes on blur and restores the latest policy after focus', async () => {
  const app = fixture(); assert.equal(app.render(false).reduceMotion, false);
  app.render(true); await settle(); app.requests[0].resolve({ thermal: 'serious', lowPower: false }); await settle();
  assert.equal(app.render(true).discoveryPollMultiplier, 4);
  app.render(false); assert.equal(app.events.size, 0);
  app.render(true); await settle(); app.requests[1].resolve({ thermal: 'nominal', lowPower: false }); await settle();
  assert.equal(app.render(true).reduceMotion, false);
  app.hooks.unmount(); assert.equal(app.events.size, 0); assert.equal(app.activity.size, 0);
});

test('thermal/low-power policy slows discovery, stops only critical automatic polling, and restores normally', () => {
  const { energyPolicy, parseEnergyState } = loader()('services/energyPolicy.ts');
  for (const [thermal, factor] of [['unknown', 1], ['nominal', 1], ['fair', 2], ['serious', 4], ['critical', 0]]) {
    const policy = energyPolicy({ thermal, lowPower: false });
    assert.equal(policy.discoveryPollMultiplier, factor);
    assert.equal(policy.reduceMotion, !['unknown', 'nominal'].includes(thermal));
  }
  assert.equal(energyPolicy({ thermal: 'nominal', lowPower: true }).discoveryPollMultiplier, 2);
  for (const invalid of [null, {}, { thermal: 'nominal', lowPower: 'false' }, { thermal: 'hot', lowPower: true }]) assert.equal(parseEnergyState(invalid), null);
});

test('iOS energy pod survives clean prebuild idempotently and rejects ambiguous targets', () => {
  const base = "target 'zwanga' do\n  use_expo_modules!\nend\n";
  const applied = applyEnergyPod(base);
  assert.equal(applyEnergyPod(applied), applied); assert.match(applied, /pod 'ZwangaEnergy'/);
  assert.throws(() => applyEnergyPod('target only')); assert.throws(() => applyEnergyPod(base + base));
  assert.throws(() => applyEnergyPod("pod 'ZwangaEnergy', :path => 'elsewhere'"));
  const current = fs.readFileSync('ios/Podfile', 'utf8').replace(/\r\n/g, '\n');
  assert.equal(applyEnergyPod(current), current);
  assert.match(fs.readFileSync('app.config.js', 'utf8'), /plugins\/withIosEnergyMonitor/);
  const native = fs.readFileSync('native/ios/energy/ZwangaEnergy.m', 'utf8');
  assert.match(native, /NSProcessInfoThermalStateDidChangeNotification/);
  assert.match(native, /NSProcessInfoPowerStateDidChangeNotification/);
  assert.match(native, /removeObserver:self/); assert.match(native, /RCT_EXPORT_MODULE\(ZwangaEnergy\)/);
});
