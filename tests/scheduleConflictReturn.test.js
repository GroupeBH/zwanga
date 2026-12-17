const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function fixture() {
  const h = hookHarness(), routes = [];
  const state = { userId: id(1), currentId: id(2), active: true, version: 1,
    params: { replyToRequestId: id(3), replyAsDriverId: id(1) } };
  const useReturn = loader({ react: h.react,
    'expo-router': { useLocalSearchParams: () => state.params },
    '@/services/tokenSession': { getTokenSessionVersion: () => state.version },
  })('hooks/request-detail/useScheduleConflictReturn.ts').useScheduleConflictReturn;
  return { h, routes, state, render: () => h.render(() => useReturn(state.userId, state.currentId, state.active,
    { replace: href => routes.push(href) })) };
}
test('return opens only the new request, once, without forwarding conflict params again', () => {
  const f = fixture(), view = f.render();
  assert.deepEqual(view.params, f.state.params);
  view.returnToRequest(); view.returnToRequest();
  assert.deepEqual(f.routes, [{ pathname: '/request-details/[id]', params: { id: id(3) } }]); f.h.unmount();
});
for (const patch of [{ replyToRequestId: '../../auth' }, { replyToRequestId: [id(3)] },
  { replyToRequestId: id(2) }, { replyAsDriverId: id(4) }, { replyAsDriverId: [id(1)] }]) {
  test(`invalid/foreign conflict return context is ignored: ${JSON.stringify(patch)}`, () => {
    const f = fixture(); f.state.params = { ...f.state.params, ...patch };
    assert.equal(f.render().returnToRequest, undefined); assert.deepEqual(f.render().params, {}); f.h.unmount();
  });
}
for (const change of ['blur', 'session', 'unmount', 'user', 'trip', 'request']) {
  test(`old return callback is inert after ${change}`, () => {
    const f = fixture(), view = f.render();
    if (change === 'blur') f.state.active = false;
    if (change === 'session') f.state.version++;
    if (change === 'unmount') f.h.unmount();
    if (change === 'user') f.state.userId = id(4);
    if (change === 'trip') f.state.currentId = id(4);
    if (change === 'request') f.state.params = { ...f.state.params, replyToRequestId: id(4) };
    if (change !== 'unmount') f.render();
    view.returnToRequest(); assert.deepEqual(f.routes, []); f.h.unmount();
  });
}
