import { useDriverNavigationFoundation } from '../../hooks/driver-navigation/useDriverNavigationFoundation';
import { styles } from '../screen-styles/app/trip/navigate/detail/index';
import { Colors } from '@/constants/styles';
import { DriverInterruptionPrompt } from './DriverInterruptionPrompt';
import { DriverPendingBookingPrompt } from './DriverPendingBookingPrompt';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { Booking } from '@/types';

interface DriverNavigationPassengersBarProps {
  compact?: boolean;
  contactDisabled?: boolean;
  showContactShortcut?: boolean;
  onContact: (passengerId: string) => void;
  foundation: ReturnType<typeof useDriverNavigationFoundation>;
  passengerPresentation: { passengerStats: { totalPassengers: number; pendingPickups: number; pendingDropoffs: number; completedPickups: number; completedDropoffs: number; inVehicle: number; passengers: { name: string; pickedUp: boolean; droppedOff: boolean; id: string; }[]; }; fitVehicleAndPassengers: () => void; };
  bookingActions: { handleRejectPendingBooking: (booking: Booking) => Promise<void>; handleAcceptPendingBooking: (booking: Booking) => Promise<void>; handleRejectPassengerInterruption: (booking: Booking) => void; handleConfirmPassengerInterruption: (booking: Booking) => void; };
}

export function DriverNavigationPassengersBar({
  foundation,
  bookingActions,
  onContact,
  contactDisabled, showContactShortcut = true,
  compact: compactMode = false,
}: DriverNavigationPassengersBarProps) {
  const interruption = foundation.passengers.activePassengerInterruptionBooking;
  if (interruption) {
    const processing = foundation.mapState.processingBookingId === interruption.id;
    return <DriverInterruptionPrompt booking={interruption}
      queuedCount={foundation.passengers.pendingPassengerInterruptionQueueCount}
      busy={processing || foundation.data.isConfirmingPassengerInterruption || foundation.data.isRejectingPassengerInterruption}
      confirming={processing && foundation.data.isConfirmingPassengerInterruption}
      rejecting={processing && foundation.data.isRejectingPassengerInterruption}
      onConfirm={bookingActions.handleConfirmPassengerInterruption}
      onReject={bookingActions.handleRejectPassengerInterruption} />;
  }
  const pending = foundation.passengers.activePendingBooking;
  if (pending) {
    const processing = foundation.passengers.isProcessingPendingBooking;
    return <DriverPendingBookingPrompt booking={pending}
      queuedCount={foundation.passengers.pendingBookingQueueCount}
      pickupLabel={foundation.passengers.activePendingBookingPickupLabel}
      dropoffLabel={foundation.passengers.activePendingBookingDropoffLabel}
      tripPrice={foundation.data.trip?.price}
      busy={foundation.data.isAcceptingBooking || foundation.data.isRejectingBooking || processing}
      accepting={processing && foundation.data.isAcceptingBooking}
      rejecting={processing && foundation.data.isRejectingBooking}
      onAccept={bookingActions.handleAcceptPendingBooking}
      onContact={onContact}
      onReject={bookingActions.handleRejectPendingBooking} />;
  }
  const { waypoints, currentWaypointIndex } = foundation.mapState;
  const next = waypoints[currentWaypointIndex];
  const showNext = next && !next.completed;
  const allStopsCompleted = waypoints.every(point => point.completed);
  const nextLabel = next?.type === 'pickup' ? 'Allez chercher le passager' : 'Emmenez le passager à l’arrivée';
  if (compactMode && showNext && !foundation.passengers.activeDriverInterruptionRequest) {
    const pickup = next.type === 'pickup';
    const name = next.passenger.name || 'Passager';
    const passengerId = next.booking?.passengerId;
    // The step, who and where in one row; the call button sits beside the name it calls.
    return <View testID="driver-next-stop" style={compact.summary}>
      <TouchableOpacity style={compact.main} accessibilityRole="button"
        accessibilityLabel={`${nextLabel} : ${name}. ${next.address || 'Adresse à préciser'}. Voir les détails.`}
        accessibilityHint="Affiche l’adresse complète sans confirmer l’arrivée ni la prise en charge."
        onPress={() => {
          if (!foundation.data.isScreenActive) return;
          foundation.mapState.setActiveWaypoint(next);
          foundation.refs.waypointModalVisibleRef.current = true;
          foundation.mapState.setWaypointModalVisible(true);
        }}>
        <View style={[compact.badge, !pickup && compact.badgeDropoff]}>
          <Ionicons name={pickup ? 'person-add-outline' : 'flag-outline'} size={20} color={pickup ? Colors.primaryDark : Colors.successDark} />
        </View>
        <View style={compact.identity}>
          <Text style={[compact.step, !pickup && compact.stepDropoff]}>{pickup ? 'À récupérer' : 'À déposer'}</Text>
          <Text style={compact.compactName} numberOfLines={1}>{name}</Text>
          <Text style={compact.compactAddress} numberOfLines={2}>{next.address || 'Adresse à préciser'}</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={Colors.gray[500]} />
      </TouchableOpacity>
      {showContactShortcut && passengerId ? <TouchableOpacity style={[compact.call, contactDisabled && compact.callDisabled]} disabled={contactDisabled}
        accessibilityRole="button" accessibilityLabel={`Contacter ${name}`} accessibilityState={{ disabled: Boolean(contactDisabled) }}
        onPress={() => onContact(passengerId)}>
        <Ionicons name="call-outline" size={21} color={Colors.primaryDark} />
      </TouchableOpacity> : null}
    </View>;
  }
  return (
    <View style={compact.bar}>
      <View style={compact.row}>
        <Text style={compact.eyebrow} accessibilityRole="header">{showNext ? nextLabel
          : allStopsCompleted ? 'Allez à l’arrivée du trajet' : 'Vérifiez le prochain passager'}</Text>
      </View>
      {showNext ? <View style={compact.stop}>
        <Text style={compact.name}>{next.passenger.name || 'Passager'}</Text>
        <Text style={compact.address}>{next.address || 'Contactez le passager pour connaître le lieu.'}</Text>
      </View> : allStopsCompleted ? <Text style={compact.address}>
        {foundation.data.trip?.arrival?.address || foundation.data.trip?.arrival?.name || 'Suivez la carte jusqu’à l’arrivée.'}
      </Text> : <Text style={compact.address}>Ouvrez « Étapes ».</Text>}

      {foundation.passengers.activeDriverInterruptionRequest && (
        <View style={styles.driverInterruptionStatusCard}>
          <Ionicons name="hourglass-outline" size={19} color={Colors.warning} />
          <View style={styles.driverInterruptionStatusCopy}>
            <Text style={styles.driverInterruptionStatusTitle}>
              Arrêt demandé
            </Text>
            <Text style={styles.driverInterruptionStatusText}>
              Accords reçus · {foundation.passengers.activeDriverInterruptionConfirmedCount}/{foundation.passengers.activeDriverInterruptionRequiredCount}
            </Text>
          </View>
        </View>
      )}
    </View>
  );
}

const compact = StyleSheet.create({
  summary: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  main: { flex: 1, minWidth: 0, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10 },
  badge: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primary + '14' },
  badgeDropoff: { backgroundColor: Colors.success + '1A' },
  step: { color: Colors.primaryDark, fontSize: 12, lineHeight: 16, fontWeight: '700', letterSpacing: 0.3 },
  stepDropoff: { color: Colors.successDark },
  call: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: Colors.gray[200], backgroundColor: Colors.white },
  callDisabled: { opacity: 0.5 },
  identity: { flex: 1, minWidth: 0, gap: 2 },
  compactName: { color: Colors.gray[900], fontSize: 16, lineHeight: 21, fontWeight: '700' },
  compactAddress: { color: Colors.gray[600], fontSize: 13, lineHeight: 18 },
  bar: { gap: 4 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 8 },
  stop: { minWidth: 0, gap: 3 },
  eyebrow: { color: Colors.primaryDark, fontSize: 14, lineHeight: 20, fontWeight: '700', flexShrink: 1 },
  name: { color: Colors.gray[900], fontSize: 22, lineHeight: 27, fontWeight: '700' },
  address: { color: Colors.gray[700], fontSize: 16, lineHeight: 22 },
});
