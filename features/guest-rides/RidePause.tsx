import React, { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import type { GuestCommand, GuestRide, GuestQuote } from '@/store/api/guestRidesApi';
import { getApiErrorMessage } from '@/utils/errorHelpers';

type Props = {
  viewer: 'guest' | 'organizer';
  pause: NonNullable<GuestRide['pause']>;
  phase: GuestRide['phase'];
  send: (command: GuestCommand) => Promise<GuestQuote | void>;
};

// Mount with the request ID as key so a replacement pause never inherits a previous quote.
export function RidePause({ viewer, pause, phase, send }: Props) {
  const [quote, setQuote] = useState<GuestQuote>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  if (phase === 'ended' || !pause.id || pause.decision === 'stop') return null;
  const guest = viewer === 'guest';
  if (pause.emergency !== guest) return <Text style={s.hint}>{guest
    ? 'Le demandeur gère cette pause.'
    : 'Votre invité répond à l’arrêt d’urgence.'}</Text>;
  const respond = pause.response === 'pending' && phase === 'ongoing';
  const choose = pause.response === 'confirmed' && phase === 'paused';
  if (!respond && !choose) return <Text style={s.hint}>
    {pause.response === 'rejected' ? 'Arrêt refusé' : 'En attente des autres passagers'}
  </Text>;
  const act = async (action: GuestCommand['action']) => {
    if (sending.current) return;
    if (action === 'stop' && (!quote?.quoteId || quote.requestId !== pause.id)) return;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await send({ action, requestId: pause.id, ...(action === 'stop' && { quoteId: quote?.quoteId }) });
      if (action === 'quote' && (!result || !result.quoteId || result.requestId !== pause.id ||
          !Number.isFinite(result.amount) || result.amount < 0)) {
        setError('Prix indisponible. Réessayez.');
        setQuote(undefined);
      } else setQuote(result || undefined);
    } catch (e) {
      setQuote(undefined);
      setError(getApiErrorMessage(e, 'Action non confirmée. Actualisez le trajet.'));
    } finally { sending.current = false; setBusy(false); }
  };
  const button = (label: string, action: GuestCommand['action'], primary = false) =>
    <Pressable style={[s.button, primary && s.primary]} disabled={busy} accessibilityRole="button"
      onPress={() => act(action)}>
      <Text style={[s.action, primary && s.white]}>{label}</Text>
    </Pressable>;
  return <View style={s.panel}>
    {respond ? <>
      <Text accessibilityLiveRegion="polite" style={s.title}>
        {guest ? 'Arrêt d’urgence demandé' : 'Le conducteur demande une pause'}
      </Text>
      <View style={s.choices}>
        {button(guest ? 'Confirmer l’arrêt' : 'Accepter', 'confirm', true)}
        {button('Refuser', 'reject')}
      </View>
    </> : <>
      {pause.decision === 'wait' ? <Text style={s.hint}>En attente de la reprise</Text> :
        button('Attendre la reprise', 'wait', true)}
      {quote?.requestId === pause.id ? <>
        <Text style={s.hint}>{guest ? 'Votre descente termine ce trajet.' : 'Vérifiez que votre invité est descendu en sécurité.'}</Text>
        {button('Confirmer la descente · ' + quote.amount.toLocaleString('fr-FR') + ' FC', 'stop')}
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => setQuote(undefined)} style={s.back}>
          <Text style={s.action}>Retour</Text>
        </Pressable>
      </> : button(guest ? 'Voir le prix pour descendre' : 'Descente de l’invité · Voir le prix', 'quote')}
      {guest && <Text style={s.hint}>Le demandeur pourra réserver un autre véhicule.</Text>}
    </>}
    {busy && <ActivityIndicator />}
    {!!error && <Text style={s.error} accessibilityLiveRegion="polite">{error}</Text>}
  </View>;
}

const s = StyleSheet.create({
  panel: { gap: 8 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  title: { color: '#172342', fontSize: 17, fontWeight: '700' },
  hint: { fontSize: 14, color: '#52617B' },
  button: { minHeight: 48, paddingVertical: 12, paddingHorizontal: 16, flexGrow: 1, borderRadius: 24,
    backgroundColor: '#F1F4F7', justifyContent: 'center', alignItems: 'center' },
  primary: { backgroundColor: '#BD3713' },
  action: { fontSize: 16, textAlign: 'center', fontWeight: '700', color: '#172342' },
  back: { minHeight: 44, justifyContent: 'center' },
  white: { color: 'white' },
  error: { color: '#A21722' },
});
