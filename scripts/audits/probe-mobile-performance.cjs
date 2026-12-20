// node --test scripts/audits/probe-mobile-performance.cjs
// Diagnostic hors ligne. Les observations (dont les silences) ne sont pas des
// comportements à figer. Les assertions vérifient les témoins et la fin des simulations.
const test = require('node:test');
const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const { loader } = require('../../tests/helpers/loadTypeScript.cjs');
const { hookHarness } = require('../../tests/helpers/hookHarness.cjs');

const flush = () => new Promise(resolve => setImmediate(resolve));
const initialTime = Date.UTC(2026, 0, 1);
const activity = { isAppActive: () => true, subscribeAppActivity: () => () => {} };
const clock = t => t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: initialTime });
const report = (t, result) => t.diagnostic(JSON.stringify(result));

test('Navigation conducteur avec lecture tardive des droits en arrière-plan', async t => {
  clock(t);
  const hooks = hookHarness();
  t.after(() => hooks.unmount());
  let resolveRead;
  const delayedRead = new Promise(resolve => { resolveRead = resolve; });
  let reads = 0, subscriptions = 0, dialogs = 0;
  const { useDriverLocationTracking } = loader({
    react: hooks.react,
    'react-native': { AppState: { currentState: 'active' }, Platform: { OS: 'ios' } },
    '@/hooks/useAppIsActive': { useAppIsActive: () => true },
    '@/hooks/useEnergyPolicy': { useEnergyPolicy() {} },
    '@/services/appActivity': activity,
    'expo-location': {
      Accuracy: { High: 4 },
      getForegroundPermissionsAsync: async () => ({ status: 'granted' }),
      getBackgroundPermissionsAsync: () => { reads++; return delayedRead; },
      hasServicesEnabledAsync: async () => true,
    },
    '../../features/driver-navigation/driverLocationListener': { createDriverLocationListener: () => () => {} },
    '@/services/driverBackgroundLocationTask': { startDriverBackgroundLocationTracking: async () => true },
    '@/services/rideLocationBootstrap': {
      subscribeBootstrappedRideLocation() { subscriptions++; return { remove() {} }; },
    },
  })('hooks/driver-navigation/useDriverLocationTracking.ts');
  hooks.render(() => useDriverLocationTracking({
    data: { isFocused: true, isTripOngoing: true, tripId: 'audit', showDialog() { dialogs++; } },
    mapState: { isMountedRef: { current: true }, locationSubscription: { current: null } },
    refs: { isExitingRef: { current: false } },
    exitActions: {}, promptBackgroundDisclosure: async () => false, sendDriverLocationToTracking() {},
  }));
  await flush();
  assert.equal(reads, 1);
  t.mock.timers.tick(60_000);
  await flush();
  report(t, { elapsedMs: Date.now() - initialTime, subscriptions, dialogs });
  resolveRead({ status: 'granted' });
  await flush();
  report(t, { afterReply: { subscriptions, dialogs } });
  assert.equal(subscriptions, 1);
});

async function stream(t) {
  clock(t);
  const key = 'driver:audit';
  const received = [];
  const callbacks = new Set();
  let registrations = 0;
  const load = loader({
    './appActivity': activity,
    '@/utils/throttledWarning': { warnThrottled() {} },
    'expo-location': {
      getLastKnownPositionAsync: async () => null,
      watchPositionAsync: async (_, callback) => {
        registrations++;
        callbacks.add(callback);
        return { remove: () => callbacks.delete(callback) };
      },
    },
  });
  const { subscribeBootstrappedRideLocation } = load('services/rideLocationBootstrap.ts');
  const { publishNativeRideLocation } = load('services/rideLocationStream.ts');
  const sub = subscribeBootstrappedRideLocation(key, {}, sample => received.push(sample.timestamp));
  t.after(() => { sub.remove(); assert.equal(callbacks.size, 0); });
  await flush();
  assert.equal(callbacks.size, 1);
  const fix = (offset = 0) => ({
    timestamp: Date.now() + offset, coords: { latitude: -4.3, longitude: 15.3, accuracy: 8 },
  });
  return {
    received,
    stats: () => ({ registrations, watchers: callbacks.size, received: received.length }),
    fallback: offset => callbacks.forEach(callback => callback(fix(offset))),
    task: () => publishNativeRideLocation(key, fix()),
  };
}

test('Abonnement de secours enregistré mais muet, puis retour du GPS natif', async t => {
  const s = await stream(t);
  for (let i = 0; i < 60; i++) {
    t.mock.timers.tick(2000);
    await flush();
  }
  report(t, { elapsedMs: Date.now() - initialTime, ...s.stats() });
  s.task();
  report(t, { afterTask: s.stats() });
  assert.deepEqual(s.received, [Date.now()]);
});

test('Heure incohérente sur la première position de secours', async t => {
  const s = await stream(t);
  s.fallback(300_000);
  for (let i = 0; i < 60; i++) {
    t.mock.timers.tick(1000);
    s.task();
  }
  report(t, {
    futureDelivered: s.received.includes(initialTime + 300_000),
    currentDeliveredOutOf60: s.received.filter(timestamp => timestamp <= Date.now()).length,
  });
  t.mock.timers.tick(241_000);
  s.task();
  await flush();
  assert.equal(s.received.at(-1), Date.now());
});

test('Travail de projection sur 120 positions synthétiques avec et sans réutilisation de la route', t => {
  const { createRouteAnalysisCache } = loader()('utils/navigation/routeAnalysis.ts');
  const route = Array.from({ length: 5000 }, (_, i) => ({
    latitude: -4.3 + Math.sin(i / 100) / 1000, longitude: 15.3 + i / 100000,
  }));
  for (const copy of [false, true]) {
    const cache = createRouteAnalysisCache();
    for (let i = 0; i < 120; i++) {
      const result = cache.analyze(copy ? route.slice() : route, route[i * 8]);
      assert.ok(result && Number.isFinite(result.progress.distanceToEndMeters));
    }
    report(t, { copy, ...cache.getStats() });
  }
});

test('Géométrie restante, parcours conducteur et passager hors rendu natif', t => {
  const load = loader({ 'react-native': { Platform: { OS: 'ios' } } });
  const { getSafePolylineCoordinates } = load('features/driver-navigation/navigationMap.ts');
  const { trimPolylineFromCurrentPosition } = load('utils/navigation/routeProgress.ts');
  const { createPassengerRouteAnalysis } = load('utils/navigation/passengerRouteAnalysis.ts');
  // Aperçus passager iOS, conducteur, passager Android, puis stress hors écran.
  for (const count of [180, 200, 250, 5000]) {
    const route = Array.from({ length: count }, (_, i) => ({
      latitude: -4.3 + Math.sin(i / 100) / 1000, longitude: 15.2 + i / 25000,
    }));
    const end = route.at(-1);
    const cache = createPassengerRouteAnalysis();
    const positions = Array.from({ length: 60 }, (_, i) => route[i * 2]);
    // Branche d'affichage hors approche immédiate d'une étape.
    const driver = point => trimPolylineFromCurrentPosition(point, getSafePolylineCoordinates(route), end);
    const passenger = point => cache.remaining(route, point, end);
    for (const point of positions.slice(0, 10)) {
      driver(point);
      passenger(point);
    }
    const distances = [];
    for (const [role, project] of Object.entries({ driver, passenger })) {
      let totalPoints = 0;
      const start = performance.now();
      for (const [i, point] of positions.entries()) {
        const result = project(point);
        assert.ok(result.isRouteUsable);
        if (role === 'driver') {
          totalPoints += getSafePolylineCoordinates(result.remainingCoordinates).length;
          distances.push(result.distanceMeters);
        } else {
          totalPoints += result.remainingCoordinates.length;
          assert.ok(Math.abs(result.distanceMeters - distances[i]) < 0.01);
        }
      }
      report(t, { role, count, positions: positions.length, totalPoints,
        elapsedMsNode: Number((performance.now() - start).toFixed(2)) });
    }
  }
});

test('Fiche catalogue avec réponses partielles, sans mutation ni paiement', t => {
  const prices = {
    plans: [{ id: 'weekly', count: 4, period: 'week' }], cashTotalMinor: '80000', cashSavingMinor: '20000',
    creditTotalMinor: '100000', depositMinor: '0',
  };
  const product = {
    id: 'audit', name: 'Test', kind: 'phone', description: 'Test', prices,
    categoryId: 'audit', revision: 1, currency: 'CDF',
    details: { requiredEvidence: [], vehicleTypes: [], processingDays: 1 },
  };
  const scenarios = {
    control: product,
    missingPrices: { ...product, prices: undefined },
    missingPlans: { ...product, prices: { ...prices, plans: undefined } },
    missingEvidence: { ...product, details: { ...product.details, requiredEvidence: undefined } },
    unexpectedEvidence: { ...product, details: { ...product.details, requiredEvidence: [null] } },
  };
  for (const [scenario, currentData] of Object.entries(scenarios)) {
    const hooks = hookHarness();
    const mutation = () => [() => assert.fail('Mutation inattendue'), { isLoading: false }];
    const { CommerceProductScreen } = loader({
      react: hooks.react,
      'react-native': { Text: 'Text', TextInput: 'Input', TouchableOpacity: 'Press', View: 'View' },
      'expo-image-picker': {}, 'expo-router': { router: {} },
      './ServiceLayout': { ServiceLayout: 'Layout', ServiceButton: 'Button', s: {} },
      './model': { proError: () => 'Indisponible' },
      '@/hooks/useAppIsActive': { useScreenIsActive: () => true },
      '@/hooks/useDisplayReads': { useDisplayReadsEnabled: () => true, displayReadOptions: () => ({}) },
      '@/hooks/wallet/useWalletScreenScope': { useWalletScreenScope: () => () => () => true },
      '@/store/hooks': { useAppSelector: () => ({ id: 'audit' }) },
      '@/store/selectors': {},
      '@/store/api/vehicleApi': { useGetVehiclesQuery: () => ({}) },
      '@/store/api/proServicesApi': { useGetMyProCasesQuery: () => ({}) },
      '@/store/api/commerceApi': {
        useCommerceProductQuery: () => ({ currentData }),
        useCommerceQuoteQuery: () => ({ isFetching: true }),
        useCommerceApplyMutation: mutation, useCommerceUploadMutation: mutation,
      },
    })('features/pro-services/CommerceProductScreen.tsx');
    try {
      assert.ok(hooks.render(() => CommerceProductScreen({ id: 'audit' })));
      report(t, { scenario, rendered: true });
    } catch (error) {
      if (scenario === 'control' || !(error instanceof TypeError)) throw error;
      report(t, { scenario, rendered: false, error: error.message });
    } finally { hooks.unmount(); }
  }
});
