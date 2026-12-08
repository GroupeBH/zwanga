import { energyPolicy, type EnergyState } from '@/services/energyPolicy';

/** Adapt display work, never native acquisition, delivery, boarding, arrival or voice. */
export function rideDisplayInterval({ energy, speed, accuracy, distanceToStop, movedMeters }: {
  energy: EnergyState; speed: number | null; accuracy: number | null;
  distanceToStop: number | null; movedMeters: number | null;
}) {
  // Unknown/poor GPS or missing itinerary stays conservative. Protect 500 m notices
  // with a larger buffer, including ten seconds of travel at the reported speed.
  if (speed === null || !Number.isFinite(speed) || speed < 0 ||
      accuracy === null || !Number.isFinite(accuracy) || accuracy < 0 || accuracy > 30 ||
      distanceToStop === null || !Number.isFinite(distanceToStop) ||
      distanceToStop <= Math.max(800, speed * 10 + 500)) return 2_000;
  if (speed <= 0.8 && movedMeters !== null && movedMeters < 3) return 5_000;
  return energyPolicy(energy).rideMapIntervalMs;
}
