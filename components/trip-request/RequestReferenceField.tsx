import { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Colors } from '@/constants/styles';

export function RequestReferenceField({ target, value, onChangeText, required = false, disabled = false, keepHintVisible = false, collapsible }: {
  target: 'departure' | 'arrival'; value: string; onChangeText: (value: string) => void;
  required?: boolean; disabled?: boolean; keepHintVisible?: boolean; collapsible?: boolean;
}) {
  const label = `Repère ${target === 'departure' ? 'au départ' : 'à l’arrivée'}`;
  if (collapsible && !required) {
    return <OptionalReference label={label} value={value} disabled={disabled} onChangeText={onChangeText} />;
  }
  return <View style={s.field}>
    <Text style={s.label}>{label} · {required ? 'obligatoire' : 'facultatif'}</Text>
    <TextInput style={[s.input, required && !value?.trim() && s.required]} value={value} onChangeText={onChangeText}
      editable={!disabled} accessibilityLabel={`${label}, ${required ? 'obligatoire' : 'facultatif'}`}
      placeholder={target === 'departure' ? 'Ex. Devant la pharmacie, avenue…' : 'Ex. École, avenue, portail…'}
      placeholderTextColor={Colors.gray[500]} maxLength={200} autoCapitalize="sentences" returnKeyType="done" />
    {required && !collapsible && (keepHintVisible || !value?.trim()) ? <Text style={s.hint}>La commune seule ne suffit pas pour vous retrouver.</Text> : null}
  </View>;
}

function OptionalReference({ label, value, disabled, onChangeText }: {
  label: string; value: string; disabled: boolean; onChangeText: (value: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  if (!value && !editing) {
    return <TouchableOpacity accessibilityRole="button" disabled={disabled} style={s.add}
      accessibilityLabel={'Ajouter un ' + label.toLowerCase()}
      accessibilityState={{ expanded: false, disabled }} onPress={() => { if (!disabled) setEditing(true); }}>
      <Text style={s.link}>+ Ajouter un repère</Text>
    </TouchableOpacity>;
  }
  return <TextInput style={s.input} value={value} onChangeText={onChangeText} editable={!disabled}
    accessibilityLabel={label + ', facultatif'} placeholder="Ex. Portail bleu" placeholderTextColor={Colors.gray[500]}
    autoFocus={editing} onFocus={() => setEditing(true)} onBlur={() => setEditing(false)}
    maxLength={200} autoCapitalize="sentences" returnKeyType="done" />;
}

const s = StyleSheet.create({
  add: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: 4 },
  link: { color: '#A6370C', fontSize: 14, fontWeight: '600' },
  field: { gap: 5, paddingVertical: 8 },
  label: { fontSize: 13, fontWeight: '600', color: Colors.gray[700] },
  input: { minHeight: 46, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12,
    borderWidth: 1, borderColor: Colors.gray[300], backgroundColor: Colors.white, color: Colors.gray[900], fontSize: 15 },
  required: { borderColor: Colors.primary },
  hint: { fontSize: 12, color: Colors.gray[600] },
});
