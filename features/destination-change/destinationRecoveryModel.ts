import type { LocationObject } from 'expo-location';
import type { Href } from 'expo-router';
import { getTripRequestCreateHref } from '@/utils/requestNavigation';

export type RecoveryMode = 'driver_stop' | 'passenger_exit';
export interface DestinationRecoveryState {
  changeId: string; bookingId: string; recoveryId: string | null; mode: RecoveryMode | null;
  replacementRequestId: string | null; canSearch: boolean; exited: boolean; amountDue: number;
  stopStatus?: 'pending' | 'confirmed' | 'rejected' | 'cancelled' | 'completed' | null;
  destination: string; destinationReference: string | null;
  destinationCoordinates: { latitude: number; longitude: number }; seats: number;
}
export function freshRecoveryPosition(location: LocationObject | null, now = Date.now()) {
  if (!location || !Number.isFinite(location.timestamp) || now - location.timestamp > 60_000 || location.timestamp > now + 10_000 ||
    !Number.isFinite(location.coords.latitude) || Math.abs(location.coords.latitude) > 90 ||
    !Number.isFinite(location.coords.longitude) || Math.abs(location.coords.longitude) > 180 ||
    (location.coords.accuracy !== null && (!Number.isFinite(location.coords.accuracy) || location.coords.accuracy > 100))) {
    throw new Error('Activez la localisation et actualisez votre position pour continuer.');
  }
  return { coordinates: { latitude: location.coords.latitude, longitude: location.coords.longitude },
    observedAt: new Date(location.timestamp).toISOString() };
}
export function recoveryRequestHref(state: DestinationRecoveryState, position: ReturnType<typeof freshRecoveryPosition>): Href {
  if (!state.canSearch || !state.recoveryId) throw new Error('Votre sortie doit être enregistrée avant la nouvelle recherche.');
  return getTripRequestCreateHref({ destinationRecoveryId: state.recoveryId, entry: 'home', seats: state.seats,
    departureLocation: { ...position.coordinates, title: 'Ma position actuelle', address: 'Ma position actuelle' },
    arrivalLocation: { ...state.destinationCoordinates, title: state.destination, address: state.destination },
    arrivalReference: state.destinationReference ?? undefined });
}
