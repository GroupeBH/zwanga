const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

const point = { lat: -4.32, lng: 15.31, name: 'Départ test' };
const gps = { latitude: point.lat, longitude: point.lng };
const request = { id: 'client', departure: point, departureDateMax: '2030-01-01' };
const trip = id => ({ id, departure: point, driverId: 'conducteur-test', vehicleType: 'car' });
const trips = Array.from({ length: 14 }, (_, index) => trip(String(index)));

function setup(t, os = 'ios') {
  const h = hookHarness();
  t.after(() => h.unmount());
  const logs = [], opened = [];
  const reporter = { getCrashlytics: () => ({}), log: (_, message) => logs.push(message) };
  const load = loader({
    react: { ...React, ...h.react },
    'react-native': { View: 'View', Text: 'Text', StyleSheet: { create: s => s },
      Platform: { OS: os, select: options => options[os] } },
    'react-native-maps': { __esModule: true, default: 'Map', Marker: 'Marker', PROVIDER_GOOGLE: 'google' },
    'expo-constants': {}, 'expo-device': {}, '@react-native-firebase/crashlytics': reporter,
    '@/assets/images/map-markers/home-position-dot.png': 'dot',
    './homeMapAssets': { getTripMarkerImage: () => 'trip', getTripRequestMarkerImage: () => 'request' },
    '@/components/maps/RoutePointMarker': { RoutePointMarker: 'Marker' },
    './HomeUserLocationOverlay': { HomeUserLocationOverlay: 'Overlay' },
  });
  const { useHomeViewMode } = load('hooks/home/useHomeViewMode.ts');
  const { useHomeMapMarkers } = load('hooks/home/useHomeMapMarkers.ts');
  const { HomeMap } = load('components/home/HomeMap.tsx');
  const mapRef = { current: null };
  const render = (latestTrips, options = {}) => h.render(() => {
    const view = useHomeViewMode('test-account', true);
    const { homeMapMarkers, openHomeMapMarker } = useHomeMapMarkers({
      isDriver: view.isDriverView, shouldRenderHomeMap: true, latestTrips,
      availableDriverRequests: [request, request], openMapDriverProfile: (...args) => opened.push(args),
      openTripRequestDetail: id => opened.push(id), ...options,
    });
    const tree = HomeMap.type({ mapRef, shouldRenderHomeMap: true, liveUserCoordinate: gps,
      markers: homeMapMarkers, onMarkerPress: openHomeMapMarker, ...options });
    const map = React.Children.toArray(tree.props.children).find(child => child.type === 'Map');
    const pins = map ? React.Children.toArray(map.props.children) : [];
    return { ...view, map, pins, ids: pins.map(p => p.props.identifier) };
  });
  return { render, logs, reporter, opened };
}

test('iOS driver to passenger with delayed departures keeps the GPS annotation at index zero', t => {
  const { render, opened, logs } = setup(t);
  const before = render([]);
  assert.equal(before.map.props.provider, undefined);
  assert.deepEqual(before.ids, ['home-user-location', 'request:client']);
  before.pins[1].props.onCalloutPress();
  before.selectMode('passenger');
  assert.equal(logs.at(-1), '[HomeMap] passenger selected');
  assert.deepEqual(render([]).ids, ['home-user-location']);
  const after = render([{ ...trips[0], departure: { lat: NaN } }, trips[0], ...trips]);
  assert.equal(after.map.key, before.map.key);
  assert.equal(after.pins[0].key, before.pins[0].key);
  assert.deepEqual(after.ids, ['home-user-location', ...trips.slice(0, 10).map(item => 'trip:' + item.id)]);
  after.pins[1].props.onPress();
  assert.deepEqual(opened, ['client', ['conducteur-test', '0']]);
  const moved = { ...gps, latitude: gps.latitude + 0.001 };
  assert.deepEqual(render([...trips].reverse(), { liveUserCoordinate: moved }).pins[0].props.coordinate, moved);
  assert.deepEqual(logs, ['[HomeMap] driver rendered pins=1', '[HomeMap] passenger selected',
    '[HomeMap] passenger rendered pins=0', '[HomeMap] passenger rendered pins=10']);
});

test('repeated switches isolate delayed data, silent diagnostics and the ongoing ride', t => {
  const { render, reporter } = setup(t);
  reporter.log = () => { throw Error('native logging unavailable'); };
  for (let index = 0; index < 50; index++) {
    render([]).selectMode('passenger');
    const passenger = render(trips);
    assert.equal(passenger.ids.length, 11);
    assert.ok(passenger.ids.slice(1).every(id => id.startsWith('trip:')));
    passenger.selectMode('driver');
    assert.deepEqual(render(trips).ids, ['home-user-location', 'request:client']);
  }
  assert.deepEqual(render(trips, { enabled: false }).ids, ['home-user-location']);
  assert.deepEqual(render(trips, { shouldRenderHomeMap: false }).ids, []);
  assert.deepEqual(render(trips, { liveUserCoordinate: null }).ids, ['request:client']);
});

test('iOS cached departures can be replaced as GPS arrives and after a background round trip', t => {
  const { render, opened } = setup(t);
  const waitingForGps = { liveUserCoordinate: null };
  render([], waitingForGps).selectMode('passenger');
  const cached = render([trip('old'), trip('kept')], waitingForGps);
  assert.deepEqual(cached.ids, ['trip:old', 'trip:kept']);
  const fresh = render([trip('kept'), trip('new')]);
  assert.deepEqual(fresh.ids, ['trip:kept', 'home-user-location', 'trip:new']);
  assert.equal(fresh.pins[0].key, cached.pins[1].key);
  assert.equal(fresh.map.key, cached.map.key);
  assert.equal(render(trips, { shouldRenderHomeMap: false }).map, undefined);
  const back = render([trip('new')]);
  assert.deepEqual(back.ids, ['home-user-location', 'trip:new']);
  back.pins[1].props.onCalloutPress();
  assert.deepEqual(opened, [['conducteur-test', 'new']]);
});

test('iOS appends late GPS, preserves surviving pins and uses the latest props and actions', t => {
  const { render, opened } = setup(t);
  const waiting = { liveUserCoordinate: null };
  render([], waiting).selectMode('passenger');
  const cached = render([trip('a'), trip('b')], waiting);
  const withGps = render([trip('a'), trip('b')]);
  assert.deepEqual(withGps.ids, ['trip:a', 'trip:b', 'home-user-location']);
  assert.equal(withGps.pins[2].props.zIndex, 10);
  const moved = { ...trip('b'), driverId: 'updated', departure: { ...point, lat: -4.33, name: 'Nouveau départ' } };
  const feed = Object.freeze([trip('new'), moved, trip('a')]);
  const refreshed = render(feed);
  assert.deepEqual(refreshed.ids, ['trip:a', 'trip:b', 'home-user-location', 'trip:new']);
  assert.deepEqual(feed.map(item => item.id), ['new', 'b', 'a']);
  assert.equal(refreshed.pins[1].key, cached.pins[1].key);
  assert.equal(refreshed.pins[1].props.coordinate.latitude, moved.departure.lat);
  assert.match(refreshed.pins[1].props.title, /Nouveau départ/);
  refreshed.pins[1].props.onPress();
  assert.deepEqual(opened, [['updated', 'b']]);
  assert.deepEqual(render([trip('new'), moved], waiting).ids, ['trip:b', 'trip:new']);
  assert.deepEqual(render([trip('a'), trip('new')]).ids, ['trip:new', 'home-user-location', 'trip:a']);
});

test('iOS removes private pins immediately and appends replacements during pickup and trip changes', t => {
  const { render } = setup(t);
  const person = { name: 'Conducteur test' };
  const pickupModel = { driverPosition: gps, person };
  const driver = render([], { enabled: false, liveUserCoordinate: null, pickupModel });
  assert.deepEqual(driver.ids, ['home-request-driver']);
  const pickup = render([], { enabled: false, pickupModel: { ...pickupModel, pickupPosition: gps } });
  assert.deepEqual(pickup.ids, ['home-request-driver', 'home-user-location', 'home-request-pickup-point']);
  const course = render([], { enabled: false, acceptedDriverCourse: { trip: { arrival: point } } });
  assert.deepEqual(course.ids, ['home-user-location', 'home-accepted-course-arrival']);
  const both = render([], { enabled: false, acceptedDriverCourse: { trip: { arrival: point, departure: point } } });
  assert.deepEqual(both.ids, [...course.ids, 'home-accepted-course-departure']);
  assert.deepEqual(render([]).ids, ['home-user-location', 'request:client']);
});

test('all 1,024 iOS transitions with up to three trips and optional GPS only append new pins', t => {
  const { render } = setup(t);
  render([]).selectMode('passenger');
  const states = [];
  function collect(feed, remaining) {
    for (const liveUserCoordinate of [null, gps]) {
      const ids = feed.map(item => 'trip:' + item.id);
      if (liveUserCoordinate) ids.unshift('home-user-location');
      states.push({ feed, liveUserCoordinate, ids });
    }
    for (const item of remaining) collect([...feed, item], remaining.filter(other => other !== item));
  }
  collect([], trips.slice(0, 3));
  assert.equal(states.length, 32);
  const show = state => render(state.feed, { liveUserCoordinate: state.liveUserCoordinate });
  for (const before of states) {
    for (const after of states) {
      render([], { shouldRenderHomeMap: false });
      assert.deepEqual(show(before).ids, before.ids);
      const retained = before.ids.filter(id => after.ids.includes(id));
      const additions = after.ids.filter(id => !before.ids.includes(id));
      const result = show(after);
      assert.deepEqual(result.ids, [...retained, ...additions]);
      assert.equal(new Set(result.pins.map(pin => pin.key)).size, after.ids.length);
      assert.deepEqual(show(after).ids, result.ids);
    }
  }
});

test('Android keeps Google Maps and does not send Apple Maps diagnostics', t => {
  const { render, logs } = setup(t, 'android');
  render([]).selectMode('passenger');
  render([trip('cached')], { liveUserCoordinate: null });
  const passenger = render([trip('new'), trip('cached')]);
  assert.equal(passenger.map.props.provider, 'google');
  assert.deepEqual(passenger.ids, ['home-user-location', 'trip:new', 'trip:cached']);
  assert.deepEqual(logs, []);
});
