import type { ApproachState } from '@/features/notifications/passengerApproach';
import { getTokenSessionVersion } from './tokenSession';

// Shared across request detail, trip detail and guidance. No coordinates on disk.
const states = new Map<string, ApproachState>();
let session = getTokenSessionVersion();
// Authoritative boarding closes only the optional approach announcement.
// Never persist this hint or infer it from the driver's proximity.
let boarded: { id: string; tripId: string; version: number } | null = null;

export function updateApproachBoarding(id: string | null, tripId: string | null, pickedUp: boolean) {
  boarded = id && tripId && pickedUp ? { id, tripId, version: getTokenSessionVersion() } : null;
}

export function approachBoarded(id: string, tripId?: string | null) {
  return boarded?.id === id && boarded.version === getTokenSessionVersion() &&
    (!tripId || boarded.tripId === tripId);
}
export function passengerApproachState(key: string): ApproachState {
  if (session !== getTokenSessionVersion()) { states.clear(); session = getTokenSessionVersion(); }
  let state = states.get(key);
  if (!state) {
    state = {}; states.set(key, state);
    if (states.size > 50) states.delete(states.keys().next().value!);
  }
  return state;
}
