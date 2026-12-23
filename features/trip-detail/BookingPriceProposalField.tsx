import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Colors } from '@/constants/styles';
import { negotiationStyles as negotiate } from '@/features/trip-request/negotiationStyles';
import { bookingProposalError } from './bookingPriceProposal';

type Props = { listedPrice: number; seats: number; value: string; onChange: (value: string) => void; disabled: boolean };

export function BookingPriceProposalField({ listedPrice, seats, value, onChange, disabled }: Props) {
  const [editing, setEditing] = useState(Boolean(value));
  if (!(listedPrice > 0)) return null;
  const error = value ? bookingProposalError(value, listedPrice, seats) : null;
  return <View style={styles.container}>
    <View style={styles.summary}>
      <Text style={styles.hint}>{listedPrice.toLocaleString('fr-FR')} FC par place</Text>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: editing, disabled }}
        accessibilityLabel={editing ? 'Garder le prix affiché' : 'Négocier le prix par place'}
        disabled={disabled} style={[negotiate.button, styles.toggle, disabled && negotiate.disabled]} onPress={() => { setEditing(!editing); onChange(''); }}>
        <Text style={negotiate.label}>{editing ? 'Prix initial' : 'Négocier'}</Text>
      </Pressable>
    </View>
    {editing && <>
      <View style={styles.inputRow}>
        <TextInput accessibilityLabel="Mon prix par place en francs congolais" keyboardType="number-pad"
          placeholder="Mon prix" placeholderTextColor={Colors.gray[500]} maxLength={8}
          value={value} onChangeText={onChange} editable={!disabled} style={styles.input} />
        <Text style={styles.label}>FC / place</Text>
      </View>
      {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
      <Text style={styles.hint}>Sous réserve de l’accord du conducteur</Text>
    </>}
  </View>;
}

const styles = StyleSheet.create({
  container: { gap: 6 },
  summary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  toggle: { minHeight: 44, paddingVertical: 8, borderRadius: 14 },
  hint: { fontSize: 13, lineHeight: 19, color: Colors.gray[600] },
  label: { fontSize: 14, color: Colors.gray[800], fontWeight: '600' },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1,
    borderColor: Colors.gray[300], borderRadius: 12, paddingHorizontal: 12 },
  input: { flex: 1, minHeight: 48, fontSize: 20, color: Colors.gray[900] },
  error: { color: Colors.danger, fontSize: 13, lineHeight: 18 },
});
