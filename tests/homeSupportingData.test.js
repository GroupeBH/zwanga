const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

test('Home prepares earnings only for drivers; passenger discovery never waits for favorites', t => {
  const hooks = hookHarness(); t.after(() => hooks.unmount());
  const calls = [], earnings = {};
  let online = true;
  const { useHomeSupportingData: readSupportingData } = loader({
    react: hooks.react,
    '@/hooks/useDisplayReads': { useDisplayReadsEnabled: active => active && online },
    '@/store/api/userApi': { useGetFavoriteLocationsQuery: () => { assert.fail('Home must not preload removed shortcuts'); } },
    '@/store/api/driverSettlementsApi': { useGetMyDriverSettlementQuery: (args, options) => { calls.push(['earnings', args, options]); return earnings; } },
  })('hooks/home/useHomeSupportingData.ts');
  const draw = props => hooks.render(() => readSupportingData(props));
  for (const isDriver of [false, true]) {
    Object.assign(earnings, { isSuccess: false, isError: false });
    assert.equal(draw({ active: true, isDriver }), !isDriver);
    assert.deepEqual(calls.slice(-1), [
      ['earnings', undefined, { skip: !isDriver, refetchOnMountOrArgChange: 60 }],
    ]);
    earnings.isSuccess = true;
    assert.equal(draw({ active: true, isDriver }), true);
    Object.assign(earnings, { isSuccess: false, isError: true });
    assert.equal(draw({ active: true, isDriver }), true, 'inline error must not trap entry');
    for (const active of [false, true]) {
      online = !active;
      draw({ active, isDriver });
      assert.ok(calls.at(-1)[2].skip, 'hidden/offline reads stay paused');
    }
    online = true;
  }
});
