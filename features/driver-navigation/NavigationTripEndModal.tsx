import { NavigationTripRevenueSummary } from './NavigationTripRevenueSummary';
import { paidParticipants, pendingCashReceipt } from './paidRequestCompletion';
import { RideRatingPrompt } from '@/features/rating/RideRatingPrompt';
import { ConfirmCashReceipt } from '@/features/driver-payments/ConfirmCashReceipt';
import { TripEndNotice } from './navigationModel';
import { styles } from '../screen-styles/app/trip/navigate/detail/index';
import { Spacing } from '@/constants/styles';
import type { Booking, Trip } from '@/types';
import React from 'react';
import { RideModal as Modal } from '@/features/navigation/RideModal';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import type { EdgeInsets } from 'react-native-safe-area-context';
import { RideInformationAutoDismiss } from '@/features/navigation/RideInformationAutoDismiss';

interface NavigationTripEndModalProps {
  tripEndNotice: TripEndNotice | null;
  backgroundDisclosureVisible: boolean;
  securityModalVisible: boolean;
  dismissTripEndNotice: () => void;
  onDismiss?: () => void;
  insets: EdgeInsets;
  trip: Trip | undefined;
  driverId?: string;
  bookings?: Booking[];
  handleRatePassengersFromTripEnd: () => void;
}

export function NavigationTripEndModal({
  tripEndNotice,
  backgroundDisclosureVisible,
  securityModalVisible,
  dismissTripEndNotice,
  onDismiss,
  insets,
  trip,
  driverId,
  bookings,
  handleRatePassengersFromTripEnd,
}: NavigationTripEndModalProps) {
  const tripId = tripEndNotice?.tripId;
  const owned = Boolean(tripId && tripId === trip?.id && driverId && driverId === trip?.driverId);
  const cash = owned && tripId && pendingCashReceipt(tripId, bookings);
  const paid = owned && bookings && tripId ? paidParticipants(tripId, bookings) : [];
  const passengers = Array.from(new Map(paid.filter(row => row.passengerId && row.passengerId !== driverId)
    .map(row => [row.passengerId, { id: row.passengerId, name: row.passengerName || 'Passager' }])).values());
  const revenue = tripEndNotice?.revenueSummary
    ? <NavigationTripRevenueSummary summary={tripEndNotice.revenueSummary} />
    : <Text style={styles.tripRevenueHint}>{tripEndNotice?.revenueSummaryUnavailable
      ? 'Consultez vos gains dans l’espace conducteur.' : 'Calcul du gain…'}</Text>;
  return (
    <Modal
      inApp
      visible={
        Boolean(tripEndNotice) &&
        !backgroundDisclosureVisible &&
        !securityModalVisible
      }
      transparent
      animationType="slide"
      onRequestClose={dismissTripEndNotice}
      onDismiss={onDismiss}
    >
      <View style={styles.waypointModalOverlay}>
        <View style={[styles.waypointModalContent, {
          maxHeight: '90%',
          // Keep the last row above the gesture area, including Android devices
          // reporting a zero bottom inset with a separate navigation bar.
          paddingBottom: Math.max(insets.bottom, Spacing.xl) + Spacing.xl,
        }]}>
          <View style={styles.waypointModalHandle} />
          {cash ? <ScrollView style={{ width: '100%', flexGrow: 0 }} bounces={false}>
            <Text style={styles.waypointModalTitle}>{cash.passengerName || 'Passager'}</Text>
            <ConfirmCashReceipt booking={cash} />
            <TouchableOpacity style={[styles.waypointModalSecondaryButton, { flex: 0, minHeight: 44 }]} onPress={dismissTripEndNotice}>
              <Text style={styles.waypointModalSecondaryButtonText}>Pas encore</Text>
            </TouchableOpacity>
          </ScrollView> : passengers.length > 0 && driverId && tripId ? (
            <RideRatingPrompt key={`${driverId}:${tripId}`} userId={driverId} tripId={tripId} passengers={passengers}
              summary="Trajet terminé · Mes gains" details={revenue}
              onClose={dismissTripEndNotice} onMore={handleRatePassengersFromTripEnd} />
          ) : <>
            <RideInformationAutoDismiss noticeKey={tripId} onDismiss={dismissTripEndNotice} />
            <Text style={styles.waypointModalTitle}>Trajet terminé</Text>
            <ScrollView bounces={false}>{revenue}</ScrollView>
            <TouchableOpacity style={[styles.waypointModalSecondaryButton, { flex: 0, minHeight: 44 }]} onPress={dismissTripEndNotice}>
              <Text style={styles.waypointModalSecondaryButtonText}>Fermer</Text>
            </TouchableOpacity>
          </>}
        </View>
      </View>
    </Modal>
  );
}
