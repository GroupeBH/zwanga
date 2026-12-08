import { useEffect, useMemo, useRef } from 'react';
import type { Booking } from '@/types';

/** Reconcile authoritative capacity after a decision made on another device. */
export function useTripDetailCapacityRefresh({ scope, tripId, enabled, bookings, refetchTrip }: {
  scope: string;
  tripId: string;
  enabled: boolean;
  bookings: Booking[] | undefined;
  refetchTrip: () => unknown;
}) {
  const signature = useMemo(() => bookings === undefined ? undefined : JSON.stringify(
    bookings.filter(booking => booking.tripId === tripId &&
      (booking.status === 'accepted' || booking.status === 'completed'))
      .map(booking => [booking.id, booking.numberOfSeats]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  ), [bookings, tripId]);
  const previous = useRef<{ scope: string; signature: string } | null>(null);
  useEffect(() => {
    if (!enabled || signature === undefined) return;
    const before = previous.current;
    previous.current = { scope, signature };
    // The initial detail read already loads the trip. Do not loop on list polling,
    // reordered rows, GPS updates, or a route/account change.
    if (before?.scope === scope && before.signature !== signature) {
      let active = true;
      void Promise.resolve().then(() => { if (active) return refetchTrip(); }).catch(() => {
        // Keep the existing view; the bounded trip polling will retry the read.
      });
      return () => { active = false; };
    }
  }, [enabled, signature, scope, refetchTrip]);
}
