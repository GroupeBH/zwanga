import { memo } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/styles';
import {
  demandLevel, formatZoneDistance, zoneDemandSummary, zoneHeadline, zoneReceptionStatus, type DemandZone,
} from './demandZonesModel';

type Props = {
  zone: DemandZone; rank: number; windowMinutes: number; receivingOrders: boolean; positionTransmitted: boolean; routing: boolean;
  onShow: (zone: DemandZone) => void; onDirections: (zone: DemandZone) => void;
};

/**
 * The one zone currently chosen, small enough to stay under the map without scrolling.
 * A zone is a ~1 km grid cell: it never shows a pickup address or a passenger.
 */
export const DemandZoneRow = memo(function DemandZoneRow({ zone, rank, windowMinutes, receivingOrders, positionTransmitted, routing, onShow, onDirections }: Props) {
  const level = demandLevel(zone.level);
  const headline = zoneHeadline(zone, windowMinutes);
  const distance = formatZoneDistance(zone.distanceMeters);
  const status = zoneReceptionStatus(zone, { receivingOrders, positionTransmitted });
  const drivers = zoneDemandSummary(zone, windowMinutes).drivers;
  return <View style={styles.card} accessible={false}>
    <View style={styles.line}>
      <TouchableOpacity accessibilityRole="button" style={styles.copy} onPress={() => onShow(zone)}
        accessibilityLabel={`Voir sur la carte la zone ${rank} : ${headline}, ${level.label}, à ${distance}. ${status.text}`}>
        {rank === 1 && <Text style={styles.kicker}>MEILLEURE ZONE</Text>}
        <Text style={styles.headline}>{headline}</Text>
        <View style={styles.meta}>
          <View style={[styles.dot, { backgroundColor: level.color }]} />
          <Text style={styles.metaText}>{level.label} · à {distance}</Text>
        </View>
      </TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Y aller : zone ${rank}, à ${distance}`}
        accessibilityHint="Affiche le chemin sur la carte." accessibilityState={{ disabled: routing, busy: routing }}
        disabled={routing} style={styles.go} onPress={() => onDirections(zone)}>
        {routing ? <ActivityIndicator color={Colors.white} /> : <Ionicons name="navigate" size={20} color={Colors.white} />}
        <Text style={styles.goText}>Y aller</Text>
      </TouchableOpacity>
    </View>
    <Text style={[styles.status, status.reachable && styles.statusOk]}>{status.text} · {drivers}</Text>
  </View>;
});

const styles = StyleSheet.create({
  card: { gap: 6 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  kicker: { color: '#BE3E08', fontSize: 12, fontWeight: '800', letterSpacing: 0.6 },
  headline: { color: Colors.gray[900], fontSize: 19, lineHeight: 25, fontWeight: '800' },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  metaText: { flexShrink: 1, color: Colors.gray[800], fontSize: 14, lineHeight: 20, fontWeight: '600' },
  status: { color: Colors.gray[700], fontSize: 13, lineHeight: 19 },
  statusOk: { color: Colors.successDark, fontWeight: '700' },
  go: { minWidth: 92, minHeight: 64, paddingHorizontal: 12, borderRadius: 16, alignItems: 'center', justifyContent: 'center', gap: 2, backgroundColor: Colors.primary },
  goText: { color: Colors.white, fontSize: 15, fontWeight: '800' },
});
