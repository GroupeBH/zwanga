import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import type { RequestTripController } from '@/hooks/trip-request/useRequestTripController';
import { newGuestDraft, type GuestDraft } from '@/features/trip-request/guestPassenger';

export function RequestPassengerChoice({ form }: { form: RequestTripController }) {
  if (form.isDestinationRecovery || !form.traveller) return null;
  const { draft, change, error, available } = form.traveller;
  const locked = form.isCreating || form.isRequestSuccessVisible;
  if (!available) return draft ? <GuestUnavailable locked={locked} onPersonal={() => change(null)} /> : null;
  return <PassengerChoice draft={draft} change={change} error={error} locked={locked} />;
}

export function GuestUnavailable({ locked, onPersonal }: { locked: boolean; onPersonal: () => void }) {
  return <View style={s.card}>
    <Text accessibilityLiveRegion="polite" style={s.note}>Invitation indisponible. Votre demande reste pour l’invité.</Text>
    <TouchableOpacity accessibilityRole="button" disabled={locked} style={s.tab} onPress={onPersonal}>
      <Text style={s.label}>Voyager moi-même</Text>
    </TouchableOpacity>
  </View>;
}

export function PassengerChoice({ draft, change, error, locked, free = false }: {
  draft: GuestDraft | null;
  change: (next: GuestDraft | null) => void;
  error?: string | null;
  locked: boolean;
  free?: boolean;
}) {
  return <View style={s.card}>
    <Text style={s.title}>Qui voyage ?</Text>
    <View style={s.tabs} accessibilityRole="radiogroup">
      {[false, true].map(guest => {
        const selected = guest === !!draft;
        return <TouchableOpacity key={String(guest)} accessibilityRole="radio" disabled={locked}
          accessibilityState={{ checked: selected, disabled: locked }}
          accessibilityLabel={guest ? 'Un invité sans compte Zwanga' : 'Moi'}
          style={[s.tab, selected && s.selected]}
          onPress={() => { if (!selected) change(guest ? newGuestDraft() : null); }}>
          <Ionicons name={guest ? 'person-add-outline' : 'person-outline'} size={17} color={selected ? 'white' : '#263554'} />
          <Text style={[s.label, selected && s.white]}>{guest ? 'Un invité' : 'Moi'}</Text>
        </TouchableOpacity>;
      })}
    </View>
    {draft && <>
      <Text style={s.note}>{free ? 'Vous suivez le trajet à distance.' : 'Vous suivez le trajet à distance et gérez le paiement.'} L’invité voyage sans compte.</Text>
      <TextInput style={s.input} accessibilityLabel="Nom du passager" placeholder="Nom du passager" placeholderTextColor="#687589"
        autoCapitalize="words" autoCorrect={false} maxLength={80} value={draft.name} editable={!locked}
        onChangeText={name => change({ ...draft, name, consent: false })} />
      <TextInput style={s.input} accessibilityLabel="Téléphone du passager" placeholder="Téléphone · 08X XXX XXXX" placeholderTextColor="#687589"
        keyboardType="phone-pad" maxLength={32} value={draft.phone} editable={!locked}
        onChangeText={phone => change({ ...draft, phone, consent: false })} />
      <TouchableOpacity style={s.consent} accessibilityRole="checkbox" disabled={locked}
        accessibilityState={{ checked: draft.consent, disabled: locked }} onPress={() => change({ ...draft, consent: !draft.consent })}>
        <Ionicons name={draft.consent ? 'checkbox' : 'square-outline'} size={24} color="#BF430D" />
        <Text style={s.note}>Il accepte le suivi, le partage de son contact avec le conducteur et le lien par SMS et WhatsApp.</Text>
      </TouchableOpacity>
      {error && <Text style={s.error} accessibilityLiveRegion="polite">{error}</Text>}
    </>}
  </View>;
}

const s = StyleSheet.create({
  card: { gap: 6 }, title: { fontSize: 15, fontWeight: '700', color: '#1F2D4B' },
  tabs: { flexDirection: 'row', gap: 4, padding: 4, backgroundColor: '#F1EEE9', borderRadius: 24 },
  tab: { flex: 1, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', padding: 6, minHeight: 44, borderRadius: 22 },
  selected: { backgroundColor: '#202C4C' }, white: { color: 'white' },
  label: { color: '#263554', fontWeight: '700', fontSize: 14, flexShrink: 1 },
  note: { flexShrink: 1, color: '#48556A', fontSize: 14, lineHeight: 20 },
  input: { fontSize: 16, color: '#202C4C', borderRadius: 14, minHeight: 48, paddingHorizontal: 14, borderWidth: 1, borderColor: '#CBD3DD', backgroundColor: '#FFF' },
  consent: { flexDirection: 'row', gap: 10, alignItems: 'center', minHeight: 44 },
  error: { color: '#B42318', fontSize: 14, fontWeight: '600' },
});
