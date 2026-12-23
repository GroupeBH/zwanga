const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const tick = () => new Promise(resolve => setImmediate(resolve));

function fixture(t) {
  const hooks = hookHarness(), listeners = new Set(), animations = [];
  let resolve;
  const query = new Promise(done => { resolve = done; });
  class Value { constructor(value) { this.value = value; } setValue(value) { this.value = value; } }
  const { useOnboardingMotion } = loader({ react: hooks.react, 'react-native': {
    Animated: { Value, timing: (value, config) => {
      const animation = { config, started: false, stopped: false,
        start() { this.started = true; }, stop() { this.stopped = true; } };
      animations.push(animation); return animation;
    } },
    AccessibilityInfo: { isReduceMotionEnabled: () => query,
      addEventListener: (_, listener) => { listeners.add(listener); return { remove: () => listeners.delete(listener) }; } },
  } })('features/auth/useOnboardingMotion.ts');
  const render = (page = 0, focused = true) => hooks.render(() => useOnboardingMotion(page, focused));
  t.after(() => hooks.unmount());
  return { render, resolve, listeners, animations, hooks };
}

test('motion is disabled until the native preference is known, then uses a short native fade', async t => {
  const e = fixture(t); assert.equal(e.render().value, 1); assert.equal(e.animations.length, 0);
  e.resolve(false); await tick(); e.render();
  assert.deepEqual(e.animations[0].config, { toValue: 1, duration: 180, useNativeDriver: true });
  assert.equal(e.animations[0].started, true);
  e.render(1); assert.equal(e.animations[0].stopped, true); assert.equal(e.animations.length, 2);
});

test('reduced motion prevents animation on every step', async t => {
  const e = fixture(t); e.render(); e.resolve(true); await tick();
  for (const page of [0, 1, 2]) assert.equal(e.render(page).value, 1);
  assert.equal(e.animations.length, 0);
});

test('a native preference event supersedes the pending initial read', async t => {
  const e = fixture(t); e.render(); e.listeners.forEach(listener => listener(true)); e.render();
  e.resolve(false); await tick(); e.render(1); assert.equal(e.animations.length, 0);
});

test('blur and unmount stop native animation and remove the accessibility listener', async t => {
  const e = fixture(t); e.render(); e.resolve(false); await tick(); e.render();
  assert.equal(e.render(0, false).value, 1); assert.equal(e.animations[0].stopped, true);
  assert.equal(e.animations.length, 1); e.render(0, true); e.hooks.unmount();
  assert.ok(e.animations.every(animation => animation.stopped)); assert.equal(e.listeners.size, 0);
});

test('late preference response after unmount cannot start an animation', async t => {
  const e = fixture(t); e.render(); e.hooks.unmount(); e.resolve(false); await tick();
  e.render(); assert.equal(e.animations.length, 0); assert.equal(e.listeners.size, 0);
});
