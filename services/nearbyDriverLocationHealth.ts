import { getTokenSessionVersion } from './tokenSession';

type Health = {
  nativeStartedAt: number | null;
  lastFixAt: number | null;
  lastSentAt: number | null;
  lastSentFixAt: number | null;
  stationary?: boolean;
};
const empty = (): Health => ({ nativeStartedAt: null, lastFixAt: null, lastSentAt: null, lastSentFixAt: null });
let scope = '';
let health = empty();
const listeners = new Set<() => void>();

// Only timing and motion state, never coordinates or credentials.
export function getNearbyDriverLocationHealth(userId: string): Health {
  return scope === `${getTokenSessionVersion()}:${userId}` ? { ...health } : empty();
}

export function recordNearbyDriverHealth(userId: string, patch: Partial<Health>,
  version = getTokenSessionVersion()) {
  if (version !== getTokenSessionVersion()) return;
  const key = `${version}:${userId}`;
  if (scope !== key) { scope = key; health = empty(); }
  health = { ...health, ...patch };
  // Native fixes can arrive every second on iOS. Only notify UI on lifecycle
  // changes or acknowledged delivery, not on each position.
  if ('lastSentAt' in patch || 'nativeStartedAt' in patch) {
    for (const listener of listeners) listener();
  }
}

export function subscribeNearbyDriverHealth(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function needsNearbyDriverNativeRecovery(userId: string, now = Date.now(), distanceFiltered = false) {
  const state = getNearbyDriverLocationHealth(userId);
  if (state.nativeStartedAt === null) return false;
  const silence = now - Math.max(state.nativeStartedAt, state.lastFixAt ?? 0);
  // With the iOS 50 m filter, stationary drivers may have only foreground fixes.
  // Require fresh acknowledged evidence and keep a hard limit for a stuck task.
  const stationary = distanceFiltered && state.stationary && state.lastSentFixAt !== null &&
    state.lastSentFixAt >= state.nativeStartedAt && state.lastSentFixAt <= now &&
    now - state.lastSentFixAt <= 60_000;
  return silence >= (stationary ? 720_000 : 360_000);
}
