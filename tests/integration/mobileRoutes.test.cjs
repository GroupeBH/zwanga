// The static audit cannot expand these builders. Execute the mobile query
// functions and compare their methods and paths with the Nest decorators.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('../helpers/loadTypeScript.cjs');
const { matches, normalize, routes } = require('../../scripts/audits/audit-api-contracts.cjs');

const endpoints = {};
const capture = definition => definition;
const load = loader({
  './baseApi': { baseApi: { injectEndpoints(options) {
    Object.assign(endpoints, options.endpoints({ query: capture, mutation: capture, infiniteQuery: capture }));
    return {};
  } } },
  '@/services/tokenSession': {}, '@/store/slices/rideEntrySlice': {},
});
for (const file of ['bookingApi','driverDispatchApi','rideWaitingApi','sharedTripApi']) {
  load('store/api/' + file + '.ts');
}
const server = routes().registered;
const stop = { bookingId: 'booking', stopId: 'stop' };
const offer = { requestId: 'request', offerId: 'offer' };
for (const [endpoint, args] of [
  ['acceptBooking', ['booking', { id: 'booking', acceptedPricePerSeat: 1000 }]],
  ['getDriverDemandZones', [undefined, { latitude: -4.3, longitude: 15.3 }]],
  ['startBookingStop', [stop]],
  ['declineBookingStop', [stop, { ...stop, reason: 'test' }]],
  ['endBookingStop', [stop]],
  ['decideSharedTrip', [{ ...offer, accept: true }, { ...offer, accept: false }]],
]) {
  test(endpoint + ' resolves to a backend route', () => {
    for (const arg of args) {
      const request = endpoints[endpoint].query(arg);
      const verb = request.method ?? 'GET', url = normalize(request.url);
      assert.doesNotMatch(url, /undefined|null/);
      assert.ok(server.some(route => matches(route, { verb, url })), verb + ' ' + url);
    }
  });
}
