const test = require('node:test');
const assert = require('node:assert/strict');
const { createBookingClients } = require('./helpers/bookingTestClient.cjs');

test('shared booking endpoints keep concurrent credentials and Redux caches separate and reset them between tests', async t => {
  const clients = createBookingClients('http://127.0.0.1');
  t.after(clients.reset);
  const fetch = t.mock.method(globalThis, 'fetch', async request => {
    assert.equal(new URL(request.url).pathname, '/bookings/same-id');
    const identities = { 'Bearer a': 'passenger', 'Bearer b': 'driver' };
    const passengerId = identities[request.headers.get('authorization')];
    return Response.json({ id: 'same-id', passengerId, status: 'accepted' });
  });
  const a = clients.mobile({ token: 'a' }), b = clients.mobile({ token: 'b' });
  assert.equal(a.api, b.api);
  const read = client => client.call('getBookingById', 'same-id');
  const cached = client => client.api.endpoints.getBookingById.select('same-id')(client.store.getState());
  const values = await Promise.all([read(a), read(b)]);
  assert.equal(fetch.mock.callCount(), 2);
  assert.deepEqual(values.map(v => v.passengerId), ['passenger', 'driver']);
  assert.equal(cached(a).data.passengerId, 'passenger');
  assert.equal(cached(b).data.passengerId, 'driver');
  clients.reset();
  assert.ok(cached(a).isUninitialized && cached(b).isUninitialized);
  const next = clients.mobile({ token: 'b' });
  assert.ok(cached(next).isUninitialized);
  assert.equal((await read(next)).passengerId, 'driver');
});

test('booking mutations retain their endpoint deadline and propagate request cancellation', async t => {
  const clients = createBookingClients('http://127.0.0.1');
  t.after(clients.reset);
  const actor = clients.mobile({ token: 'a' });
  const deadline = new AbortController();
  const timeout = t.mock.method(AbortSignal, 'timeout', () => deadline.signal);
  let started;
  t.mock.method(globalThis, 'fetch', request => new Promise((_, reject) => {
    request.signal.addEventListener('abort', () => reject(request.signal.reason), { once: true });
    started(request.signal);
  }));
  const start = () => {
    const ready = new Promise(resolve => { started = resolve; });
    const pending = actor.store.dispatch(actor.api.endpoints.acceptBooking.initiate('id'));
    return { ready, pending };
  };
  const cancelled = start();
  const signal = await cancelled.ready;
  cancelled.pending.abort();
  assert.equal(signal.aborted, true);
  await assert.rejects(cancelled.pending.unwrap(), e => e.name === 'AbortError');
  const slow = start();
  await slow.ready;
  assert.equal(timeout.mock.calls.at(-1).arguments[0], 60000);
  deadline.abort(new DOMException('Timed out', 'TimeoutError'));
  await assert.rejects(slow.pending.unwrap(), e => e.status === 'TIMEOUT_ERROR');
});
