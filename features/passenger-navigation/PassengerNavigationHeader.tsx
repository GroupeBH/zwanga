import { Colors } from '@/constants/styles';
import { NavigationAssistanceButtons } from '@/features/navigation/NavigationAssistanceButtons';
import type { useNavigationAssistance } from '@/hooks/navigation/useNavigationAssistance';
import type { usePassengerNavigationController } from '@/hooks/passenger-navigation/usePassengerNavigationController';
import { Ionicons } from '@expo/vector-icons';
import { PassengerPickupEstimateBanner } from './PassengerPickupEstimateBanner';
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

interface Props {
  model: ReturnType<typeof usePassengerNavigationController>;
  assistance: ReturnType<typeof useNavigationAssistance>;
}

/**
 * One row above the map: leave, where the ride stands, then contact and SOS, which stay reachable when the map is enlarged.
 * The driver, the vehicle, the payment reminder and the other actions live in the panel below the map;
 * an enlarged map hides that panel, so the driver's arrival estimate then moves here.
 */
export function PassengerNavigationHeader({ model, assistance }: Props) {
  const { data, state, presentation } = model;
  const offline = Boolean(data.offlineBooking || data.offlineTrip);
  const title = data.trip?.status === 'completed' ? 'Trajet terminé' :
    data.booking?.status === 'completed' || data.booking?.droppedOff ? 'Arrivée confirmée' :
    data.trip?.status === 'upcoming' && data.trip.startedAt ? 'Trajet en pause' :
    presentation.tripStatus === 'waiting_pickup' ? 'Votre rendez-vous' :
    presentation.tripStatus === 'in_transit' ? 'En route' :
    presentation.tripStatus === 'awaiting_dropoff_confirmation' ? 'Arrivée à confirmer' :
    presentation.tripStatus === 'completed' ? 'Arrivé' : 'Suivi du trajet';
  return <View onLayout={state.onHeaderLayout} style={[styles.header, {
    paddingTop: data.insets.top + 8,
    paddingLeft: Math.max(data.insets.left, 12), paddingRight: Math.max(data.insets.right, 12),
  }]}>
    <View style={styles.row}>
      <TouchableOpacity style={styles.iconButton} onPress={state.navigateBackSafely}
        accessibilityRole="button" accessibilityLabel="Quitter la navigation">
        <Ionicons name="arrow-back" size={24} color={Colors.gray[800]} />
      </TouchableOpacity>
      <View style={styles.heading}>
        <Text style={styles.title} accessibilityRole="header">{title}</Text>
        {!offline && model.locationSharing?.gpsSignalLost && <Text accessibilityLiveRegion="polite" style={styles.subtitle}>Votre GPS en attente</Text>}
        {state.isSocketConnected && !offline && !model.locationSharing?.gpsSignalLost && <View style={styles.status}>
          <View style={styles.dot} />
          <Text style={styles.live}>Connecté</Text>
        </View>}
        {offline && <Text style={styles.subtitle}>Hors connexion</Text>}
      </View>
      <NavigationAssistanceButtons inline iconOnly role="passenger" onContact={assistance.openContacts} onSos={assistance.openSos} disabled={!assistance.enabled} />
    </View>
    {state.isMapExpanded && model.pickupEstimate && <View style={styles.estimate}>
      <PassengerPickupEstimateBanner compact estimate={model.pickupEstimate} />
    </View>}
  </View>;
}

const styles = StyleSheet.create({
  header: { backgroundColor: Colors.white, paddingBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: Colors.gray[50], alignItems: 'center', justifyContent: 'center' },
  heading: { flex: 1, minWidth: 0 },
  title: { fontSize: 17, lineHeight: 22, fontWeight: '700', color: Colors.gray[900] },
  status: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 1 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: Colors.successDark },
  live: { fontSize: 12, fontWeight: '600', color: Colors.successDark },
  subtitle: { color: Colors.gray[600], fontSize: 12, marginTop: 1 },
  estimate: { paddingTop: 8, paddingLeft: 54 },
});
