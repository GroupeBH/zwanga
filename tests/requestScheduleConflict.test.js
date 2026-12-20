const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { driverScheduleConflictDialog, schedulePreview } = loader()('features/request-detail/scheduleConflict.ts');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const conflict = { kind: 'trip', id: id(2), driverId: id(1), departure: 'Départ de test',
  arrival: 'Arrivée de test', departureDate: '2099-01-02T14:00:00Z', status: 'upcoming' };
const error = value => ({ status: 409, data: { code: 'DRIVER_SCHEDULE_CONFLICT', conflict: value } });

test('schedule conflict names the route and departure, with direct navigation but no automatic action', () => {
  const routes = [], dialog = driverScheduleConflictDialog(error(conflict), id(1), href => routes.push(href));
  assert.equal(dialog.variant, 'warning');
  assert.match(dialog.message, /Départ de test/); assert.match(dialog.message, /Arrivée de test/);
  assert.match(dialog.message, /2099/); assert.equal(dialog.actions.at(-1).label, 'Rester ici');
  assert.match(dialog.message, /Modifiez ou annulez/);
  assert.deepEqual(routes, []); dialog.actions[0].onPress();
  assert.deepEqual(routes, [{ pathname: '/trip/manage/[id]', params: { id: id(2) } }]);
});

test('ongoing trips open protected management and accepted requests without a trip open their details', () => {
  for (const [value, route] of [[{ ...conflict, status: 'ongoing' }, '/trip/manage/[id]'],
    [{ ...conflict, kind: 'request', status: 'driver_selected' }, '/request-details/[id]'],
    [{ ...conflict, kind: 'request', status: 'preparing' }, '/request-details/[id]']]) {
    const routes = [], dialog = driverScheduleConflictDialog(error(value), id(1), href => routes.push(href));
    dialog.actions[0].onPress(); assert.equal(routes[0].pathname, route);
    if (value.status === 'ongoing') assert.match(dialog.title, /en cours/);
  }
});

test('missing, malformed and foreign details fall back safely without disclosing another driver schedule', () => {
  for (const value of [undefined, null, {}, { ...conflict, id: '../../auth' },
    { ...conflict, driverId: id(3) }, { ...conflict, departureDate: 'bad date' }, { ...conflict, kind: 'other' }]) {
    const routes = [], dialog = driverScheduleConflictDialog(error(value), id(1), href => routes.push(href));
    assert.doesNotMatch(dialog.message, /Départ de test/);
    dialog.actions[0].onPress(); assert.deepEqual(routes, ['/(tabs)/trips']);
  }
});

test('driver previews validate ownership and only offer schedule editing for planned trips', () => {
  for (const value of [null, { ...conflict, id: id(4) }, { ...conflict, status: 'cancelled' },
      { ...conflict, id: 'bad' }, { ...conflict, departureDate: '?' }, { ...conflict, driverId: id(9) }])
    assert.equal(schedulePreview(value, id(1), id(4)), undefined);
  const review = schedulePreview(conflict, id(1), id(4));
  assert.match(review.time, /2099/);
  assert.equal(review.edit.params.openEdit, '1');
  assert.equal(review.manage.params.replyAsDriverId, id(1));
  for (const status of ['driver_selected', 'preparing']) {
    const pending = schedulePreview({ ...conflict, kind: 'request', status }, id(1), id(4));
    assert.equal(pending.edit, undefined);
    assert.equal(pending.manage.pathname, '/request-details/[id]');
  }
  assert.equal(schedulePreview({ ...conflict, status: 'ongoing' }, id(1), id(4)).edit, undefined);
});

test('unrelated failures are not turned into schedule conflicts', () => {
  for (const cause of [null, undefined, new Error('offline'), { data: { code: 'FORBIDDEN', conflict } }])
    assert.equal(driverScheduleConflictDialog(cause, id(1), () => assert.fail()), null);
});

test('long place names stay bounded in the dialog; details remain available via the trip link', () => {
  const dialog = driverScheduleConflictDialog(error({ ...conflict, departure: 'Lieu\n'.repeat(100) }), id(1), () => {});
  assert.match(dialog.message, /…/);
  assert.ok(dialog.message.length < 450);
  assert.equal(dialog.actions[0].label, 'Modifier / annuler ce trajet');
});

test('a dialog action from an old session cannot navigate into another account', () => {
  let session = 1;
  const build = loader({ '@/services/tokenSession': { getTokenSessionVersion: () => session } })
    ('features/request-detail/scheduleConflict.ts').driverScheduleConflictDialog;
  const dialog = build(error(conflict), id(1), () => assert.fail('stale navigation'));
  session++; dialog.actions[0].onPress();
});

test('refusing the incoming request never opens, edits or cancels the conflicting trip', async () => {
  let refused = 0;
  const dialog = driverScheduleConflictDialog(error(conflict), id(1), () => assert.fail('must not open old trip'),
    { requestId: id(4), refuse: async () => { refused++; } });
  assert.equal(refused, 0);
  const refuse = dialog.actions.find(action => /Refuser/.test(action.label));
  await Promise.all([refuse.onPress(), refuse.onPress()]);
  assert.equal(refused, 1);
  dialog.actions[0].onPress(); // A second action cannot race the first one.
});

test('management retains a validated return link, never an automatic acceptance', () => {
  for (const requestId of [id(4), id(2), '../../bad']) {
    const routes = [];
    const dialog = driverScheduleConflictDialog(error(conflict), id(1), href => routes.push(href), { requestId });
    dialog.actions[0].onPress();
    assert.deepEqual(routes[0].params, { id: id(2), ...(requestId === id(4)
      ? { replyToRequestId: id(4), replyAsDriverId: id(1) } : {}) });
  }
});

test('old-session refusal does not affect the new account', () => {
  let session = 1;
  const build = loader({ '@/services/tokenSession': { getTokenSessionVersion: () => session } })
    ('features/request-detail/scheduleConflict.ts').driverScheduleConflictDialog;
  const dialog = build(error(conflict), id(1), () => assert.fail(),
    { requestId: id(4), refuse: () => assert.fail('stale refusal') });
  session++; dialog.actions.find(action => /Refuser/.test(action.label)).onPress();
});

test('shared-trip consent remains required and common API error envelopes are supported', () => {
  for (const wrap of [body => body, body => ({ data: body }), body => ({ data: { error: body } })]) {
    const dialog = driverScheduleConflictDialog(wrap({ code: 'SHARED_TRIP_OFFER_REQUIRED',
      conflict: { ...conflict, status: 'ongoing' } }), id(1), () => {});
    assert.match(dialog.message, /accord du passager/);
  }
});
