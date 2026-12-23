const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const { freshRecoveryPosition, recoveryRequestHref } = loader()('features/destination-change/destinationRecoveryModel.ts');
const fix = () => ({ timestamp: Date.now(), coords: { latitude: -4.32, longitude: 15.3, accuracy: 15 } });
const state = { bookingId: 'b', changeId: 'c', recoveryId: 'r', canSearch: true, seats: 2,
  destination: 'Destination souhaitée', destinationReference: 'Portail bleu', destinationCoordinates: { latitude: -4.34, longitude: 15.32 } };

test('a continuation preserves the desired destination and seats, never the old driver or original pickup', () => {
  const href = recoveryRequestHref(state, freshRecoveryPosition(fix()));
  assert.equal(href.params.destinationRecoveryId, 'r');
  assert.equal(href.params.departureLat, '-4.32');
  assert.equal(href.params.arrivalReference, 'Portail bleu');
  assert.equal(href.params.seats, '2');
  assert.equal(href.params.targetDriverId, undefined);
  assert.throws(() => recoveryRequestHref({ ...state, canSearch: false }, freshRecoveryPosition(fix())));
});
test('missing, old, future, inaccurate or invalid GPS never creates a continuation', () => {
  for (const location of [null, { ...fix(), timestamp: Date.now() - 61_000 }, { ...fix(), timestamp: Date.now() + 11_000 },
    { ...fix(), coords: { ...fix().coords, accuracy: 101 } }, { ...fix(), coords: { ...fix().coords, latitude: NaN } }])
    assert.throws(() => freshRecoveryPosition(location));
});

function fixture() {
  const hooks = hookHarness(), calls = [], routes = [];
  let active = true, version = 0, bookingId = 'b', readState = { ...state }, location = fix();
  let rejection;
  let previewWork = async () => ({ bookingId, passengerAmount: 2000 });
  const read = { get currentData() { return readState; }, isError: false,
    refetch: () => ({ unwrap: async () => readState }) };
  const { useDestinationRecovery } = loader({ react: hooks.react,
    'expo-router': { useRouter: () => ({ push: v => routes.push(v), replace: v => routes.push(v) }) },
    '@/hooks/useAppIsActive': { useScreenIsActive: () => active },
    '@/hooks/useUserLocation': { useUserLocation: () => ({ getCurrentLocation: async () => location }) },
    '@/hooks/useDisplayReads': { displayReadOptions: () => ({}) },
    '@/services/tokenSession': { getTokenSessionVersion: () => version },
    '@/utils/errorHelpers': { getApiErrorMessage: e => e.message },
    '@/store/api/destinationRecoveryApi': { useGetDestinationRecoveryQuery: () => read,
      useChooseDestinationRecoveryMutation: () => [v => ({ unwrap: async () => { calls.push(v); if (rejection) throw rejection; return readState; } })] },
    '@/store/api/bookingApi': { useLazyGetPassengerInterruptionFarePreviewQuery: () => [() => ({ unwrap: () => previewWork(), unsubscribe() {} })] },
  })('hooks/destination-change/useDestinationRecovery.ts');
  return { calls, routes, reject: e => { rejection = e; }, render: () => hooks.render(() => useDestinationRecovery(bookingId)), hooks,
    blur: () => { active = false; }, switchAccount: () => version++, switchBooking: () => { bookingId = 'other'; },
    setRead: v => { readState = v; }, setLocation: v => { location = v; }, setPreview: fn => { previewWork = fn; },
    failRead: () => { read.isError = true; }, startRead: () => { read.isFetching = true; } };
}
test('self exit requires a displayed quote then explicit safety confirmation and deduplicates taps', async () => {
  const f = fixture();
  await f.render().chooseMode('passenger_exit');
  assert.equal(f.calls.length, 0);
  await f.render().confirmExit();
  assert.equal(f.calls.length, 0);
  f.render().setSafe(true);
  const model = f.render();
  await Promise.all([model.confirmExit(), model.confirmExit()]);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].confirmedPassengerAmount, 2000);
  assert.equal(f.calls[0].safelyExited, true);
  assert.equal(f.routes.length, 0, 'exit does not automatically order or pay');
});
for (const action of ['blur', 'switchAccount', 'switchBooking']) test(`late quote ignored after ${action}`, async () => {
  const f = fixture(); let resolve;
  f.setPreview(() => new Promise(r => { resolve = r; }));
  const pending = f.render().chooseMode('passenger_exit');
  await new Promise(r => setImmediate(r));
  f[action](); f.render();
  resolve({ bookingId: 'b', passengerAmount: 2000 }); await pending;
  assert.equal(f.render().quote, null); assert.equal(f.calls.length, 0);
});
test('old or superseded quotes cannot declare an exit', async () => {
  const f = fixture(); await f.render().chooseMode('passenger_exit'); f.render().setSafe(true);
  f.setRead({ ...state, changeId: 'new' }); await f.render().confirmExit(); assert.equal(f.calls.length, 0);
  f.setRead(state); f.render().quote.position.observedAt = new Date(Date.now() - 61_000).toISOString();
  await f.render().confirmExit(); assert.equal(f.calls.length, 0); assert.match(f.render().error, /expirée/);
});
test('resume opens the already-created request without requesting GPS or creating anything', async () => {
  const f = fixture(); f.setLocation(null); f.setRead({ ...state, replacementRequestId: 'existing' });
  await f.render().search(); assert.equal(f.routes[0].params.id, 'existing'); assert.equal(f.calls.length, 0);
});
test('normal stop does not claim safe exit; new search requires fresh GPS and server readiness', async () => {
  const f = fixture(); await f.render().chooseMode('driver_stop');
  assert.equal(f.calls[0].safelyExited, undefined);
  f.setRead({ ...state, canSearch: false }); await f.render().search(); assert.equal(f.routes.length, 0);
  f.setRead(state); await f.render().search(); assert.equal(f.routes[0].params.destinationRecoveryId, 'r');
});

test('already completed and paid stop opens a prefilled form once, without declaring another exit', async () => {
  const f = fixture(); f.setRead({ ...state, exited: true, amountDue: 0 });
  const model = f.render(); await Promise.all([model.chooseMode('driver_stop'), model.chooseMode('driver_stop')]);
  assert.equal(f.calls.length, 1); assert.equal(f.calls[0].mode, 'driver_stop');
  assert.equal(f.calls[0].safelyExited, undefined); assert.equal(f.calls[0].confirmedPassengerAmount, undefined);
  assert.equal(f.routes.length, 1); assert.equal(f.routes[0].params.destinationRecoveryId, 'r');
  assert.equal(f.routes[0].params.arrivalReference, 'Portail bleu'); f.hooks.unmount();
});

test('completed unpaid stop cannot launch a search; an existing replacement is reused', async () => {
  const f = fixture(); f.setRead({ ...state, exited: true, canSearch: false, amountDue: 2000 });
  await f.render().chooseMode('driver_stop'); assert.equal(f.routes.length, 0);
  f.setRead({ ...state, exited: true, replacementRequestId: 'existing' });
  await f.render().chooseMode('driver_stop'); assert.equal(f.routes[0].params.id, 'existing'); f.hooks.unmount();
});

for (const action of ['failRead', 'startRead']) test(`an old exit quote cannot be confirmed after ${action}`, async () => {
  const f = fixture(); await f.render().chooseMode('passenger_exit'); f.render().setSafe(true);
  f[action](); await f.render().confirmExit(); assert.equal(f.calls.length, 0);
});

test('a legacy preview rejected by the new server clears the amount and requires fresh consent', async () => {
  const f = fixture();
  await f.render().chooseMode('passenger_exit');
  f.render().setSafe(true);
  f.reject({ status: 409, data: { code: 'DESTINATION_EXIT_QUOTE_REFRESH_REQUIRED' } });
  await f.render().confirmExit();
  assert.equal(f.render().quote, null);
  assert.equal(f.render().safe, false);
  assert.match(f.render().error, /nouvelle estimation/);
  assert.equal(f.calls.length, 1);
  f.reject(null);
  f.setPreview(async () => ({ bookingId: 'b', passengerAmount: 2300, quoteExpiresAt: new Date(Date.now() + 20000).toISOString() }));
  await f.render().chooseMode('passenger_exit');
  await f.render().confirmExit();
  assert.equal(f.calls.length, 1);
  f.render().setSafe(true);
  await f.render().confirmExit();
  assert.equal(f.calls[1].confirmedPassengerAmount, 2300);
  f.hooks.unmount();
});

test('server expiry takes precedence even with a fresh position', async () => {
  for (const quoteExpiresAt of [new Date(Date.now() - 10).toISOString(), 'invalid']) {
    const f = fixture();
    f.setPreview(async () => ({ bookingId: 'b', passengerAmount: 2300, quoteExpiresAt }));
    await f.render().chooseMode('passenger_exit');
    assert.equal(f.render().quote, null);
    assert.match(f.render().error, /expirée/);
    assert.equal(f.calls.length, 0);
    f.hooks.unmount();
  }
});
