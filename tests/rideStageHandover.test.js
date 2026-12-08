const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

function setup(t) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 10000 });
  const hooks = hookHarness();
  const { useRideStageHandover } = loader({ react: hooks.react })('features/ride-recovery/useRideStageHandover.ts');
  const render = (stages, scope = 'user:driver:trip') => hooks.render(() => useRideStageHandover(
    Object.entries(stages).map(([id, stage]) => ({ item: { id }, stages: ['pickup', 'dropoff'].map(s => ({ stage: s, unavailable: s !== stage })) })), scope));
  t.after(() => hooks.unmount());
  return { render };
}

test('waiting for the other actor does not consume the handover delay before arrival is displayed', t => {
  const h = setup(t);
  h.render({ a: 'pickup' });
  h.render({ a: null });
  t.mock.timers.tick(10000);
  assert.equal(h.render({ a: 'dropoff' })('a', 'dropoff'), true);
  t.mock.timers.tick(2999);
  assert.equal(h.render({ a: 'dropoff' })('a', 'dropoff'), true);
  t.mock.timers.tick(1);
  assert.equal(h.render({ a: 'dropoff' })('a', 'dropoff'), false);
});

test('offline queued pickup and server GPS transition share the same UI guard, never auto-submit', t => {
  const h = setup(t);
  h.render({ a: 'pickup' });
  const blocked = h.render({ a: 'dropoff' });
  assert.equal(blocked('a', 'dropoff'), true);
  assert.equal(blocked('a', 'pickup'), false);
  t.mock.timers.tick(3000);
  assert.equal(blocked('a', 'dropoff'), false);
});

test('other reservations and fresh already-boarded screens do not inherit the delay', t => {
  const h = setup(t);
  assert.equal(h.render({ b: 'dropoff', a: 'pickup' })('b', 'dropoff'), false);
  const blocked = h.render({ a: 'dropoff', b: 'dropoff', c: 'pickup' });
  assert.equal(blocked('a', 'dropoff'), true);
  assert.equal(blocked('b', 'dropoff'), false);
  assert.equal(blocked('c', 'pickup'), false);
});

test('switching account, actor or trip clears the previous scope', t => {
  const h = setup(t);
  for (const scope of ['user:driver:trip', 'other:driver:trip', 'other:passenger:trip', 'other:passenger:new-trip']) {
    assert.equal(h.render({ a: 'dropoff' }, scope)('a', 'dropoff'), false);
    h.render({ b: 'pickup' }, scope);
    assert.equal(h.render({ b: 'dropoff' }, scope)('b', 'dropoff'), true);
  }
});
