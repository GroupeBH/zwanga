const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const settle = () => new Promise(resolve => setImmediate(resolve));
function fixture(project) {
  const hooks = hookHarness(), handle = { current: null }, calls = [];
  const map = { current: { pointForCoordinate: point => { calls.push(point); return project(); } } };
  const { useHomeLocationCallout } = loader({ react: hooks.react })('hooks/home/useHomeLocationCallout.ts');
  const render = (coordinate = { latitude: 1, longitude: 2 }) => hooks.render(() => useHomeLocationCallout(map, handle, coordinate));
  render();
  return { render, handle, hooks, calls };
}

test('opening projects once, reuses the in-flight read and hides without starting a map/GPS loop', async () => {
  let resolve;
  const app = fixture(() => new Promise(done => { resolve = done; }));
  assert.equal(app.calls.length, 0);
  app.handle.current.showCallout(); app.handle.current.showCallout(); await settle();
  assert.equal(app.calls.length, 1);
  resolve({ x: 150, y: 200 }); await settle();
  assert.deepEqual(app.render().point, { x: 150, y: 200 });
  app.handle.current.hideCallout(); assert.equal(app.render().point, null);
  app.hooks.unmount(); assert.equal(app.handle.current, null);
});

test('late projections cannot resurrect a dismissed, moved or unmounted bubble', async () => {
  for (const action of ['hide', 'move', 'unmount']) {
    let resolve;
    const app = fixture(() => new Promise(done => { resolve = done; }));
    app.handle.current.showCallout(); await settle();
    if (action === 'hide') app.handle.current.hideCallout();
    if (action === 'move') app.render({ latitude: 3, longitude: 4 });
    if (action === 'unmount') app.hooks.unmount();
    resolve({ x: 150, y: 200 }); await settle();
    if (action !== 'unmount') { assert.equal(app.render().point, null); app.hooks.unmount(); }
    else assert.equal(app.handle.current, null);
  }
});

test('leaving before the projection starts does not call a released native map', async () => {
  const app = fixture(() => Promise.resolve({ x: 150, y: 200 }));
  app.handle.current.showCallout(); app.hooks.unmount(); await settle();
  assert.equal(app.calls.length, 0);
});

test('projection failures and malformed native values remain harmless and retryable', async () => {
  for (const project of [() => Promise.reject(Error('native failure')), () => { throw Error('native failure'); },
    () => Promise.resolve({ x: NaN, y: 1 }), () => Promise.resolve(undefined)]) {
    const app = fixture(project);
    app.handle.current.showCallout(); await settle();
    assert.equal(app.render().point, null);
    app.handle.current.showCallout(); await settle();
    assert.equal(app.calls.length, 2);
    app.hooks.unmount();
  }
});

test('a stalled bridge expires and ignores a late response without blocking the next tap', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let resolve;
  const app = fixture(() => new Promise(done => { resolve = done; }));
  app.handle.current.showCallout(); await settle();
  t.mock.timers.tick(1500);
  resolve({ x: 150, y: 200 }); await settle();
  assert.equal(app.render().point, null);
  app.handle.current.showCallout(); await settle(); assert.equal(app.calls.length, 2);
  resolve({ x: 150, y: 200 }); await settle();
  assert.deepEqual(app.render().point, { x: 150, y: 200 });
  app.hooks.unmount();
});

test('bubble stays within horizontal map bounds and hides if the marker is outside the map', () => {
  const { locationCalloutPlacement: place } = loader()('hooks/home/useHomeLocationCallout.ts');
  const viewport = { width: 320, height: 360 }, bubble = { width: 264, height: 86 };
  assert.deepEqual(place({ x: 160, y: 220 }, viewport, bubble), { left: 28, top: 122, pointerOffset: 0 });
  assert.equal(place({ x: 20, y: 220 }, viewport, bubble).left, 0);
  assert.equal(place({ x: 300, y: 220 }, viewport, bubble).left, 56);
  for (const point of [null, { x: -1, y: 220 }, { x: 321, y: 220 }, { x: 160, y: 361 }]) {
    assert.equal(place(point, viewport, bubble), null);
  }
});
