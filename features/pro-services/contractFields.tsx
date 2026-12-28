import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Text, TextInput, TouchableOpacity, View } from 'react-native';
import type { ContractProfile, ProApplication } from '@/types/proServices';
import { IDENTITY_TYPES, OTHER_IDENTITY_TYPE, identityFields, vehicleFields } from './documentContract';
import { d, flow } from './documentFlow.styles';

type Key = (typeof identityFields)[number][0] | (typeof vehicleFields)[number][0];
// Keyboard hints only: validation stays in prepareProfile.
const keyboard: Partial<Record<Key, 'phone-pad' | 'numbers-and-punctuation'>> = {
  birthDate: 'numbers-and-punctuation', mobileMoney: 'phone-pad',
};
const capitals: Partial<Record<Key, 'characters' | 'words'>> = {
  birthPlace: 'words', chassis: 'characters', plate: 'characters',
};
// Short fields share a line when there is room; they stack again on narrow screens or large text.
const paired: Key[] = ['birthDate', 'birthPlace', 'chassis', 'plate'];

export function contractFields(application: ProApplication, step: number, busy: boolean, draft: ContractProfile,
  setDraft: React.Dispatch<React.SetStateAction<ContractProfile>>, setMessage: (message: string) => void, lockVehicle = false, trial = false, inline = false) {
  const choice = (key: 'language' | 'usage', label: string, options: string[]) => <View style={d.field}>
    <Text style={d.label}>{label}</Text>
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={d.chips}>
      {options.map(value => <TouchableOpacity key={value} accessibilityRole="radio"
        accessibilityState={{ checked: draft[key] === value, disabled: busy }} disabled={busy}
        style={[d.chip, draft[key] === value && d.chipSelected]} onPress={() => setDraft({ ...draft, [key]: value })}>
        <Text style={[d.chipText, draft[key] === value && d.chipTextSelected]}>{value}</Text>
      </TouchableOpacity>)}
    </View>
  </View>;
  // Usual pieces in one tap; « Autre » opens a field. No hook here: the choice is derived from the value.
  const identity = (label: string, maxLength: number, placeholder: string) => {
    const value = draft.identityType;
    const other = !!value && !(IDENTITY_TYPES as readonly string[]).includes(value);
    const pick = (next: string) => { setDraft(prev => ({ ...prev, identityType: next })); setMessage(''); };
    return <View key="identityType" style={d.field}>
      <Text style={d.label}>{label}</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={d.chips}>
        {[...IDENTITY_TYPES, 'Autre'].map(option => {
          const checked = option === 'Autre' ? other : value === option;
          return <TouchableOpacity key={option} accessibilityRole="radio" accessibilityState={{ checked, disabled: busy }}
            disabled={busy} style={[d.chip, checked && d.chipSelected]}
            onPress={() => pick(option !== 'Autre' ? option : other ? value : OTHER_IDENTITY_TYPE)}>
            <Text style={[d.chipText, checked && d.chipTextSelected]}>{option}</Text>
          </TouchableOpacity>;
        })}
      </View>
      {other && <TextInput accessibilityLabel="Précisez la pièce d’identité" value={value === OTHER_IDENTITY_TYPE ? '' : value}
        placeholder={placeholder} placeholderTextColor={flow.placeholder} style={d.input} editable={!busy}
        maxLength={maxLength} autoCorrect={false} onChangeText={text => pick(text || OTHER_IDENTITY_TYPE)} />}
    </View>;
  };
  const locked = (key: Key) => (key === 'plate' && !!application.plate && (!inline || lockVehicle)) ||
    (lockVehicle && key === 'vehicle' && !!application.vehicleDescription);
  const fields: readonly (readonly [Key, string, number, string])[] = step === 0 ? identityFields : vehicleFields;
  const field = ([key, label, maxLength, placeholder]: readonly [Key, string, number, string]) =>
    key === 'identityType' ? identity(label, maxLength, placeholder) : <View key={key} style={[d.field, paired.includes(key) && d.half]}>
      <Text style={d.label}>{label}</Text>
      <TextInput accessibilityLabel={label} value={draft[key]} placeholder={placeholder} placeholderTextColor={flow.placeholder}
        style={[d.input, locked(key) && d.inputLocked]}
        editable={!busy && !locked(key)} maxLength={maxLength}
        autoCorrect={false} keyboardType={keyboard[key] ?? 'default'} autoCapitalize={capitals[key] ?? 'sentences'}
        onChangeText={value => { setDraft(prev => ({ ...prev, [key]: value })); setMessage(''); }} />
      {locked(key) && <Text style={d.small}>Repris de votre demande.</Text>}
    </View>;
  const first = fields.findIndex(([key]) => paired.includes(key));
  return <>
      {step < 2 && <>
        {/* Identity: plain signer line (no box) so the whole form stays visible above the button. */}
        {!inline && <View style={step === 0 ? d.top : [d.notice, { padding: 12 }]}>
          <Ionicons name={step === 0 ? 'person-circle-outline' : 'car-outline'} size={22} color={flow.ink} />
          <View style={[d.flex, { gap: 2 }]}>
            {step === 0 && <Text style={d.label}>Signataire : {application.fullName} · {application.phone}</Text>}
            <Text style={step === 0 ? d.small : d.body}>{step === 0
              ? trial ? 'Utilisez des données fictives pour cet essai.' : 'Reprenez votre pièce d’identité. Vérifiez aussi ce nom et ce téléphone.'
              : trial ? 'Utilisez un véhicule fictif pour cet essai.' : 'Vérifiez les informations sur vos documents de bord.'}</Text>
          </View>
        </View>}
        {fields.slice(0, first).map(field)}
        <View style={d.pair}>{fields.filter(([key]) => paired.includes(key)).map(field)}</View>
        {fields.slice(first).filter(([key]) => !paired.includes(key)).map(field)}
        {step === 1 && <>
          {choice('usage', 'Usage du véhicule', ['privé', 'taxi', 'taxi-bus', 'moto-taxi'])}
          {choice('language', 'Langue souhaitée pour les explications', ['français', 'lingala'])}
        </>}
      </>}
  </>;
}
