import React, { useEffect, useRef, useState } from 'react';
import type { EdgeInsets } from 'react-native-safe-area-context';
import { NavigationTripEndModal } from '@/features/driver-navigation/NavigationTripEndModal';
import { paidParticipants } from '@/features/driver-navigation/paidRequestCompletion';
import type { useDriverTripWorkspace } from '@/hooks/trip-detail/useDriverTripWorkspace';
import type { Booking } from '@/types';

/** OwnerTripDetails is keyed by account and trip. Opening a receipt from history must stay quiet. */
export function DriverTripEndRating({ workspace, insets }: {
  workspace: ReturnType<typeof useDriverTripWorkspace>;
  insets: EdgeInsets;
}) {
  const { trip, userId, bookings, isScreenActive, isOwner, router } = workspace.state;
  const active = Boolean(isScreenActive && isOwner && userId && trip?.driverId === userId);
  const observed = useRef(false);
  const nextScreen = useRef<'home' | 'rating' | null>(null);
  const [participants, setParticipants] = useState<Booking[] | null>(null);
  useEffect(() => {
    if (!active || !trip) {
      observed.current = false;
      nextScreen.current = null;
      setParticipants(null);
      return;
    }
    if (!workspace.ready || !bookings) return;
    if (trip.status !== 'completed') {
      observed.current = trip.status === 'ongoing';
      setParticipants(null);
      return;
    }
    // Trip and booking refreshes can finish in either order after a receipt.
    if (!observed.current) return;
    const paid = paidParticipants(trip.id, bookings);
    if (!paid.some(row => row.passengerId && row.passengerId !== userId)) return;
    observed.current = false;
    setParticipants(paid);
  }, [active, trip, userId, workspace.ready, bookings]);

  if (!active || trip?.status !== 'completed') return null;
  return <NavigationTripEndModal
    trip={trip} bookings={participants ?? undefined} driverId={userId} insets={insets}
    tripEndNotice={participants ? { tripId: trip.id, revenueSummaryUnavailable: true } : null}
    backgroundDisclosureVisible={false} securityModalVisible={false}
    dismissTripEndNotice={() => { nextScreen.current = 'home'; setParticipants(null); }}
    handleRatePassengersFromTripEnd={() => { nextScreen.current = 'rating'; setParticipants(null); }}
    onDismiss={() => {
      const target = nextScreen.current;
      nextScreen.current = null;
      if (target === 'rating') router.push(`/rate/${trip.id}`);
      if (target === 'home') router.replace('/(tabs)');
    }}
  />;
}
