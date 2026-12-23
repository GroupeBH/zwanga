import { normalizeDestinationChange, type BookingDestinationChange } from '@/features/destination-change/destinationChangeModel';
import { normalizeBookingWaiting, type BookingWaiting } from '@/features/ride-waiting/rideWaitingModel';

export type DriverRideAction = {
  waiting: BookingWaiting | null;
  destinationChange: BookingDestinationChange | null;
};
export type DriverRideActions = Record<string, DriverRideAction | undefined>;
export type RideActionScope = { tripId: string; bookingIds: string[] };

export function driverRideActionsPollMs(count: number, stopOpen: boolean) {
  return count < 2 ? 0 : stopOpen ? 15_000 : 30_000;
}

const object = (value: unknown) => value && typeof value === 'object'
  ? value as Record<string, unknown> : null;

/** Missing or malformed rows fall back to the individual booking reads. */
export function normalizeDriverRideActions(raw: unknown, scope: RideActionScope): DriverRideActions {
  const body = object(raw);
  if (body?.tripId !== scope.tripId || !Array.isArray(body.actions)) return {};
  const remaining = new Set(scope.bookingIds);
  const result: DriverRideActions = {};
  const receivedAt = Date.now();
  for (const row of body.actions) {
    const item = object(row);
    if (!item || typeof item.bookingId !== 'string' || !remaining.delete(item.bookingId)) continue;
    const value = object(item.waiting);
    const waiting = normalizeBookingWaiting(value, receivedAt);
    if (!value || !waiting || (value.stop !== null && !waiting.stop) ||
        (value.pickup !== null && !waiting.pickup)) continue;
    const change = normalizeDestinationChange(item.destinationChange);
    if (item.destinationChange !== null && (change?.bookingId !== item.bookingId ||
        change.tripId !== scope.tripId || change.status !== 'pending_driver')) continue;
    result[item.bookingId] = { waiting, destinationChange: change };
  }
  return result;
}
