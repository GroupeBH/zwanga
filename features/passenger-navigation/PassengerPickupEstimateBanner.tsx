import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/styles';
import type { PickupArrivalEstimate } from './pickupArrivalEstimate';

/** `headline`: the first thing read in the ride panel before boarding, without a box around it. */
export function PassengerPickupEstimateBanner({ estimate, compact = false, headline = false }: {
  estimate: PickupArrivalEstimate | null; compact?: boolean; headline?: boolean;
}) {
  if (!estimate) return null;
  const arrived = estimate.status === 'arrived';
  const estimated = estimate.status === 'estimated' || arrived;
  const label = arrived ? 'Point de prise en charge' : 'Arrivée estimée du conducteur';
  return <View style={[styles.banner, compact && styles.compact, headline && styles.headline]} accessible accessibilityLiveRegion="polite"
    accessibilityLabel={`${label}. ${estimate.value}. ${estimate.detail}`}>
    {!headline && <Ionicons name={arrived ? 'car-outline' : 'time-outline'} size={22} color={estimated ? Colors.primary : Colors.gray[600]} />}
    <View style={styles.copy}>
      <Text style={styles.label}>{label}</Text>
      {/* Only a real delay or the arrival earns the large figure: « indisponible » must not read like a result. */}
      {/* Headline: the figure and its detail share a line, like the time left once onboard. */}
      <View style={headline && styles.headlineRow}>
        <Text style={[styles.value, compact && styles.compactValue, headline && (estimated ? styles.headlineValue : styles.headlineMuted), estimated && !headline && styles.estimated]}>{estimate.value}</Text>
        {!compact && <Text style={[styles.detail, headline && styles.headlineDetail]}>{headline ? `· ${estimate.detail}` : estimate.detail}</Text>}
      </View>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  banner: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12,
    backgroundColor: Colors.gray[50], borderRadius: 16 },
  copy: { flex: 1, minWidth: 0, gap: 3 },
  label: { fontSize: 12, color: Colors.gray[600] },
  value: { fontSize: 18, fontWeight: '700', color: Colors.gray[800] },
  estimated: { color: Colors.primary },
  detail: { fontSize: 12, lineHeight: 17, color: Colors.gray[600] },
  compact: { padding: 0, backgroundColor: 'transparent', alignItems: 'center', gap: 6 },
  compactValue: { fontSize: 14 },
  headline: { padding: 0, paddingBottom: 4, backgroundColor: 'transparent' },
  headlineValue: { fontSize: 22, lineHeight: 28, color: Colors.gray[900], fontVariant: ['tabular-nums'] },
  headlineMuted: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: Colors.gray[700] },
  headlineRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 6 },
  headlineDetail: { fontSize: 14, lineHeight: 20 },
});
