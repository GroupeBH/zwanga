const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const { energyPolicy } = loader()('services/energyPolicy.ts');

test('adaptive display falls back to fast processing for missing/poor GPS and protects the 500m approach', () => {
  const { rideDisplayInterval: interval } = loader()('features/driver-navigation/rideDisplayEnergy.ts');
  const base = { energy: { thermal: 'critical', lowPower: true }, speed: 2, accuracy: 10, distanceToStop: 2000, movedMeters: 5 };
  assert.equal(interval(base), 4000);
  assert.equal(interval({ ...base, speed: 0, movedMeters: 0 }), 5000);
  for (const changed of [{ distanceToStop: 800 }, { distanceToStop: 500 }, { speed: 40, distanceToStop: 900 },
    { distanceToStop: null }, { speed: null }, { speed: -1 }, { accuracy: null }, { accuracy: 80 }]) {
    assert.equal(interval({ ...base, ...changed }), 2000);
  }
});

test('Home discovery slows/pauses automatic refresh under heat, keeps manual reads and disables everything on blur/offline', async () => {
  const hooks = hookHarness(), calls = [], refreshes = [];
  let thermal = 'nominal', online = true;
  const query = (args, options) => {
    calls.push(options);
    return { currentData: [], isFetching: false, isUninitialized: false, refetch: async () => { refreshes.push(1); return { data: [] }; } };
  };
  const { useHomeTripFeed } = loader({ react: hooks.react,
    'react-native': { Platform: { OS: 'ios' }, StyleSheet: { create: value => value } },
    'react-native-maps': { PROVIDER_GOOGLE: 'google' },
    '@/hooks/useEnergyPolicy': { useEnergyPolicy: () => energyPolicy({ thermal, lowPower: false }) },
    '@/services/tokenSession': { getTokenSessionVersion: () => 1 },
    '@/store/hooks': { useAppSelector: selector => selector({ zwangaApi: { config: { online } } }) },
    '@/store/api/tripApi': { useGetTripsByCoordinatesQuery: query, useGetTripsQuery: query },
  })('hooks/home/useHomeTripFeed.ts');
  const props = { isFocused: true, storedTrips: [], dispatch() {}, isDriver: false, lastKnownLocation: null };
  const render = () => hooks.render(() => useHomeTripFeed(props));
  render(); assert.equal(calls.at(-1).pollingInterval, 120000); assert.equal(calls.at(-1).refetchOnMountOrArgChange, 30);
  thermal = 'serious'; render(); assert.equal(calls.at(-1).pollingInterval, 480000);
  thermal = 'critical'; const feed = render(); assert.equal(calls.at(-1).pollingInterval, 0); assert.equal(calls.at(-1).skip, false);
  await feed.refetchTrips(); assert.equal(refreshes.length, 1);
  props.isFocused = false; await render().refetchTrips();
  assert.equal(calls.at(-1).skip, true); assert.equal(refreshes.length, 1);
  props.isFocused = true; online = false; render(); assert.equal(calls.at(-1).skip, true);
  online = true; thermal = 'nominal'; render(); assert.equal(calls.at(-1).pollingInterval, 120000);
  hooks.unmount();
});

test('Home camera coalesces warm updates, removes animations, cancels pending work on blur and restores normal mode', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 100_000 });
  const hooks = hookHarness(), calls = [];
  let thermal = 'serious';
  const { useHomeMapCamera } = loader({ react: hooks.react,
    'react-native': { Platform: { OS: 'ios' }, StyleSheet: { create: value => value } },
    'react-native-maps': { PROVIDER_GOOGLE: 'google' },
    '@/hooks/useEnergyPolicy': { useEnergyPolicy: () => energyPolicy({ thermal, lowPower: false }) },
  })('hooks/home/useHomeMapCamera.ts');
  const map = { current: { animateToRegion: (...args) => calls.push(args) } };
  let region = { latitude: -4.32, longitude: 15.3, latitudeDelta: 0.01, longitudeDelta: 0.01 };
  const render = enabled => hooks.render(() => useHomeMapCamera(map, enabled, region));
  render(true); assert.equal(calls.length, 1); assert.equal(calls[0][1], 0);
  for (let i = 0; i < 10; i++) { region = { ...region, longitude: region.longitude + 0.001 }; render(true); t.mock.timers.tick(1000); }
  assert.equal(calls.length, 1);
  t.mock.timers.tick(5000); assert.equal(calls.length, 2); assert.deepEqual(calls[1][0], region);
  region = { ...region, longitude: 15.4 }; render(true); render(false); t.mock.timers.tick(30_000);
  assert.equal(calls.length, 2);
  thermal = 'nominal'; render(true); assert.equal(calls.length, 3); assert.equal(calls[2][1], 420);
  hooks.unmount();
});
