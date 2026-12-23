const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const tick = () => new Promise(resolve => setImmediate(resolve));
const fix = { coords: { latitude: -4.3, longitude: 15.3, accuracy: 20 }, timestamp: Date.now() };

function fixture(overrides = {}) {
  const watches = [];
  const api = loader({ 'expo-location': {
    Accuracy: { Balanced: 3, High: 4 }, getLastKnownPositionAsync: async () => null,
    watchPositionAsync: async (options, callback, error) => {
      const watch = { options, callback, error, removed: 0, remove() { this.removed++; } };
      watches.push(watch); return watch;
    }, ...overrides,
  } })('services/currentLocationRequest.ts');
  return { ...api, watches,
    read: (signal = new AbortController().signal) => api.requestCurrentLocation(false, signal, { fallback: false }),
  };
}

test('concurrent callers share a cancellable GPS watch; aborting one does not cancel the other', async () => {
  const f = fixture(), first = new AbortController();
  const a = f.read(first.signal), b = f.read(); await tick();
  assert.equal(f.watches.length, 1);
  first.abort(); assert.equal(await a, null); assert.equal(f.watches[0].removed, 0);
  f.watches[0].callback(fix); assert.equal(await b, fix);
  assert.equal(f.watches[0].removed, 1);
});

test('discovery watchdog never starts a high accuracy watch after a missing fix', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture();
  const result = f.requestCurrentLocation(true, new AbortController().signal,
    { fallback: false, allowHighAccuracyFallback: false });
  await tick();
  t.mock.timers.tick(f.CURRENT_POSITION_TIMEOUT_MS); await tick();
  assert.deepEqual(f.watches.map(w => w.options.accuracy), [3]);
  assert.equal(await result, null);
  assert.equal(f.watches[0].removed, 1);
});

test('no fix stops GPS at the deadline and subsequent requests can recover', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture(), a = f.read(); await tick();
  t.mock.timers.tick(f.CURRENT_POSITION_TIMEOUT_MS); assert.equal(await a, null);
  assert.equal(f.watches[0].removed, 1);
  const b = f.read(); await tick(); assert.equal(f.watches.length, 2);
  f.watches[0].callback(fix); assert.equal(f.watches[1].removed, 0, 'old fixes cannot finish a new request');
  f.watches[1].callback(fix); assert.equal(await b, fix); assert.equal(f.watches[1].removed, 1);
});

test('late native watch registration is removed and retries cannot accumulate unresolved registrations', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pending = [];
  let removed = 0;
  const f = fixture({ watchPositionAsync: (_options, onPosition) => {
    return new Promise(resolve => pending.push({ onPosition, register: () => resolve({ remove() { removed++; } }) }));
  } });
  const a = f.read(); await tick(); t.mock.timers.tick(f.CURRENT_POSITION_TIMEOUT_MS);
  assert.equal(await a, null);
  const b = f.read(), c = f.read(); await tick();
  assert.equal(pending.length, 2, 'concurrent retries share one recovery watch');
  pending[0].onPosition(fix);
  t.mock.timers.tick(f.CURRENT_POSITION_TIMEOUT_MS);
  assert.deepEqual(await Promise.all([b, c]), [null, null], 'old fix is ignored');
  for (let i = 0; i < 5; i++) assert.equal(await f.read(), null);
  assert.equal(pending.length, 2, 'two hung handles bound further registrations');
  pending[1].register(); await tick(); assert.equal(removed, 1);
  const retry = f.read(); await tick();
  pending[2].register(); await tick();
  pending[2].onPosition(fix); assert.equal(await retry, fix);
  pending[0].register(); await tick(); assert.equal(removed, 3);
});

test('aborted registration cannot block the next GPS fix or clean up another watch', async () => {
  let late, removed = 0, callback;
  const f = fixture({ watchPositionAsync: (_opts, cb) => {
    if (!late) return new Promise(resolve => { late = resolve; });
    callback = cb;
    return Promise.resolve({ remove() { removed++; } });
  } });
  const controller = new AbortController(), first = f.read(controller.signal);
  await tick(); controller.abort(); assert.equal(await first, null);
  const second = f.read(); await tick(); callback(fix);
  assert.equal(await second, fix); assert.equal(removed, 1);
  late({ remove() { removed++; } }); await tick(); assert.equal(removed, 2);
});

test('a callback before registration completes is cleaned up, and invalid coordinates are ignored', async () => {
  let removed = 0;
  const f = fixture({ watchPositionAsync: async (_options, callback) => {
    callback(undefined); callback({});
    callback({ ...fix, coords: { latitude: NaN, longitude: 15 } });
    callback(fix); return { remove() { removed++; } };
  } });
  assert.equal(await f.read(), fix); await tick(); assert.equal(removed, 1);
});

test('permission/native failures release all waiters; teardown errors never reject the UI', async () => {
  const f = fixture({ watchPositionAsync: async () => { throw Error('denied'); } });
  assert.deepEqual(await Promise.all([f.read(), f.read()]), [null, null]);
  const g = fixture(); const pending = g.read(); await tick();
  g.watches[0].remove = () => { throw Error('already removed'); };
  g.watches[0].error('provider unavailable'); assert.equal(await pending, null);
});

test('already cancelled callers neither start GPS nor read native cache', async () => {
  const controller = new AbortController(); controller.abort();
  const f = fixture({ getLastKnownPositionAsync: () => assert.fail('no cache read') });
  assert.equal(await f.read(controller.signal), null); assert.equal(f.watches.length, 0);
});

test('nearby acquisition escalates a silent balanced provider to bounded high accuracy', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture(), request = f.requestCurrentLocation(true, new AbortController().signal, { fallback: false }); await tick();
  t.mock.timers.tick(3000); await tick();
  assert.equal(f.watches.length, 2);
  assert.equal(f.watches[0].options.accuracy, 3);
  assert.equal(f.watches[0].removed, 1);
  assert.equal(f.watches[1].options.accuracy, 4);
  f.watches[1].callback(fix); assert.equal(await request, fix);
  assert.equal(f.watches[1].removed, 1);
});

test('a stale or malformed cached sample cannot hide a missing current position', async () => {
  for (const cached of [{ ...fix, timestamp: Date.now() - 3600000 },
    { ...fix, coords: { latitude: NaN, longitude: 15 } }]) {
    const f = fixture({ getLastKnownPositionAsync: async () => cached });
    const request = f.read(); await tick();
    assert.equal(f.watches.length, 1);
    f.watches[0].callback(fix); assert.equal(await request, fix);
  }
});

test('invalid, stale, future and imprecise fresh fixes are ignored until a usable one arrives', async () => {
  const f = fixture(), request = f.read(); await tick();
  for (const invalid of [
    { ...fix, timestamp: Date.now() - 60001 }, { ...fix, timestamp: Date.now() + 30000 },
    { ...fix, timestamp: undefined }, { ...fix, coords: { ...fix.coords, accuracy: null } },
    { ...fix, coords: { ...fix.coords, accuracy: 1001 } },
    { ...fix, coords: { ...fix.coords, latitude: 0, longitude: 0 } },
  ]) { f.watches[0].callback(invalid); assert.equal(f.watches[0].removed, 0); }
  f.watches[0].callback(fix); assert.equal(await request, fix);
});

test('fast balanced fixes avoid high accuracy; cancelling before escalation starts no new watcher', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const abort of [false, true]) {
    const f = fixture(), controller = new AbortController();
    const request = f.requestCurrentLocation(true, controller.signal, { fallback: false }); await tick();
    if (abort) controller.abort(); else f.watches[0].callback(fix);
    assert.equal(await request, abort ? null : fix);
    t.mock.timers.tick(30000); await tick();
    assert.equal(f.watches.length, 1); assert.equal(f.watches[0].removed, 1);
  }
});

test('concurrent nearby callers share each escalation and stop after the total ten-second GPS budget', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture(); const read = () => f.requestCurrentLocation(true, new AbortController().signal, { fallback: false });
  const a = read(), b = read(); await tick();
  t.mock.timers.tick(3000); await tick();
  assert.equal(f.watches.length, 2); assert.equal(f.watches[0].removed, 1);
  t.mock.timers.tick(7000); await tick();
  assert.deepEqual(await Promise.all([a, b]), [null, null]);
  assert.equal(f.watches[1].removed, 1);
  t.mock.timers.tick(60000); await tick(); assert.equal(f.watches.length, 2);
});

test('a hung balanced registration is not followed by another native registration', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let register, starts = 0, removed = 0;
  const f = fixture({ watchPositionAsync: () => { starts++; return new Promise(resolve => { register = resolve; }); } });
  const request = f.requestCurrentLocation(true, new AbortController().signal, { fallback: false }); await tick();
  t.mock.timers.tick(3000); assert.equal(await request, null); assert.equal(starts, 1);
  register({ remove() { removed++; } }); await tick(); assert.equal(removed, 1);
});
