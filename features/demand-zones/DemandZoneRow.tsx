import { memo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/styles';
import { demandLevel, formatZoneDistance, zoneDemandSummary, zoneReceptionMessage, type DemandZone } from './demandZonesModel';

type Props = {
  zone: DemandZone; windowMinutes: number; receivingOrders: boolean; positionTransmitted: boolean; selected: boolean;
  onShow: (zone: DemandZone) => void; onDirections: (zone: DemandZone) => void;
};

/** A zone is a ~1 km grid cell: it never shows a pickup address or a passenger. */
export const DemandZoneRow = memo(function DemandZoneRow({ zone, windowMinutes, receivingOrders, positionTransmitted, selected, onShow, onDirections }: Props) {
  const level = demandLevel(zone.level);
  const summary = zoneDemandSummary(zone, windowMinutes);
  const distance = formatZoneDistance(zone.distanceMeters);
  const reachable = zone.withinReceptionRadius && receivingOrders && positionTransmitted;
  return <View style={[styles.row, selected && styles.selected]} accessible={false}>
    <View style={styles.heading}>
      <View style={[styles.dot, { borderColor: level.color }]} />
      <Text accessibilityRole="header" style={styles.level}>{level.label}</Text>
      <Text style={styles.distance} accessibilityLabel={`À ${distance} de vous`}>à {distance}</Text>
    </View>
    <Text style={styles.waiting}>{summary.waiting}</Text>
    <Text style={styles.detail}>{summary.recent} · {summary.drivers}</Text>
    <View style={[styles.reception, reachable && styles.receptionOk]}>
      <Ionicons name={reachable ? 'checkmark-circle-outline' : 'navigate-circle-outline'} size={18}
        color={reachable ? Colors.successDark : Colors.gray[700]} accessible={false} />
      <Text style={styles.receptionText}>{zoneReceptionMessage(zone, { receivingOrders, positionTransmitted })}</Text>
    </View>
    <View style={styles.actions}>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Voir sur la carte la zone à ${distance}`}
        style={styles.button} onPress={() => onShow(zone)}>
        <Ionicons name="map-outline" size={18} color={Colors.gray[800]} />
        <Text style={styles.buttonText}>Voir sur la carte</Text>
      </TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Ouvrir l’itinéraire vers la zone à ${distance}`}
        accessibilityHint="Ouvre votre application de cartes." style={[styles.button, styles.primary]} onPress={() => onDirections(zone)}>
        <Ionicons name="navigate-outline" size={18} color={Colors.white} />
        <Text style={[styles.buttonText, styles.primaryText]}>Itinéraire</Text>
      </TouchableOpacity>
    </View>
  </View>;
});

const styles = StyleSheet.create({
  row: { padding: 14, gap: 6, borderRadius: 16, borderWidth: 1, borderColor: Colors.gray[200], backgroundColor: Colors.white },
  selected: { borderColor: Colors.gray[700] },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 4 },
  level: { flex: 1, color: Colors.gray[900], fontSize: 16, fontWeight: '700' },
  distance: { color: Colors.gray[800], fontSize: 14, fontWeight: '600' },
  waiting: { color: Colors.gray[900], fontSize: 15, lineHeight: 21, fontWeight: '600' },
  detail: { color: Colors.gray[600], fontSize: 13, lineHeight: 19 },
  reception: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, padding: 10, borderRadius: 12, backgroundColor: Colors.gray[100] },
  receptionOk: { backgroundColor: Colors.success + '18' },
  receptionText: { flex: 1, color: Colors.gray[800], fontSize: 13, lineHeight: 19 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2 },
  button: { flex: 1, minWidth: 130, minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: Colors.gray[300],
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 10 },
  buttonText: { color: Colors.gray[800], fontSize: 14, fontWeight: '700' },
  primary: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  primaryText: { color: Colors.white },
});
