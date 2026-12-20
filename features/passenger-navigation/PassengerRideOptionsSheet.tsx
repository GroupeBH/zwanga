import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/styles';
import { RideModal } from '@/features/navigation/RideModal';
import { RIDE_OVERLAY_PRIORITY } from '@/features/navigation/rideOverlayStore';

/**
 * Everything the ride panel no longer shows at rest: the full route, the driver once onboard, the payment details,
 * the less frequent actions and leaving the ride. Mounted only while open; rendered in the ride overlay,
 * below confirmations, payment and SOS, so any decision opened from it takes its place.
 */
export function PassengerRideOptionsSheet({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  const { height } = useWindowDimensions();
  return <RideModal inApp visible transparent animationType="fade" priority={RIDE_OVERLAY_PRIORITY.information} onRequestClose={onClose}>
    <View style={s.overlay}>
      <TouchableOpacity style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Fermer les détails du trajet" />
      <SafeAreaView edges={['bottom', 'left', 'right']} style={[s.sheet, { maxHeight: height * 0.82 }]}>
        <View style={s.header}>
          <View style={s.copy}>
            <Text accessibilityRole="header" style={s.title}>Mon trajet</Text>
            <Text style={s.hint}>Itinéraire, conducteur et autres actions</Text>
          </View>
          <TouchableOpacity onPress={onClose} style={s.close} accessibilityRole="button" accessibilityLabel="Fermer les détails du trajet">
            <Ionicons name="close" size={23} color={Colors.gray[800]} />
          </TouchableOpacity>
        </View>
        <ScrollView style={s.scroll} contentContainerStyle={s.content} showsVerticalScrollIndicator>
          {children}
        </ScrollView>
      </SafeAreaView>
    </View>
  </RideModal>;
}

const s = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(15,23,42,0.35)' },
  sheet: { backgroundColor: Colors.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, flexShrink: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.gray[200] },
  copy: { flex: 1, minWidth: 0 },
  title: { color: Colors.gray[900], fontWeight: '700', fontSize: 20 },
  hint: { color: Colors.gray[600], fontSize: 13, marginTop: 2 },
  close: { width: 44, height: 44, borderRadius: 22, backgroundColor: Colors.gray[100], alignItems: 'center', justifyContent: 'center' },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { padding: 18, gap: 10 },
});
