const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { createRideOutbox } = loader()('features/ride-recovery/rideOutboxEngine.ts');
const { createRideStorageQueue } = loader()('features/ride-recovery/rideStorageQueue.ts');
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { resolve, promise }; };

test('a stalled native write times out its caller but retains exclusivity until it actually settles', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const run = createRideStorageQueue(() => new Error('storage pending'));
  const write = deferred(); let nextCalls = 0;
  const first = assert.rejects(run(() => write.promise), /storage pending/);
  await flush();
  const queued = assert.rejects(run(async () => { nextCalls++; }), /storage pending/);
  t.mock.timers.tick(15000); await Promise.all([first, queued]);
  assert.equal(nextCalls, 0);
  await assert.rejects(run(async () => { nextCalls++; }), /storage pending/);
  write.resolve(); await flush();
  assert.equal(nextCalls, 0, 'expired queued work is skipped, not executed later');
  await run(async () => { nextCalls++; }); assert.equal(nextCalls, 1);
});

test('a late successful disk write remains durable and retry reuses the original confirmation ID', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const disk = new Map(), write = deferred(), published = [];
  let id = 0, sends = 0, writes = 0;
  const box = createRideOutbox({ userId: () => 'synthetic-user', uuid: () => `event-${++id}`, now: Date.now,
    publish: (_user, entries) => published.push(entries), send: async () => { sends++; }, read: async () => ({}),
    storage: { getItem: async key => disk.get(key) ?? null, setItem: async (key, value) => {
      writes++; await write.promise; disk.set(key, value);
    } },
  });
  const input = { bookingId: 'booking', tripId: 'trip', stage: 'pickup', decision: 'confirm' };
  const timedOut = assert.rejects(box.enqueue(input), /sauvegarde peut encore être en cours/);
  await flush(); assert.equal(writes, 1);
  t.mock.timers.tick(15000); await timedOut;
  assert.equal(published.length, 0); assert.equal(sends, 0);
  await assert.rejects(box.enqueue(input), /stockage/); assert.equal(writes, 1);
  write.resolve(); await flush();
  const retried = await box.enqueue(input);
  assert.equal(retried.eventId, 'event-1'); assert.equal(id, 1); assert.equal(writes, 1);
  assert.equal(published.at(-1).length, 1); assert.equal(sends, 0);
});

test('a hanging initial storage read cannot leave hydrate and subsequent taps pending forever', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let reads = 0;
  const box = createRideOutbox({ storage: { getItem: () => { reads++; return new Promise(() => {}); },
    setItem: () => assert.fail('no write while read is stalled') }, userId: () => 'user', now: Date.now,
    publish: () => assert.fail('no acknowledgement'), send: () => assert.fail('no send'), uuid: () => 'id' });
  const first = assert.rejects(box.hydrate(), /stockage/); await flush();
  const second = assert.rejects(box.enqueue({ bookingId: 'b', tripId: 't', stage: 'pickup', decision: 'confirm' }), /stockage/);
  t.mock.timers.tick(15000); await Promise.all([first, second]); assert.equal(reads, 1);
});
