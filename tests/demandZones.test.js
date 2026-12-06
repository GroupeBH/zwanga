const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

const model = loader()('features/demand-zones/demandZonesModel.ts');
const plain = value => value.replace(/\s/g, ' ');
const tick = () => new Promise(resolve => setImmediate(resolve));
const zone = (patch = {}) => ({ id: 'z1', latitude: -4.325, longitude: 15.315, radiusMeters: 700, level: 'high', recentRequests: 6,
  waitingRequests: 2, nearbyDrivers: 1, distanceMeters: 7400, withinReceptionRadius: false, approachMeters: 2400, ...patch });
const payload = (patch = {}) => ({ generatedAt: '2026-12-04T10:00:00.000Z', windowMinutes: 60, receptionRadiusMeters: 5000,
  searchRadiusMeters: 30000, receivingOrders: true, zones: [zone()], ...patch });
const meters = (a, b) => {
  const rad = Math.PI / 180, dLat = (b.latitude - a.latitude) * rad, dLng = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
};

test('zones are read defensively and listed by demand, then activity, then distance', () => {
  const value = model.normalizeDemandZones(payload({ zones: [
    zone({ id: 'low', level: 'low', distanceMeters: 100 }), zone({ id: 'far', distanceMeters: 9000 }),
    zone({ id: 'busy', recentRequests: 9, distanceMeters: 20_000 }), zone({ id: 'near', distanceMeters: 800 }),
    zone({ id: 'medium', level: 'medium' }), zone({ id: '', level: 'high' }), zone({ id: 'bad-level', level: 'extreme' }),
    zone({ id: 'bad-place', latitude: 120 }), zone({ id: 'no-radius', radiusMeters: 0 }), zone({ id: 'bad-flag', withinReceptionRadius: 'yes' }), null,
  ] }));
  assert.deepEqual(value.zones.map(item => item.id), ['busy', 'near', 'far', 'medium', 'low']);
  assert.equal(value.receivingOrders, true);
  assert.equal(model.normalizeDemandZones(payload({ receivingOrders: 'true' })).receivingOrders, false, 'online only when the server says so');
  const fallback = model.normalizeDemandZones({ generatedAt: '2026-12-04T10:00:00.000Z', zones: [] });
  assert.deepEqual([fallback.windowMinutes, fallback.receptionRadiusMeters, fallback.searchRadiusMeters, fallback.zones.length], [60, 5000, 30_000, 0]);
  for (const invalid of [null, '', [], {}, payload({ zones: null }), payload({ generatedAt: 'now' })]) {
    assert.equal(model.normalizeDemandZones(invalid), null, 'an unreadable answer is a failure, not an empty map');
  }
  assert.deepEqual(['high', 'medium', 'low'].map(level => model.demandLevel(level).label), ['Forte demande', 'Demande moyenne', 'Demande faible']);
  assert.equal(new Set(['high', 'medium', 'low'].map(level => model.demandLevel(level).color)).size, 3);
});

test('reception text is honest: orders follow the transmitted position, up to about three minutes, never instantly', () => {
  const far = model.zoneReceptionMessage(zone(), { receivingOrders: true, positionTransmitted: true });
  assert.match(plain(far), /Approchez-vous de 2,4 km pour recevoir ses commandes\./);
  assert.match(far, /une fois votre nouvelle position transmise, ce qui peut prendre jusqu’à environ 3 minutes/);
  const near = zone({ withinReceptionRadius: true, approachMeters: 0, distanceMeters: 1200 });
  assert.equal(model.zoneReceptionMessage(near, { receivingOrders: true, positionTransmitted: true }), 'Vous recevez déjà les commandes de cette zone.');
  const waiting = model.zoneReceptionMessage(near, { receivingOrders: true, positionTransmitted: false });
  assert.match(waiting, /à portée/); assert.match(waiting, /environ 3 minutes/);
  assert.doesNotMatch(waiting, /recevez déjà/, 'a device position the server has not acknowledged proves nothing yet');
  const offline = model.zoneReceptionMessage(near, { receivingOrders: false, positionTransmitted: true });
  assert.match(offline, /Activez la réception des commandes/);
  assert.doesNotMatch(offline, /recevez déjà/);
  for (const message of [far, waiting, offline, model.zoneReceptionMessage(zone(), { receivingOrders: false, positionTransmitted: false })]) {
    assert.doesNotMatch(message, /immédiat|instantan|aussitôt|tout de suite|dès votre arrivée/i);
  }
});

test('each zone states its distance and real counters, with correct singular and plural', () => {
  assert.equal(model.formatZoneDistance(0), '0 m');
  assert.equal(model.formatZoneDistance(644), '640 m');
  assert.equal(plain(model.formatZoneDistance(7449)), '7,4 km');
  assert.equal(plain(model.formatZoneDistance(5000)), '5 km');
  assert.deepEqual(model.zoneDemandSummary(zone(), 60), { waiting: '2 commandes en attente',
    recent: '6 passagers ont commandé dans l’heure', drivers: '1 conducteur déjà sur place' });
  assert.deepEqual(model.zoneDemandSummary(zone({ waitingRequests: 0, recentRequests: 1, nearbyDrivers: 0 }), 30), {
    waiting: 'Aucune commande en attente pour le moment', recent: '1 passager a commandé en 30 min', drivers: 'Aucun conducteur sur place' });
  assert.equal(model.zoneDemandSummary(zone({ waitingRequests: 1, nearbyDrivers: 3 }), 60).waiting, '1 commande en attente');
  assert.equal(model.zoneDemandSummary(zone({ nearbyDrivers: 3 }), 60).drivers, '3 conducteurs déjà sur place');
});

test('the outline is a closed ring at the zone radius, and the map frames the driver with the first zones', () => {
  const ring = model.demandZoneRing(zone());
  assert.equal(ring.length, 37);
  assert.deepEqual(ring[0], ring.at(-1));
  for (const point of ring) assert.ok(Math.abs(meters(zone(), point) - 700) < 14, 'within 2 % of the radius');
  assert.equal(model.demandZoneRing(zone(), 12).length, 13);

  assert.equal(model.demandZonesRegion([], null), null);
  const position = { latitude: -4.4, longitude: 15.25 };
  const region = model.demandZonesRegion([zone()], position);
  for (const point of [zone(), position]) {
    assert.ok(Math.abs(point.latitude - region.latitude) <= region.latitudeDelta / 2);
    assert.ok(Math.abs(point.longitude - region.longitude) <= region.longitudeDelta / 2);
  }
  const alone = model.demandZonesRegion([], position);
  assert.deepEqual([alone.latitude, alone.longitude, alone.latitudeDelta, alone.longitudeDelta], [-4.4, 15.25, 0.03, 0.03]);
  const many = Array.from({ length: 9 }, (_, index) => zone({ id: `z${index}`, latitude: -4.3 - index }));
  assert.ok(model.demandZonesRegion(many, null).latitudeDelta < 9, 'only the first zones set the initial frame');
  assert.deepEqual(model.demandZoneFocusRegion({ latitude: 1, longitude: 2 }), { latitude: 1, longitude: 2, latitudeDelta: 0.03, longitudeDelta: 0.03 });
});

test('directions use the existing external maps link, and only for a valid place', () => {
  assert.equal(model.demandZoneDirectionsUrl(zone()), 'https://www.google.com/maps/dir/?api=1&destination=-4.325,15.315&travelmode=driving');
  for (const invalid of [null, undefined, { latitude: 91, longitude: 0 }, { latitude: Number.NaN, longitude: 0 }, { latitude: '1', longitude: 2 }]) {
    assert.equal(model.demandZoneDirectionsUrl(invalid), null);
  }
});

test('position: rounded for the request, explained when missing, and refreshes are paced', () => {
  assert.deepEqual(model.demandZonesQueryPosition({ latitude: -4.325678, longitude: 15.315432 }), { latitude: -4.3257, longitude: 15.3154 });
  assert.equal(model.demandZonesQueryPosition({ latitude: 95, longitude: 15 }), null);
  assert.equal(model.demandZonesQueryPosition(null), null);
  assert.equal(model.sameZonePosition({ latitude: 1, longitude: 2 }, { latitude: 1, longitude: 2 }), true);
  assert.equal(model.sameZonePosition({ latitude: 1, longitude: 2 }, { latitude: 1, longitude: 2.0001 }), false);
  assert.equal(model.sameZonePosition(null, null), true);
  assert.equal(model.sameZonePosition(null, { latitude: 1, longitude: 2 }), false);

  assert.equal(model.isDriverPositionRequired({ status: 400, data: { code: 'DRIVER_POSITION_REQUIRED' } }), true);
  assert.equal(model.isDriverPositionRequired({ status: 400, data: { code: 'OTHER' } }), false);
  assert.equal(model.isDriverPositionRequired(undefined), false);
  assert.deepEqual(model.demandZonesPositionHint('permission'), { message: 'La localisation n’est pas autorisée pour Zwanga.', settings: true });
  assert.equal(model.demandZonesPositionHint('disabled').settings, true);
  assert.equal(model.demandZonesPositionHint('gps').settings, false);
  assert.match(model.demandZonesPositionHint('retry').message, /pas encore été transmise/);
  assert.match(model.demandZonesPositionHint(null).message, /pas encore été transmise/);

  assert.ok(model.DEMAND_ZONES_POLL_MS >= 60_000, 'no automatic read faster than once a minute');
  assert.equal(model.canRefreshDemandZones(-Infinity, 0), true);
  assert.equal(model.canRefreshDemandZones(1000, 1000 + model.DEMAND_ZONES_MANUAL_REFRESH_MS - 1), false);
  assert.equal(model.canRefreshDemandZones(1000, 1000 + model.DEMAND_ZONES_MANUAL_REFRESH_MS), true);
  assert.ok(60_000 / model.DEMAND_ZONES_POLL_MS + 60_000 / model.DEMAND_ZONES_MANUAL_REFRESH_MS + 2 <= 12, 'automatic and manual reads fit 12 per minute');
  assert.match(model.demandZonesUpdatedLabel('2026-12-04T10:00:00.000Z'), /^Mis à jour à \d{2}:\d{2}$/);
  assert.equal(model.demandZonesUpdatedLabel('x'), '');
});

test('the endpoint sends the device position when there is one, and nothing else', () => {
  let endpoints;
  loader({ './baseApi': { baseApi: { injectEndpoints: options => {
    endpoints = options.endpoints({ mutation: config => config, query: config => config });
    return {};
  } } } })('store/api/driverDispatchApi.ts');
  const endpoint = endpoints.getDriverDemandZones;
  assert.deepEqual(endpoint.query(undefined), { url: '/driver-dispatch/demand-zones' });
  assert.deepEqual(endpoint.query({ latitude: -4.3257, longitude: 15.3154 }),
    { url: '/driver-dispatch/demand-zones', params: { latitude: -4.3257, longitude: 15.3154 } });
  assert.equal(endpoint.transformResponse(payload()).zones[0].id, 'z1');
  assert.equal(endpoint.transformResponse({}), null);
  assert.equal(endpoint.providesTags, undefined, 'ride events never trigger an extra read of a rate-limited route');
});

function positionFixture(delivery, fix) {
  const calls = [];
  const state = { delivery, fix, usable: true };
  const { readDemandZonesPosition } = loader({
    '@/features/home/refreshDriverPosition': { refreshDriverPosition: async (userId, signal, isCurrent) => {
      calls.push(['refresh', userId, typeof isCurrent]); return state.delivery; } },
    '@/services/currentLocationRequest': { requestCurrentLocation: async (nearby, signal, options) => {
      calls.push(['gps', nearby, options]);
      if (state.fix instanceof Error) throw state.fix;
      return state.fix; } },
    '@/services/nearbyDriverLocationPolicy': { isUsableNearbyDriverPosition: () => state.usable },
  })('features/demand-zones/demandZonesPosition.ts');
  return { calls, state, read: (signal = new AbortController().signal, isCurrent = () => true) => readDemandZonesPosition('driver', signal, isCurrent) };
}
const fix = { coords: { latitude: -4.325678, longitude: 15.315432, accuracy: 20 }, timestamp: Date.now() };

test('opening the screen reuses the existing position refresh once, then reads the device position without any prompt', async () => {
  const sent = positionFixture('sent', fix);
  assert.deepEqual(await sent.read(), { coordinates: { latitude: -4.3257, longitude: 15.3154 }, delivery: 'sent' });
  assert.deepEqual(sent.calls, [['refresh', 'driver', 'function'], ['gps', true, { maxAge: 60_000, requiredAccuracy: 250, fallback: false }]]);

  // Not delivered this time (three-minute interval, ride in progress): the coordinates still serve the distances.
  const retry = positionFixture('retry', fix);
  assert.deepEqual(await retry.read(), { coordinates: { latitude: -4.3257, longitude: 15.3154 }, delivery: 'retry' });
  assert.equal(retry.calls.filter(call => call[0] === 'refresh').length, 1, 'never repeated in a loop');

  for (const delivery of ['permission', 'disabled', 'gps', 'cancelled']) {
    const f = positionFixture(delivery, fix);
    assert.deepEqual(await f.read(), { coordinates: null, delivery });
    assert.deepEqual(f.calls.map(call => call[0]), ['refresh'], `${delivery}: the device position is not read`);
  }
});

test('an unusable, failed or outdated position read falls back to the position the server already knows', async () => {
  for (const patch of [{ fix: null }, { fix: new Error('gps') }, { usable: false }]) {
    const f = positionFixture('sent', fix); Object.assign(f.state, patch);
    assert.deepEqual(await f.read(), { coordinates: null, delivery: 'sent' });
  }
  const aborted = new AbortController(); aborted.abort();
  const f = positionFixture('sent', fix);
  assert.deepEqual(await f.read(aborted.signal), { coordinates: null, delivery: 'sent' });
  assert.deepEqual(f.calls.map(call => call[0]), ['refresh']);
  const stale = positionFixture('sent', fix);
  assert.deepEqual(await stale.read(undefined, () => false), { coordinates: null, delivery: 'sent' });
});

function hookFixture() {
  const hooks = hookHarness(), calls = [];
  const state = { online: true, user: { id: 'driver' }, logoutRequestId: null, version: 1, queries: [],
    position: { coordinates: { latitude: -4.3257, longitude: 15.3154 }, delivery: 'sent' },
    query: { currentData: undefined, data: undefined, isFetching: false, isError: false, error: undefined } };
  const { useDemandZones } = loader({ react: hooks.react,
    '@/hooks/useDisplayReads': { displayReadOptions: (enabled, pollingInterval) => ({ skip: !enabled, pollingInterval }) },
    '@/services/tokenSession': { getTokenSessionVersion: () => state.version },
    '@/store/hooks': { useAppSelector: select => select({ zwangaApi: { config: { online: state.online } },
      auth: { user: state.user, logoutRequestId: state.logoutRequestId } }) },
    '@/store/api/driverDispatchApi': { useGetDriverDemandZonesQuery: (position, options) => {
      state.queries.push({ position, ...options });
      return { ...state.query, refetch: async () => { calls.push('refetch'); } }; } },
    '@/features/demand-zones/demandZonesPosition': { readDemandZonesPosition: async userId => { calls.push(`locate:${userId}`); return state.position; } },
  })('hooks/demand-zones/useDemandZones.ts');
  const view = { active: true };
  const render = () => hooks.render(() => useDemandZones(view.active));
  return { hooks, calls, state, view, render, settle: async () => { await tick(); await tick(); return render(); } };
}

test('each visit locates once, waits for that position, then reads the zones with it once a minute', async () => {
  const f = hookFixture(); let api = f.render();
  assert.equal(f.state.queries.at(-1).skip, true, 'no read before the position attempt');
  assert.equal(api.loading, true);
  api = await f.settle(); f.render(); f.render();
  assert.deepEqual(f.calls, ['locate:driver'], 'renders and polls never send the position again');
  assert.deepEqual(f.state.queries.at(-1), { position: { latitude: -4.3257, longitude: 15.3154 }, skip: false, pollingInterval: 60_000 });
  assert.equal(api.positionTransmitted, true);
  f.state.query = { ...f.state.query, currentData: model.normalizeDemandZones(payload()), data: model.normalizeDemandZones(payload()) };
  api = f.render();
  assert.equal(api.data.zones.length, 1); assert.equal(api.loading, false); assert.equal(api.error, null);

  // Leaving and coming back is a new visit: one more position attempt, no more.
  f.view.active = false; api = f.render();
  assert.equal(f.state.queries.at(-1).skip, true); assert.equal(api.data, null);
  f.view.active = true; f.render(); await f.settle();
  assert.deepEqual(f.calls, ['locate:driver', 'locate:driver']);
  f.hooks.unmount();
});

test('without a device position the zones are requested without coordinates', async () => {
  const f = hookFixture(); f.state.position = { coordinates: null, delivery: 'permission' };
  f.render(); let api = await f.settle();
  assert.equal(f.state.queries.at(-1).position, undefined);
  assert.equal(f.state.queries.at(-1).skip, false);
  assert.equal(api.delivery, 'permission'); assert.equal(api.coordinates, null);
  f.state.query = { ...f.state.query, isError: true, error: { status: 400, data: { code: 'DRIVER_POSITION_REQUIRED' } } };
  api = f.render();
  assert.equal(api.positionRequired, true); assert.equal(api.loading, false);
  f.state.query = { ...f.state.query, error: { status: 500, data: {} } };
  api = f.render();
  assert.equal(api.positionRequired, false); assert.ok(api.error);
  f.hooks.unmount();

  const g = hookFixture(); g.state.position = { coordinates: { latitude: 1, longitude: 2 }, delivery: 'retry' };
  g.render(); api = await g.settle();
  assert.equal(api.positionTransmitted, false, 'device coordinates the server has not acknowledged');
  g.state.query = { ...g.state.query, currentData: null };
  api = g.render();
  assert.deepEqual([api.failed, api.loading, api.data], [true, false, null], 'an unreadable payload is a failure, not an endless loader');
  g.hooks.unmount();
});

test('a manual refresh sends at most one position attempt and one read, and is paced', async () => {
  const f = hookFixture(); f.render(); let api = await f.settle();
  f.state.query = { ...f.state.query, currentData: model.normalizeDemandZones(payload()), data: model.normalizeDemandZones(payload()) };
  api = f.render();
  await api.refresh();
  assert.deepEqual(f.calls, ['locate:driver', 'locate:driver', 'refetch'], 'same position: the zones are read again explicitly');
  api = f.render();
  await api.refresh(); await api.refresh();
  assert.deepEqual(f.calls, ['locate:driver', 'locate:driver', 'refetch'], 'repeated taps are ignored for a few seconds');
  f.hooks.unmount();

  const g = hookFixture(); g.render(); api = await g.settle();
  g.state.position = { coordinates: { latitude: -4.4, longitude: 15.2 }, delivery: 'retry' };
  await api.refresh();
  assert.deepEqual(g.calls, ['locate:driver', 'locate:driver'], 'a new position is a new request by itself: no second read');
  api = g.render();
  assert.deepEqual(g.state.queries.at(-1).position, { latitude: -4.4, longitude: 15.2 });
  g.hooks.unmount();
});

test('nothing is located or read offline, signed out, or while signing out', async () => {
  for (const patch of [{ online: false }, { user: null }, { logoutRequestId: 'logout' }]) {
    const f = hookFixture(); Object.assign(f.state, patch);
    f.render(); const api = await f.settle();
    assert.deepEqual(f.calls, [], JSON.stringify(patch));
    assert.equal(f.state.queries.at(-1).skip, true);
    await api.refresh();
    assert.deepEqual(f.calls, []);
    f.hooks.unmount();
  }
});
