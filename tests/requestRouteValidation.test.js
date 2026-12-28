const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { validateRequestRoute } = loader()('features/trip-request/validateRequestRoute.ts');

function fixture(patch = {}) {
  const events = [];
  const options = { hasDepartureAddress: true, hasArrivalAddress: true,
    departureLocation: { latitude: -4.31, longitude: 15.3 }, arrivalLocation: { latitude: -4.32, longitude: 15.32 },
    hasChosenDepartureTime: true, departureWindow: { min: new Date(Date.now() + 60000), max: new Date(Date.now() + 120000) },
    validateReferences: () => { events.push('references'); return true; },
    focusAddress: target => events.push(['focus', target]), warn: (title, message) => events.push(['warn', title, message]), ...patch };
  return { events, options, run: () => validateRequestRoute(options) };
}

for (const [key, target, title] of [['hasDepartureAddress', 'departure', 'Départ requis'], ['hasArrivalAddress', 'arrival', 'Destination requise']]) {
  test(`missing ${target} retains form focus and takes priority over references and schedule`, () => {
    const f = fixture({ [key]: false, hasChosenDepartureTime: false });
    assert.equal(f.run(), false); assert.deepEqual(f.events[0], ['focus', target]);
    assert.equal(f.events[1][1], title); assert.equal(f.events.length, 2);
  });
}
test('overlong references stop validation before coincident points or time warnings', () => {
  const f = fixture({ validateReferences: () => false, hasChosenDepartureTime: false });
  f.options.arrivalLocation = f.options.departureLocation;
  assert.equal(f.run(), false); assert.deepEqual(f.events, []);
});
test('identical points remain invalid and are checked before the schedule', () => {
  const f = fixture({ hasChosenDepartureTime: false }); f.options.arrivalLocation = { ...f.options.departureLocation };
  assert.equal(f.run(), false); assert.equal(f.events[1][1], 'Trajet incomplet');
});
test('a missing schedule is not silently replaced by a default', () => {
  const f = fixture({ hasChosenDepartureTime: false }); assert.equal(f.run(), false);
  assert.equal(f.events[1][1], 'Départ souhaité');
});
test('invalid, expired, reversed and empty windows remain blocked', () => {
  const now = Date.now();
  for (const [min, max] of [[NaN, now + 120000], [now + 60000, NaN], [now - 1000, now + 120000],
    [now + 120000, now + 60000], [now + 60000, now + 60000]]) {
    const f = fixture({ departureWindow: { min: new Date(min), max: new Date(max) } });
    assert.equal(f.run(), false); assert.equal(f.events[1][1], 'Heure invalide');
  }
});
test('a valid route preserves the chosen points and dates without warnings or mutations', () => {
  const f = fixture(); const before = JSON.stringify(f.options);
  assert.equal(f.run(), true); assert.deepEqual(f.events, ['references']); assert.equal(JSON.stringify(f.options), before);
});
