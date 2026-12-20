import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { schedulePreview } from './scheduleConflict';

type Preview = NonNullable<ReturnType<typeof schedulePreview>>;

export function DriverScheduleNotice({ conflict, disabled, onOpen }: {
  conflict: Preview; disabled: boolean; onOpen: (action: 'edit' | 'manage') => void;
}) {
  return <View style={s.notice} testID="driver-schedule-notice">
    <Text style={s.heading} accessibilityLiveRegion="polite">{conflict.title} · {conflict.time}</Text>
    <Text style={s.route}>{conflict.route}</Text>
    <Text style={s.hint}>{conflict.ongoing ? 'Terminez la course avant d’en accepter une autre.'
      : 'Libérez ce créneau pour pouvoir répondre à la nouvelle demande.'}</Text>
    <View style={s.actions}>
      {conflict.edit && <Pressable accessibilityRole="button" disabled={disabled}
        accessibilityLabel="Modifier le trajet déjà prévu" style={[s.button, s.edit, disabled && s.dim]}
        onPress={() => onOpen('edit')}><Text style={s.label}>Modifier l’horaire</Text></Pressable>}
      <Pressable accessibilityRole="button" disabled={disabled}
        accessibilityHint={conflict.edit ? 'Vérifiez le trajet avant de confirmer son annulation.' : undefined}
        style={[s.button, disabled && s.dim]} onPress={() => onOpen('manage')}>
        <Text style={[s.label, conflict.edit && s.danger]}>{conflict.edit ? 'Annuler ce trajet'
          : conflict.ongoing ? 'Voir le trajet en cours' : 'Gérer la prise en charge'}</Text>
      </Pressable>
    </View>
  </View>;
}

const s = StyleSheet.create({
  notice: { padding: 12, gap: 5, backgroundColor: '#FFF3E9', borderRadius: 16 },
  heading: { fontSize: 14, fontWeight: '700', color: '#90380C' },
  route: { fontSize: 16, fontWeight: '700', color: '#1D2939' },
  hint: { fontSize: 13, lineHeight: 18, color: '#475467' },
  actions: { marginTop: 5, flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { flexBasis: 130, flexGrow: 1, padding: 8, minHeight: 46, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  edit: { borderWidth: 1, borderColor: '#E9B299' },
  label: { textAlign: 'center', color: '#90380C', fontWeight: '700', fontSize: 14 },
  danger: { color: '#B42318' }, dim: { opacity: 0.5 },
});
