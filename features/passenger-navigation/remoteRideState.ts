import type { Booking, Trip } from '@/types';
import { passengerRideStage } from './passengerRideProgress';

// Same maximum age as the server's private booking projection.
export const DRIVER_FIX_TTL = 120_000;
export function recentDriverFix(timestamp: number | undefined | null, now: number) {
  return typeof timestamp === 'number' && Number.isFinite(timestamp) &&
    timestamp <= now + 5_000 && now - timestamp < DRIVER_FIX_TTL;
}

export function remoteRideState(booking: Booking, trip: Trip, viewerId?: string) {
  const stage = passengerRideStage(booking);
  const owner = !!viewerId && !!booking.isGuestRide && viewerId === booking.passengerId && trip.id === booking.tripId;
  const ended = stage === 'dropoff' || booking.droppedOffConfirmedByPassenger ||
    booking.status === 'completed' || trip.status === 'completed';
  const accepted = owner && booking.status === 'accepted' && !ended;
  const live = accepted && trip.status === 'ongoing';
  const onboard = stage === 'pickup';
  const interruption = booking.tripInterruptionRequest ?? trip.interruptionRequest;
  const pause = accepted && onboard && (interruption?.status === 'confirmed' || interruption?.status === 'pending')
    ? interruption.status : null;
  const status = !owner ? 'Suivi indisponible'
    : stage === 'dropoff' ? 'Arrivée confirmée'
    : ended ? 'Suivi terminé'
    : booking.status === 'pending' ? 'En attente de confirmation'
    : !accepted ? 'Suivi indisponible'
    : pause === 'confirmed' ? 'Trajet en pause'
    : pause === 'pending' ? 'Arrêt demandé'
    : !live ? 'Départ prévu'
    : onboard ? 'Invité à bord'
    : booking.driverPickupArrivedAt ? 'Conducteur au départ' : 'En route vers le départ';
  return { live, owner, ended, status, onboard, pause };
}
