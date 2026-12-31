// Local diagnostics only. No geocoding, GPS, map SDK, booking or network access.
// ZWANGA_AUDIT_STRICT=1 turns observed camera mismatches into test failures.
const test = require('node:test');
const assert = require('node:assert/strict');
const { Buffer } = require('node:buffer');
const { performance } = require('node:perf_hooks');
const React = require('react');
const { loader } = require('../../tests/helpers/loadTypeScript.cjs');
const { hookHarness } = require('../../tests/helpers/hookHarness.cjs');

const load = loader();
const geometry = load('utils/routes/routeGeometry.ts');
const { pickerRoute, suggestPickup, pickerDisplayRoute } = load('features/location-picker/locationPickerModel.ts');
const { MAX_DECODED_ROUTE_POINTS } = load('utils/routes/safePolyline.ts');
const strict = process.env.ZWANGA_AUDIT_STRICT === '1';
const road = count => Array.from({ length: count }, (_, i) => ({
  latitude: -4.32 + Math.sin(i * 0.009) * 0.006, longitude: 15.2 + i * 0.000025,
}));
const place = (point, offset = 0) => ({
  latitude: point.latitude + offset, longitude: point.longitude, title: 'Test', address: 'Avenue de test',
});
const report = values => console.log(JSON.stringify(values));
const round = n => Number(n.toFixed(3));
const northGap = (a, b) => round(Math.abs(a.latitude - b.latitude) * 111_195);
const flush = () => new Promise(resolve => setImmediate(resolve));

test('compute a suggested pickup on short and long roads, excluding map and address lookup', () => {
  for (const size of [200, 5000, MAX_DECODED_ROUTE_POINTS]) {
    const points = road(size);
    const origin = place(points[Math.floor(size / 2)], 0.0012);
    const times = [];
    let suggested;
    for (let i = 0; i < 110; i++) {
      const start = performance.now();
      suggested = suggestPickup(origin, pickerRoute(points, true));
      if (i >= 10) times.push(performance.now() - start);
    }
    assert.ok(geometry.findClosestPointOnRoute(suggested, points).distance < 0.000001);
    times.sort((a, b) => a - b);
    const display = pickerDisplayRoute(points, 400, true);
    report({ size, medianMs: round(times[49]), p95Ms: round(times[94]),
      displayPoints: display.length, rawJsonBytes: Buffer.byteLength(JSON.stringify(display)) });
  }
  assert.deepEqual(pickerRoute(road(MAX_DECODED_ROUTE_POINTS + 1), true), []);
});

function fixture(t, os, initialLocation, points) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const picker = hookHarness(), map = hookHarness();
  const selected = [], lookups = [], animations = [];
  let scans = 0;
  const reverse = args => {
    lookups.push(args);
    return { unwrap: async () => ({ formattedAddress: 'Avenue de test' }), abort() {} };
  };
  const { useLocationPicker } = loader({
    react: { ...React, ...picker.react },
    'react-native': { AppState: { currentState: 'active' }, Platform: { OS: os }, Keyboard: { dismiss() {} } },
    '@/store': { store: {} }, 'expo-location': { Accuracy: { Balanced: 3, High: 4 } },
    '@/utils/googleMapsPlaces': {},
    '@/store/api/googleMapsApi': { useGeocodeMutation: () => [null], useReverseGeocodeMutation: () => [reverse] },
    '@/utils/routes/routeGeometry': { ...geometry, findClosestPointOnRoute(...args) {
      scans++;
      return geometry.findClosestPointOnRoute(...args);
    } },
  })('hooks/location-picker/useLocationPicker.ts');
  const { LocationPickerMap } = loader({
    react: { ...React, ...map.react },
    'react-native': { Platform: { OS: os }, StyleSheet: { create: value => value, absoluteFillObject: {} },
      View: 'View', Text: 'Text', ActivityIndicator: 'Spinner', TouchableOpacity: 'Button' },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    'react-native-maps': { __esModule: true, default: 'Map', Polyline: 'Polyline', PROVIDER_GOOGLE: 'google' },
    '@/utils/reanimated': { __esModule: true, default: { View: 'AnimatedView' },
      useSharedValue: value => map.react.useRef({ value }).current, useAnimatedStyle: fn => fn(),
      withTiming: value => value, cancelAnimation() {} },
  })('components/location-picker/LocationPickerMap.tsx');
  const props = { initialLocation, routeCoordinates: points, routeStatus: points ? 'ready' : 'loading',
    pickupLimitMeters: 100, onSelect: value => selected.push(value), onClose() {} };
  const render = () => picker.render(() => useLocationPicker(props));
  const renderMap = value => {
    const tree = map.render(() => LocationPickerMap.type({
      enabled: props.routeStatus === 'ready', target: value.cameraTarget, route: value.route,
      restrictToRoute: false, preserveRouteGeometry: props.routeStatus === 'ready',
      onPanStart: value.startPanning, onSettle: value.settleMap, onPress: point => value.choose(point, true),
    }));
    return React.Children.toArray(tree.props.children).find(node => node.type === 'Map')?.props;
  };
  const ready = native => {
    native.ref.current = { animateToRegion: target => animations.push(target) };
    native.onLayout({ nativeEvent: { layout: { width: 350, height: 400 } } });
    native.onMapReady();
    return renderMap(render());
  };
  t.after(() => { map.unmount(); picker.unmount(); });
  return { props, render, renderMap, ready, selected, lookups, animations, scans: () => scans };
}

test('stable geometry, copied geometry and a burst of 30 map gestures', async t => {
  const points = road(5000);
  const app = fixture(t, 'android', place(points[2500], 0.0012), points);
  for (let i = 0; i < 120; i++) app.render();
  const stableScans = app.scans();
  assert.equal(stableScans, 1);
  for (let i = 0; i < 120; i++) {
    app.props.routeCoordinates = [...points];
    app.render();
  }
  const copiedScans = app.scans() - stableScans;
  for (let i = 0; i < 30; i++) {
    app.render().startPanning();
    app.render().settleMap(points[2500 + 10 * i]);
    app.render().confirm();
    t.mock.timers.tick(100);
  }
  assert.equal(app.selected.length, 0);
  t.mock.timers.tick(400);
  await flush();
  const value = app.render();
  value.confirm();
  value.confirm();
  assert.equal(app.lookups.length, 1);
  assert.equal(app.selected.length, 1);
  assert.equal(app.selected[0].longitude, points[2790].longitude);
  report({ stableScans, copiedScans, lookups: app.lookups.length, commits: app.selected.length });
});

for (const os of ['android', 'ios']) {
  test(os + ' simulated map, road already available and one larger adjustment', async t => {
    const points = road(200);
    const app = fixture(t, os, place(points[100], 0.0012), points);
    const value = app.render();
    const native = app.ready(app.renderMap(value));
    assert.equal(native.initialRegion.latitude, value.selection.latitude);
    assert.equal(native.initialRegion.longitude, value.selection.longitude);
    assert.equal(app.animations.length, 0);
    const region = { ...native.initialRegion, latitude: value.selection.latitude + 0.00015 };
    native.onPanDrag();
    native.onRegionChange(region);
    native.onRegionChangeComplete(region);
    app.render();
    t.mock.timers.tick(500);
    await flush();
    app.render().confirm();
    assert.equal(app.selected.length, 1);
    assert.equal(app.selected[0].latitude, region.latitude);
    assert.equal(app.selected[0].longitude, region.longitude);
  });

  test(os + ' simulated map, delayed road with no initial position', t => {
    const app = fixture(t, os, null);
    assert.equal(app.renderMap(app.render()), undefined);
    app.props.routeCoordinates = road(200);
    app.props.routeStatus = 'ready';
    app.renderMap(app.render());
    const next = app.render();
    const native = app.renderMap(next);
    const initialNorthGapM = northGap(native.initialRegion, next.selection);
    app.ready(native);
    const finalTarget = app.animations.at(-1) ?? native.initialRegion;
    report({ os, initialNorthGapM, corrections: app.animations.length,
      correctedNorthGapM: northGap(finalTarget, next.selection) });
    assert.equal(finalTarget.latitude, next.selection.latitude);
    assert.equal(finalTarget.longitude, next.selection.longitude);
    if (strict) {
      assert.equal(initialNorthGapM, 0, 'First map centre differs from the suggestion');
      assert.equal(native.initialRegion.longitude, next.selection.longitude);
    }
  });

  test(os + ' simulated successive fine adjustments near a pickup', async t => {
    const points = road(200);
    const app = fixture(t, os, place(points[100]), points);
    const native = app.ready(app.renderMap(app.render()));
    const origin = native.initialRegion;
    let region = origin;
    for (let i = 1; i <= 3; i++) {
      region = { ...origin, latitude: origin.latitude + 0.00005 * i };
      native.onPanDrag();
      native.onRegionChange(region);
      native.onRegionChangeComplete(region);
      app.render();
      t.mock.timers.tick(500);
      await flush();
    }
    app.render().confirm();
    assert.equal(app.selected.length, 1);
    const submittedNorthGapM = northGap(region, app.selected[0]);
    report({ os, submittedNorthGapM, lookups: app.lookups.length });
    if (strict) {
      assert.ok(submittedNorthGapM < 1, 'Submitted pickup differs from the last manual centre');
      assert.equal(app.selected[0].longitude, region.longitude);
    }
  });
}
