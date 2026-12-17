// Local emulator diagnostics: no Redux writes, coordinates, identities or backend mutations.
// --sample=nearby|navigation explicitly requests one bounded native position read.
// --fresh excludes cached fixes; it never injects coordinates or changes OS settings.
const { inspect, evaluate } = require('./mobile-runtime-probe.cjs');

async function main() {
  const mode = process.argv.find(arg => arg.startsWith('--sample='))?.split('=')[1];
  const fresh = process.argv.includes('--fresh');
  if (mode && !['nearby', 'navigation'].includes(mode)) throw Error('Unknown sample profile');
  const runtime = await inspect();
  if (!runtime.development || !runtime.localApi) throw Error('Local development backend required');
  const key = '__zwangaCurrentLocationAudit' + Date.now();
  const state = await evaluate(`(() => { try {
    const modules = [...globalThis.__r.getModules().values()];
    const exportsOf = name => modules.find(m => m.verboseName === name)?.publicModule.exports;
    const state = exportsOf('store/index.ts')?.store.getState();
    const stored = state?.location?.lastKnownLocation;
    const fix = stored ? { ...stored, coords: { ...stored.coords, accuracy: stored.accuracy } } : null;
    const requestModule = exportsOf('services/currentLocationRequest.ts');
    const request = requestModule?.requestCurrentLocation;
    const location = modules.find(m => m.verboseName?.endsWith('expo-location/build/Location.js'))?.publicModule.exports;
    const rn = modules.find(m => m.verboseName?.endsWith('react-native/index.js'))?.publicModule.exports;
    const summarize = value => value ? { hasFix: true, ageMs: Date.now() - value.timestamp,
      accuracyMeters: value.coords?.accuracy ?? null,
      finiteCoordinates: Number.isFinite(value.coords?.latitude) && Number.isFinite(value.coords?.longitude) } : { hasFix: false };
    const controller = new AbortController();
    const entry = { controller, done: false, result: null }; globalThis[${JSON.stringify(key)}] = entry;
    const started = Date.now();
    const timer = setTimeout(() => controller.abort(), 20000);
    const cleanup = () => { clearTimeout(timer); controller.abort(); };
    void Promise.all([location?.getForegroundPermissionsAsync(), location?.hasServicesEnabledAsync(),
      location?.getLastKnownPositionAsync()]).then(([permission, enabled, cache]) => {
      const result = { foregroundGranted: permission?.granted, servicesEnabled: enabled,
        active: rn?.AppState?.currentState, storeFix: summarize(fix), nativeCache: summarize(cache), requestLoaded: !!request,
        balancedBudgetMs: requestModule?.BALANCED_POSITION_TIMEOUT_MS };
      if (${JSON.stringify(Boolean(mode))} && permission?.granted && enabled && rn?.AppState?.currentState === 'active' && request) {
        return request(${JSON.stringify(mode === 'nearby')}, controller.signal, ${JSON.stringify({ fallback: false, ...(fresh ? { maxAge: 0 } : {}) })}).then(fix => {
          result.sample = summarize(fix); result.elapsedMs = Date.now() - started; entry.result = result;
        });
      }
      entry.result = result;
    }).catch(error => { entry.result = { error: error?.name || 'Error' }; })
      .finally(() => { cleanup(); entry.done = true; });
    return { started: true };
  } catch (error) { return { probeError: String(error?.message).slice(0, 140) }; } })()`);
  if (!state?.started) throw Error(state?.probeError || 'Probe not started');
  try {
    const deadline = Date.now() + 23000;
    while (Date.now() < deadline) {
      const result = await evaluate(`(() => { const e = globalThis[${JSON.stringify(key)}]; return e ? { done: e.done, result: e.result } : null; })()`);
      if (result?.done) { console.log(JSON.stringify({ profile: mode || 'inspect', ...result.result })); return; }
      await new Promise(resolve => setTimeout(resolve, 300));
    }
    throw Error('Native diagnostic timed out');
  } finally {
    await evaluate(`(() => { globalThis[${JSON.stringify(key)}]?.controller.abort(); delete globalThis[${JSON.stringify(key)}]; })()`);
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
