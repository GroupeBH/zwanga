import React, { useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/styles';
import { isPendingTripInterruption } from '@/utils/tripInterruption';
import { hasPassengerBoarded, hasPassengerDroppedOff } from '@/features/manage-trip/manageTripModel';
import type { useDriverTripWorkspace } from '@/hooks/trip-detail/useDriverTripWorkspace';
import { TripDriverWithdrawal } from '@/features/request-detail/WithdrawRequestDriverButton';
import { driverTripStyles as s } from './DriverTripWorkspace.styles';
import { ConflictRequestReturnButton } from '@/features/request-detail/ConflictRequestReturnButton';

export function DriverTripActionsBar({ workspace: w, bottomInset, goHome }: {
  workspace: ReturnType<typeof useDriverTripWorkspace>; bottomInset: number; goHome: () => void;
}) {
  const [withdrawing, setWithdrawing] = useState(false);
  const trip = w.state.trip;
  if (!trip) return null;
  const busy = w.busy || withdrawing;
  const active = w.state.isScreenActive && w.state.isOwner;
  // Keep the existing management policy: only the server asks for reprogramming.
  const upcoming = trip.status === 'upcoming' && !trip.canReprogram;
  const reviewing = w.state.reviewCancellation && upcoming;
  const ongoing = trip.status === 'ongoing';
  const primary = trip.canReprogram ? { label: 'Reprogrammer le trajet', icon: 'calendar-outline' as const, press: w.actions.handleOpenTripEdit }
    : upcoming && w.returnToRequest ? { label: 'Modifier le trajet', icon: 'create-outline' as const, press: w.actions.handleOpenTripEdit }
    : upcoming ? { label: w.isStartingTrip ? 'Démarrage…' : trip.startedAt ? 'Reprendre le trajet' : 'Démarrer le trajet',
      icon: 'play' as const, press: w.actions.handleStartTrip }
    : ongoing ? { label: 'Reprendre la navigation', icon: 'navigate' as const, press: w.actions.handleOpenNavigation }
    : trip.status === 'completed' && w.state.pendingRatingIds.length ? { label: 'Évaluer les passagers', icon: 'star-outline' as const,
      press: () => w.state.router.push(`/rate/${trip.id}`) } : null;
  const primaryDisabled = busy || !active || (upcoming && !w.ready && !trip.canReprogram);
  if (!primary && (trip.status === 'completed' || !trip.tripRequestId) && !w.returnToRequest) return null;
  return <View testID="driver-trip-actions" style={[s.footer, { paddingBottom: Math.max(bottomInset, 8) }]}>
    {reviewing && <Text style={{ color: Colors.gray[700], textAlign: 'center', fontSize: 13 }}>
      Vérifiez ce trajet. La nouvelle demande peut encore expirer.
    </Text>}
    {primary && !reviewing && <TouchableOpacity style={[s.primary, primaryDisabled && s.disabled]} accessibilityRole="button"
      accessibilityLabel={primary.label} disabled={primaryDisabled} onPress={primary.press}>
      {w.isStartingTrip ? <ActivityIndicator color={Colors.white} /> : <Ionicons name={primary.icon} size={19} color={Colors.white} />}
      <Text style={s.primaryText}>{primary.label}</Text>
    </TouchableOpacity>}
    {ongoing && !isPendingTripInterruption(trip.interruptionRequest?.status) && w.state.bookings?.some(row =>
      row.status === 'accepted' && hasPassengerBoarded(row) && !hasPassengerDroppedOff(row)) &&
      <TouchableOpacity accessibilityRole="button" style={[s.close, (!w.ready || busy) && s.disabled]}
        disabled={!active || !w.ready || busy} onPress={() => void w.actions.handlePauseTrip('emergency')}>
        <Text style={[s.link, { color: Colors.dangerDark }]}>Arrêt d’urgence</Text>
      </TouchableOpacity>}
    {trip.tripRequestId && <TripDriverWithdrawal trip={trip} bookings={w.state.bookings}
      active={active && w.ready && !busy} onWithdrawn={w.returnToRequest ?? goHome} onPendingChange={setWithdrawing} />}
    {w.returnToRequest && upcoming && !trip.tripRequestId && <TouchableOpacity style={[s.close, (!w.ready || busy) && s.disabled]}
      accessibilityRole="button" accessibilityHint="Une confirmation sera demandée" disabled={!active || !w.ready || busy}
      onPress={w.actions.handleCancelTrip}>
      <Text style={[s.link, { color: Colors.danger }]}>Annuler ce trajet</Text>
    </TouchableOpacity>}
    <ConflictRequestReturnButton onPress={w.returnToRequest} disabled={busy || !active} />
  </View>;
}
