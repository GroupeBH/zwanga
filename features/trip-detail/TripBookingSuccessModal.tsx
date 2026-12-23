import { styles } from '../screen-styles/app/trip/detail/index';
import { Colors } from '@/constants/styles';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { RideModal as Modal } from '@/features/navigation/RideModal';
import type { EdgeInsets } from 'react-native-safe-area-context';
import type { BookingSuccess } from '@/hooks/trip-detail/useTripDetailBookingState';

interface TripBookingSuccessModalProps {
  bookingSuccess: BookingSuccess;
  insets: EdgeInsets;
  closeBookingSuccessModal: () => void;
  handleViewBookings: () => void;
}

export function TripBookingSuccessModal({
  bookingSuccess,
  insets,
  closeBookingSuccessModal,
  handleViewBookings,
}: TripBookingSuccessModalProps) {
  return (
    <Modal animationType="fade" transparent visible={bookingSuccess.visible} onRequestClose={closeBookingSuccessModal}>
      <View style={styles.feedbackModalOverlay}>
        <View style={[styles.feedbackModalCard, { paddingBottom: Math.max(insets.bottom, 16) + 24 }]}>
          <View style={styles.feedbackModalIcon}>
            <Ionicons name="checkmark-circle" size={32} color={Colors.white} />
          </View>
          <Text style={styles.feedbackModalTitle}>{bookingSuccess.forGuest ? 'Réservation pour votre invité' : 'Réservation envoyée'}</Text>
          <Text style={styles.feedbackModalText}>
            {bookingSuccess.seats} place{bookingSuccess.seats > 1 ? 's' : ''} · En attente du conducteur
            {bookingSuccess.forGuest && '\nVous pourrez suivre le trajet à distance.'}
          </Text>
          <View style={styles.feedbackModalActions}>
            <TouchableOpacity
              style={[
                styles.feedbackModalButton,
                styles.feedbackModalSecondary,
                styles.feedbackModalButton,
              ]}
              onPress={closeBookingSuccessModal}
            >
              <Text style={styles.feedbackModalSecondaryText}>Fermer</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.feedbackModalButton, styles.feedbackModalPrimary]}
              onPress={handleViewBookings}
            >
              <Text style={styles.feedbackModalPrimaryText}>Mes réservations</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
