import { Pressable, StyleSheet, Text } from 'react-native';
import { Colors } from '@/constants/styles';

export function ConflictRequestReturnButton({ onPress, disabled }: { onPress?: () => void; disabled?: boolean }) {
  if (!onPress) return null;
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: Boolean(disabled) }}
    accessibilityHint="La demande sera vérifiée à nouveau. Aucun trajet n’est accepté automatiquement."
    disabled={disabled} onPress={onPress} style={[s.button, disabled && s.disabled]}>
    <Text style={s.label}>Revenir à la nouvelle demande</Text>
  </Pressable>;
}
const s = StyleSheet.create({
  button: { minHeight: 44, paddingVertical: 10, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  label: { color: Colors.primaryDark, fontSize: 14, fontWeight: '600', textAlign: 'center' },
  disabled: { opacity: 0.5 },
});
