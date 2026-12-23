import { AppState, NativeEventEmitter, NativeModules, Platform } from 'react-native';
import { DEFAULT_ENERGY_STATE, parseEnergyState, type EnergyState } from './energyPolicy';

let state: EnergyState = DEFAULT_ENERGY_STATE;
let revision = 0;
let stop: (() => void) | null = null;
const listeners = new Set<() => void>();
function nativeBridge() {
  try { return Platform?.OS === 'ios' ? NativeModules?.ZwangaEnergy : null; }
  catch { return null; /* An unavailable optional native module must not break navigation. */ }
}
export const getDeviceEnergy = () => state;
function publish(next: EnergyState | null) {
  // Preserve known restrictions. Only optional display/discovery work is reduced
  // when iOS cannot report temperature. Never invent a low-power or thermal event.
  next ??= { ...state, monitorUnavailable: true };
  if (next.thermal === state.thermal && next.lowPower === state.lowPower &&
      next.monitorUnavailable === state.monitorUnavailable) return;
  state = next;
  listeners.forEach(listener => listener());
}

/** Optional bridge: old binaries, Android and web remain usable without it. */
export function subscribeDeviceEnergy(listener: () => void) {
  listeners.add(listener);
  const bridge = stop ? null : nativeBridge();
  if (!stop && !bridge && Platform?.OS === 'ios') publish(null);
  if (bridge) {
    let alive = true;
    let readInFlight = false;
    let readTimer: ReturnType<typeof setTimeout> | undefined;
    let events: { remove(): void } | undefined;
    let activity: { remove(): void } | undefined;
    const cleanup = () => {
      alive = false; revision++;
      clearTimeout(readTimer);
      try { events?.remove(); } catch { /* Bridge may already be invalidated during reload. */ }
      activity?.remove();
    };
    stop = cleanup;
    const refresh = () => {
      if (!alive || readInFlight || AppState.currentState !== 'active') return;
      readInFlight = true;
      const requestRevision = ++revision;
      // No polling and no overlapping native calls, even if the bridge stalls.
      readTimer = setTimeout(() => {
        if (alive && revision === requestRevision) { revision++; publish(null); }
      }, 2_000);
      void Promise.resolve().then(() => bridge.getState()).then(value => {
        if (alive && revision === requestRevision) publish(parseEnergyState(value));
      }, () => { if (alive && revision === requestRevision) publish(null); })
        .finally(() => { clearTimeout(readTimer); readInFlight = false; });
    };
    try {
      events = new NativeEventEmitter(bridge).addListener('energyStateChanged', value => {
        const next = parseEnergyState(value);
        if (!alive || !next) return;
        revision++; publish(next);
      });
      activity = AppState.addEventListener('change', value => { if (value === 'active') refresh(); });
      refresh();
    } catch {
      cleanup(); stop = null; publish(null);
    }
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      stop?.(); stop = null;
      // A hidden screen must not briefly restore full animations on a hot device.
    }
  };
}
