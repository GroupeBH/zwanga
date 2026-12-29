import { useManageTripState } from '../../hooks/manage-trip/useManageTripState';
import { styles } from '../screen-styles/app/trip/manage/detail/index';
import { Colors } from '@/constants/styles';
import { isPendingTripInterruption } from '@/utils/tripInterruption';
import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { TripDriverWithdrawal } from '@/features/request-detail/WithdrawRequestDriverButton';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';

interface ManageTripActionsFooterProps {
  state: ReturnType<typeof useManageTripState>;
  actions: { handleOpenNavigation: () => void; handleStartTrip: () => Promise<void>; handleOpenTripEdit: () => void; handleCancelTrip: () => void; handlePauseTrip: () => Promise<void>; };
  canCompleteTrip: boolean;
}

export function ManageTripActionsFooter({
  state,
  actions,
  canCompleteTrip,
}: ManageTripActionsFooterProps) {
  const [withdrawing, setWithdrawing] = useState(false);
  const trip = state.trip;
  if (!trip || (trip.status === 'completed' && !trip.canReprogram && !state.pendingRatingIds.length)) return null;
  const interruptionPending = isPendingTripInterruption(trip.interruptionRequest?.status);
  return (
    <View style={[styles.stickyFooter, { paddingBottom: Math.max(state.insets.bottom, 16) + 16 }]}>
      {trip.canReprogram && (
        <TouchableOpacity style={[styles.primaryButton, styles.footerFullWidthButton]} onPress={actions.handleOpenTripEdit}>
          <Ionicons name="calendar-outline" size={20} color={Colors.white} />
          <Text style={styles.primaryButtonText}>Reprogrammer</Text>
        </TouchableOpacity>
      )}
      {trip.status === 'upcoming' && !trip.canReprogram && (
        <>
          <View style={styles.upcomingActionsRow}>
            <TouchableOpacity
              style={[styles.primaryButton, styles.startTripButton, styles.footerPrimaryAction]}
              onPress={actions.handleStartTrip}
              disabled={state.isStartingTrip || withdrawing}
              activeOpacity={0.8}
            >
              {state.isStartingTrip ? (
                <ActivityIndicator color={Colors.white} />
              ) : (
                <>
                  <Ionicons name="play" size={20} color={Colors.white} />
                  <Text style={styles.primaryButtonText}>Démarrer</Text>
                </>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.footerSecondaryAction, styles.editTripFooterButton]}
              onPress={actions.handleOpenTripEdit}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Modifier le trajet"
            >
              <Ionicons name="create-outline" size={20} color={Colors.primary} />
              <Text style={styles.footerSecondaryActionText} numberOfLines={1}>Modifier</Text>
            </TouchableOpacity>
          </View>
          {!trip.tripRequestId && (
            <TouchableOpacity
              style={[styles.secondaryButton, styles.footerFullWidthButton, styles.cancelTripFooterButton]}
              onPress={actions.handleCancelTrip}
              disabled={state.isUpdatingTripStatus}
              activeOpacity={0.8}
            >
              {state.isUpdatingTripStatus ? (
                <ActivityIndicator color={Colors.danger} />
              ) : (
                <Text style={[styles.secondaryButtonText, { color: Colors.danger }]}>Annuler</Text>
              )}
            </TouchableOpacity>
          )}
        </>
      )}

      {canCompleteTrip && (
        <View style={[styles.primaryButton, styles.completeTripButton, styles.footerFullWidthButton]}>
          <Ionicons name="checkmark-done" size={20} color={Colors.white} />
          <Text style={styles.primaryButtonText}>Finalisation automatique</Text>
        </View>
      )}

      {trip.status === 'ongoing' && !canCompleteTrip && (
        <View style={styles.ongoingActionsRow}>
          <TouchableOpacity
            style={[styles.primaryButton, styles.navigationButton, styles.footerPrimaryAction]}
            onPress={actions.handleOpenNavigation}
            activeOpacity={0.8}
          >
            <Ionicons name="navigate" size={20} color={Colors.white} />
            <Text style={styles.primaryButtonText} numberOfLines={1}>Navigation</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.footerSecondaryAction, styles.editTripFooterButton]}
            onPress={actions.handleOpenTripEdit}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Modifier le trajet"
          >
            <Ionicons name="create-outline" size={20} color={Colors.primary} />
            <Text style={styles.footerSecondaryActionText} numberOfLines={1}>Modifier</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.footerSecondaryAction, styles.pauseTripFooterButton]}
            onPress={() => void actions.handlePauseTrip()}
            disabled={!state.bookings || state.bookingsFetching || state.bookingsOffline || state.isPausingTrip || state.isRequestingDriverInterruption || interruptionPending}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={interruptionPending ? 'Interruption en attente de confirmation' : 'Interrompre le trajet'}
          >
            {state.isPausingTrip || state.isRequestingDriverInterruption ? (
              <ActivityIndicator color={Colors.warning} />
            ) : (
              <>
                <Ionicons name={interruptionPending ? 'hourglass-outline' : 'pause'} size={20} color={Colors.warning} />
                <Text style={[styles.footerSecondaryActionText, styles.pauseTripFooterButtonText]} numberOfLines={1}>
                  {interruptionPending ? 'En attente' : 'Pause'}
                </Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      )}

      {trip.status === 'completed' && !trip.canReprogram && (
        <TouchableOpacity
          style={[styles.primaryButton, styles.footerFullWidthButton, { backgroundColor: Colors.secondary }]}
          onPress={() => state.router.push(`/rate/${trip.id}`)}
          activeOpacity={0.8}
        >
          <Ionicons name="star" size={20} color={Colors.white} />
          <Text style={styles.primaryButtonText}>Évaluer les passagers</Text>
        </TouchableOpacity>
      )}
      {trip.tripRequestId && <TripDriverWithdrawal trip={trip} bookings={state.bookings}
        active={state.isScreenActive && !state.isStartingTrip && !state.isUpdatingTripStatus && !state.isPausingTrip && !state.isCancellingBooking}
        onWithdrawn={state.goHome} onPendingChange={setWithdrawing} />}
    </View>
  );
}
