import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/styles';
import { homePriceLabel, homeRequestDepartureLabel, homeSeatsLabel } from '@/features/home/homeCardPresentation';
import { requestTotalPrice } from '@/features/trip-request/requestPriceDisplay';
import type { DemandPassenger } from './demandPassengers';
import { formatZoneDistance } from './demandZonesModel';

type Props = {
  passenger: DemandPassenger; offered: boolean; refusing: boolean; error: string | null;
  onOpen: (requestId: string) => void; onRefuse: (requestId: string) => void; onClose: () => void;
};

/** What a driver needs to decide. Accepting stays on the order screen, with its vehicle, identity and payment checks. */
export function DemandPassengerCard({ passenger, offered, refusing, error, onOpen, onRefuse, onClose }: Props) {
  const { request, distanceMeters } = passenger;
  const price = requestTotalPrice(request.maxPricePerSeat, request.numberOfSeats);
  const distance = distanceMeters === null ? null : `à ${formatZoneDistance(distanceMeters)}`;
  const place = (value: typeof request.departure) => value?.name || value?.address || 'Adresse à préciser';
  return <View style={styles.card}>
    <View style={styles.top}>
      <View style={styles.copy}>
        <Text numberOfLines={1} style={styles.name}>{request.passengerName || 'Un passager'}</Text>
        <Text style={styles.price}>{price != null && price > 0 ? homePriceLabel(price) : 'Prix à convenir'}</Text>
      </View>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Fermer sans répondre" style={styles.close} onPress={onClose}>
        <Ionicons name="close" size={22} color={Colors.gray[800]} />
      </TouchableOpacity>
    </View>
    <Text style={styles.meta}>{[distance, homeRequestDepartureLabel(request.departureDateMin, request.departureDateMax),
      homeSeatsLabel(request.numberOfSeats)].filter(Boolean).join(' · ')}</Text>
    <View style={styles.route}>
      <View style={styles.stop}>
        <Ionicons name="radio-button-on" size={16} color="#12813C" />
        <Text numberOfLines={1} style={styles.place}>{place(request.departure)}</Text>
      </View>
      <View style={styles.stop}>
        <Ionicons name="location" size={16} color={Colors.primary} />
        <Text numberOfLines={1} style={styles.place}>{place(request.arrival)}</Text>
      </View>
    </View>
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    <View style={styles.actions}>
      {!offered && <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: refusing, busy: refusing }}
        disabled={refusing} style={[styles.button, styles.refuse]} onPress={() => onRefuse(request.id)}>
        {refusing ? <ActivityIndicator color={Colors.gray[800]} /> : <Text style={styles.refuseText}>Refuser</Text>}
      </TouchableOpacity>}
      <TouchableOpacity accessibilityRole="button" disabled={refusing} style={[styles.button, styles.answer]} onPress={() => onOpen(request.id)}>
        <Text style={styles.answerText}>{offered ? 'Voir ma proposition' : 'Voir et répondre'}</Text>
      </TouchableOpacity>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  card: { gap: 8 },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  copy: { flex: 1, minWidth: 0 },
  name: { color: Colors.gray[800], fontSize: 15, fontWeight: '600' },
  price: { color: Colors.gray[900], fontSize: 24, lineHeight: 31, fontWeight: '800' },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.gray[100] },
  meta: { color: Colors.gray[700], fontSize: 14, lineHeight: 20, fontWeight: '600' },
  route: { gap: 6 },
  stop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  place: { flex: 1, color: Colors.gray[900], fontSize: 15, lineHeight: 21 },
  error: { color: Colors.dangerDark, fontSize: 13, lineHeight: 19 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 2 },
  button: { minHeight: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  refuse: { flex: 1, backgroundColor: Colors.gray[100] },
  refuseText: { color: Colors.gray[800], fontSize: 16, fontWeight: '700' },
  answer: { flex: 2, backgroundColor: '#12813C' },
  answerText: { color: Colors.white, fontSize: 17, fontWeight: '800' },
});
