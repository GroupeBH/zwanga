import { styles } from '../screen-styles/app/trip/detail/index';
import { PoliceContactPanel } from '@/components/PoliceContactPanel';
import { Colors } from '@/constants/styles';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { RideModal as Modal } from '@/features/navigation/RideModal';
import { useCreateSafetyAlertMutation } from '@/store/api/safetyApi';
import { Alert, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import type { EdgeInsets } from 'react-native-safe-area-context';

interface TripSosModalProps {
  tripId?: string | null;
  bookingId?: string | null;
  sosModalVisible: boolean;
  closeSosModal: () => void;
  insets: EdgeInsets;
}

export function TripSosModal({
  tripId,
  bookingId,
  sosModalVisible,
  closeSosModal,
  insets,
}: TripSosModalProps) {
  const [send, { isLoading }] = useCreateSafetyAlertMutation();
  const sending = React.useRef(false);
  const confirm = () => Alert.alert(
    'Alerter l’assistance Zwanga ?',
    'Un ticket urgent sera ouvert. En cas de danger immédiat, appelez les secours.',
    [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Envoyer le SOS',
        onPress: async () => {
          if (sending.current) return;
          sending.current = true;
          try {
            await send({ type: 'emergency', tripId: tripId || undefined, bookingId: bookingId || undefined }).unwrap();
            Alert.alert('SOS enregistré', 'La prise en charge reste à confirmer. En cas de danger, appelez les secours.');
          } catch {
            Alert.alert('Envoi non confirmé', 'Appelez les secours en cas de danger. Vous pouvez réessayer.');
          } finally {
            sending.current = false;
          }
        },
      },
    ],
  );

  return (
    <Modal
      priority={100}
      visible={sosModalVisible}
      animationType="slide"
      transparent
      statusBarTranslucent
      presentationStyle="overFullScreen"
      onRequestClose={closeSosModal}
    >
      <View style={styles.securityModalOverlay}>
        <TouchableOpacity
          style={styles.securityModalBackdrop}
          activeOpacity={1}
          onPress={closeSosModal}
        />
        <View
          style={[
            styles.sosModalContent,
            { paddingBottom: Math.max(insets.bottom, 16) + 16 },
          ]}
        >
          <View style={styles.securityModalHeader}>
            <View style={styles.securityModalHeaderCopy}>
              <View style={styles.sosModalTitleRow}>
                <View style={styles.sosModalIcon}>
                  <Ionicons name="call" size={18} color={Colors.danger} />
                </View>
                <Text style={styles.securityModalTitle}>SOS</Text>
              </View>
              <Text style={styles.securityModalSubtitle}>
                En cas de danger immédiat, choisissez un numéro d’urgence à appeler.
              </Text>
            </View>
            <TouchableOpacity
              style={styles.securityModalCloseButton}
              onPress={closeSosModal}
            >
              <Ionicons name="close" size={22} color={Colors.gray[700]} />
            </TouchableOpacity>
          </View>
          <ScrollView
            style={styles.securityModalBody}
            contentContainerStyle={styles.securityModalBodyContent}
            showsVerticalScrollIndicator={false}
          >
            <PoliceContactPanel />
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Alerter l’assistance Zwanga"
              disabled={isLoading}
              onPress={confirm}
              style={{ minHeight: 48, justifyContent: 'center', alignItems: 'center' }}
            >
              <Text style={{ color: Colors.danger, fontWeight: '700' }}>
                {isLoading ? 'Envoi du SOS…' : 'Alerter l’assistance Zwanga'}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
