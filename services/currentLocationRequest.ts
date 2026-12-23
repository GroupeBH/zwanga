import * as Location from 'expo-location';
import { isUsableLocationFix } from './locationFix';

export const CURRENT_POSITION_TIMEOUT_MS = 10_000;
export const CACHED_POSITION_TIMEOUT_MS = 2_000;
export const BALANCED_POSITION_TIMEOUT_MS = 3_000;
type PositionRead = {
  listeners: Set<(value: Location.LocationObject | null) => void>;
  settled: boolean;
  value: Location.LocationObject | null;
  onIdle?: () => void;
};
const pendingReads = new Map<string, PositionRead>();
// One orphaned native promise may outlive its cancelled/timed-out caller.
// Allow one recovery registration on a NEW read, never an automatic retry loop.
const startingWatches = new Map<string, number>();
const MAX_REGISTERING_PER_KEY = 2;
const freshKey = (accuracy: Location.Accuracy, requiredAccuracy: number) => `fresh:${accuracy}:${requiredAccuracy}`;

// Cached reads have no cancellation handle: share them until the native call settles.
function sharedRead(key: string, read: () => Promise<Location.LocationObject | null>) {
  const current = pendingReads.get(key);
  if (current) return current;
  const request: PositionRead = { listeners: new Set(), settled: false, value: null };
  pendingReads.set(key, request);
  const finish = (value: Location.LocationObject | null) => {
    request.settled = true;
    request.value = value;
    if (pendingReads.get(key) === request) pendingReads.delete(key);
    for (const listener of request.listeners) listener(value);
    request.listeners.clear();
  };
  void Promise.resolve().then(read).then(finish, () => finish(null));
  return request;
}

/** A short-lived, shared watch can be stopped even when GPS never produces a fix. */
function sharedFreshRead(accuracy: Location.Accuracy, requiredAccuracy: number): PositionRead {
  const key = freshKey(accuracy, requiredAccuracy);
  const current = pendingReads.get(key);
  if (current) return current;
  const starting = startingWatches.get(key) ?? 0;
  if (starting >= MAX_REGISTERING_PER_KEY) return { listeners: new Set(), settled: true, value: null };
  const request: PositionRead = { listeners: new Set(), settled: false, value: null };
  let subscription: Location.LocationSubscription | undefined;
  const remove = (watch: Location.LocationSubscription | undefined) => {
    try { watch?.remove(); } catch { /* native teardown must not reject a caller */ }
  };
  const finish = (value: Location.LocationObject | null) => {
    if (request.settled) return;
    request.settled = true;
    request.value = value;
    if (pendingReads.get(key) === request) pendingReads.delete(key);
    remove(subscription);
    for (const listener of request.listeners) listener(value);
    request.listeners.clear();
  };
  request.onIdle = () => finish(null);
  pendingReads.set(key, request);
  startingWatches.set(key, starting + 1);
  void Promise.resolve().then(async () => {
    if (request.settled) return;
    subscription = await Location.watchPositionAsync({
      accuracy, timeInterval: 1000, distanceInterval: 0, mayShowUserSettingsDialog: false,
    }, location => {
      if (isUsableLocationFix(location, 60_000, requiredAccuracy)) finish(location);
    }, () => finish(null));
    // The callback/timeout can run BEFORE the native subscription promise resolves.
    if (request.settled) remove(subscription);
  }).catch(() => finish(null)).finally(() => {
    const remaining = (startingWatches.get(key) ?? 1) - 1;
    if (remaining) startingWatches.set(key, remaining);
    else startingWatches.delete(key);
  });
  return request;
}

function boundedRead(request: PositionRead, ms: number, signal: AbortSignal) {
  return new Promise<Location.LocationObject | null>(resolve => {
    if (signal.aborted) {
      if (!request.listeners.size) request.onIdle?.();
      resolve(null); return;
    }
    if (request.settled) { resolve(request.value); return; }
    let done = false;
    const finish = (value: Location.LocationObject | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      request.listeners.delete(finish);
      if (!request.listeners.size && !request.settled) request.onIdle?.();
      resolve(value);
    };
    const cancel = () => finish(null);
    const timer = setTimeout(cancel, ms);
    signal.addEventListener('abort', cancel, { once: true });
    // Timed-out consumers are removed even if the native request never settles.
    request.listeners.add(finish);
  });
}

export async function requestCurrentLocation(nearby: boolean, signal: AbortSignal,
  options: { maxAge?: number; requiredAccuracy?: number; fallback?: boolean; allowHighAccuracyFallback?: boolean } = {}) {
  const cached = async (maxAge: number, requiredAccuracy: number) => {
    const location = await boundedRead(
      sharedRead(`cached:${maxAge}:${requiredAccuracy}`, () => Location.getLastKnownPositionAsync({ maxAge, requiredAccuracy })),
      CACHED_POSITION_TIMEOUT_MS, signal,
    );
    return isUsableLocationFix(location, maxAge, requiredAccuracy) ? location : null;
  };
  if (signal.aborted) return null;
  const recent = await cached(options.maxAge ?? 2 * 60_000, options.requiredAccuracy ?? (nearby ? 250 : 100));
  if (signal.aborted) return null;
  if (recent) return recent;
  const requiredAccuracy = options.requiredAccuracy ?? (nearby ? 250 : 100);
  const accuracy = nearby ? Location.Accuracy.Balanced : Location.Accuracy.High;
  let fresh = await boundedRead(sharedFreshRead(accuracy, requiredAccuracy),
    nearby ? BALANCED_POSITION_TIMEOUT_MS : CURRENT_POSITION_TIMEOUT_MS, signal);
  if (signal.aborted) return null;
  // Some devices/emulators have no network fix. Escalate once, never loop or keep high GPS running.
  // A hung native registration must settle before another watch can be started for this request.
  if (!fresh && nearby && options.allowHighAccuracyFallback !== false && !startingWatches.has(freshKey(accuracy, requiredAccuracy))) {
    fresh = await boundedRead(sharedFreshRead(Location.Accuracy.High, requiredAccuracy),
      CURRENT_POSITION_TIMEOUT_MS - BALANCED_POSITION_TIMEOUT_MS, signal);
  }
  if (signal.aborted) return null;
  if (fresh) return fresh;
  if (options.fallback === false) return null;
  return cached(15 * 60_000, 1000);
}
