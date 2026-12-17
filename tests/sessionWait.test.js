const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const flush = () => new Promise(resolve => setImmediate(resolve));

test('an aborted session read settles immediately and consumes a late native rejection', async () => {
  const { waitForSession } = loader()('services/sessionWait.ts');
  const abort = new AbortController(); let rejectNative;
  const result = waitForSession(() => new Promise((_, reject) => { rejectNative = reject; }), abort.signal);
  await flush(); abort.abort();
  await assert.rejects(result, { reason: 'aborted' });
  rejectNative(new Error('native late rejection')); await flush();
  let calls = 0;
  await assert.rejects(waitForSession(async () => { calls++; }, abort.signal), { reason: 'aborted' });
  assert.equal(calls, 0);
});

test('timeout releases only the caller, never the secure-store write queue', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const load = loader(), { waitForSession, SESSION_WAIT_TIMEOUT_MS } = load('services/sessionWait.ts');
  const { enqueueTokenWrite } = load('services/tokenSession.ts');
  let releaseNative; const calls = [];
  const native = enqueueTokenWrite(() => new Promise(resolve => { calls.push('start'); releaseNative = resolve; }));
  const waiting = waitForSession(() => native);
  const rejected = assert.rejects(waiting, { reason: 'timeout' });
  await flush();
  const next = enqueueTokenWrite(async () => { calls.push('next'); });
  t.mock.timers.tick(SESSION_WAIT_TIMEOUT_MS); await rejected;
  assert.deepEqual(calls, ['start']);
  releaseNative(true); await next; assert.deepEqual(calls, ['start', 'next']);
});

function apiFixture(read) {
  let http = 0;
  const load = loader({
    '../../services/tokenStorage': { getTokens: read }, '../../services/tokenSession': { getTokenSessionVersion: () => 1 },
    '../../services/tokenRefresh': { refreshAccessToken: async () => null }, '../../config/env': { API_BASE_URL: 'https://audit.invalid' },
    '@reduxjs/toolkit/query/react': { createApi: () => ({}), fetchBaseQuery: () => async () => { http++; return { data: {} }; } },
  });
  return { query: load('store/api/baseApi.ts').baseQueryWithReauth, calls: () => http };
}
test('base API exposes a recoverable failure without HTTP or logout when native storage hangs', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = apiFixture(() => new Promise(() => {}));
  const pending = f.query('/private', { signal: new AbortController().signal }, {});
  await flush(); t.mock.timers.tick(8_000);
  const response = await pending;
  assert.equal(response.error.status, 'FETCH_ERROR'); assert.match(response.error.error, /session|stockage/);
  assert.equal(f.calls(), 0);
});
test('base API never sends an anonymous request after a rejected native read', async () => {
  const f = apiFixture(async options => { assert.equal(options.throwOnError, true); throw new Error('native'); });
  assert.equal((await f.query('/private', { signal: new AbortController().signal }, {})).error.status, 'FETCH_ERROR');
  assert.equal(f.calls(), 0);
});
