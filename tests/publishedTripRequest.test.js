const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { canRequestPublishedTrip, publishedTripRequestHref } = loader()('features/trip-detail/publishedTripRequest.ts');
const trip = { driverId: '11111111-1111-4111-8111-111111111111', vehicleType: 'moto', price: 1500,
  departureDate: '2030-01-01T12:00:00Z',
  departure: { name: 'Gombe', address: 'Gombe', lat: -4.3, lng: 15.3, reference: '  Pharmacie test  ' },
  arrival: { name: 'Lemba', lat: -4.4, lng: 15.4, reference: 'Portail test' } };

test('another-hour order copies the published route and references, but no price, booking or departure time', () => {
  const href = publishedTripRequestHref(trip);
  assert.equal(href.pathname, '/request-create');
  assert.equal(href.params.chooseSchedule, '1'); assert.equal(href.params.entry, 'home');
  assert.equal(href.params.targetDriverId, trip.driverId); assert.equal(href.params.targetVehicleType, 'motorcycle_2_wheels');
  assert.equal(href.params.departureLat, '-4.3'); assert.equal(href.params.arrivalLng, '15.4');
  assert.equal(href.params.departureReference, 'Pharmacie test'); assert.equal(href.params.arrivalReference, 'Portail test');
  assert.equal(Object.keys(href.params).some(key => /price|budget|booking|date|time/i.test(key)), false);
});

test('the extra order action excludes self, private/request trips and live reservations', () => {
  assert.equal(canRequestPublishedTrip(trip, false), true);
  for (const status of ['cancelled', 'completed', 'expired']) assert.equal(canRequestPublishedTrip({ ...trip, status }, false), true);
  for (const status of ['pending', 'accepted', 'boarding_uncertain']) assert.equal(canRequestPublishedTrip(trip, false, { status }), false);
  assert.equal(canRequestPublishedTrip(trip, true), false);
  for (const patch of [{ tripRequestId: 'request' }, { isPrivate: true }, { driverId: 'invalid' }])
    assert.equal(canRequestPublishedTrip({ ...trip, ...patch }, false), false);
});

test('unknown coordinates are not copied as a fabricated pickup position', () => {
  const params = publishedTripRequestHref({ ...trip, departure: { ...trip.departure, hasCoordinates: false } }).params;
  assert.equal(params.departureLat, undefined); assert.equal(params.departure, 'Gombe');
});
