import React, { useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppSelector } from '@/store/hooks';
import { GuestCommand, GuestQuote, GuestRow, useGuestRideActionMutation, useGuestRideQuery, useGuestRidesQuery } from '@/store/api/guestRidesApi';
import { getApiErrorMessage } from '@/utils/errorHelpers';

export default function GuestRidesScreen() {
  const accountId = useAppSelector(state => state.auth.user?.id);
  return accountId ? <Rides key={accountId} accountId={accountId} /> : null;
}

function Rides({ accountId }: { accountId: string }) {
  const router = useRouter();
  const { currentData, isError, refetch } = useGuestRidesQuery(accountId, { refetchOnMountOrArgChange: true });
  return <SafeAreaView style={s.page}>
    <View style={s.top}>
      <Pressable onPress={() => router.back()} accessibilityLabel="Retour" accessibilityRole="button" hitSlop={12}>
        <Ionicons name="arrow-back" size={26} color="#172342" />
      </Pressable>
      <Text style={s.title}>Mes trajets invités</Text>
      <Pressable onPress={refetch} accessibilityLabel="Actualiser" accessibilityRole="button" hitSlop={12}>
        <Ionicons name="refresh" size={24} color="#172342" />
      </Pressable>
    </View>
    <ScrollView contentContainerStyle={s.list}>
      {isError ? <Text style={s.error}>Trajets indisponibles. Actualisez pour réessayer.</Text> :
        !currentData ? <ActivityIndicator /> : !currentData.length ? <Text>Aucun trajet invité associé.</Text> :
        currentData.map(row => <View key={row.bookingId} style={s.block}>
          <Text style={s.hint}>{new Date(row.pickedUpAt).toLocaleString('fr-FR')} · Invité {row.guestId.slice(0,8).toUpperCase()}</Text>
          <Text style={s.place}>●  {row.origin}</Text>
          <Text style={s.place}>■  {row.destination}</Text>
          {row.active ? <Actions row={row} accountId={accountId} /> : <Text style={s.hint}>Trajet terminé</Text>}
        </View>)}
    </ScrollView>
  </SafeAreaView>;
}

function Actions({ row, accountId }: { row: GuestRow; accountId: string }) {
  const focused = useIsFocused();
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  React.useEffect(() => {
    const sub = AppState.addEventListener('change', state => setForeground(state === 'active'));
    return () => sub.remove();
  }, []);
  const scope = { accountId, bookingId: row.bookingId };
  const [ended, setEnded] = useState(false);
  const { currentData: ride, isError, refetch } = useGuestRideQuery(scope, {
    skip: !focused || !foreground || ended, pollingInterval: 10000, refetchOnMountOrArgChange: true,
  });
  const [run, { isLoading }] = useGuestRideActionMutation();
  const [error, setError] = useState('');
  const [quote, setQuote] = useState<GuestQuote>();
  const sending = useRef(false);
  React.useEffect(() => { if (ride?.phase === 'ended') setEnded(true); }, [ride?.phase]);
  const act = async (command: GuestCommand) => {
    if (sending.current || isError || !ride || ride.phase === 'ended') return;
    sending.current = true;
    setError('');
    try {
      const result = await run({ ...scope, ...command }).unwrap();
      if ('quoteId' in result) setQuote(result);
      else {
        setQuote(undefined);
        if (result.phase === 'ended') setEnded(true);
        else await refetch();
      }
    } catch (e) {
      setError(getApiErrorMessage(e, 'Action non confirmée. Actualisez le trajet.'));
    } finally { sending.current = false; }
  };
  if (ended || ride?.phase === 'ended') return <Text style={s.hint}>Trajet terminé</Text>;
  if (isError) return <Pressable style={s.secondary} onPress={refetch}><Text>Actualiser le trajet</Text></Pressable>;
  if (!ride) return <ActivityIndicator />;
  const p = ride.pause;
  const button = (label: string, command: GuestCommand, secondary = false) =>
    <Pressable style={secondary ? s.secondary : s.primary} disabled={isLoading} accessibilityRole="button" onPress={() => void act(command)}>
      <Text style={[s.action, !secondary && s.white]}>{label}</Text>
    </Pressable>;
  return <>
    {p?.response === 'pending' ? <>
      <Text style={s.place}>{p.emergency ? 'Arrêt d’urgence demandé' : 'Le conducteur demande une pause'}</Text>
      {button('Confirmer l’arrêt', { action: 'confirm', requestId: p.id })}
      {button('Refuser', { action: 'reject', requestId: p.id }, true)}
    </> : ride.phase === 'paused' && p?.response === 'confirmed' && p.decision !== 'stop' ? <>
      {p.decision === 'wait' ? <Text style={s.hint}>En attente de la reprise</Text> :
        button('Attendre la reprise', { action: 'wait', requestId: p.id })}
      {p.emergency && <Text style={s.hint}>Après votre descente, le demandeur pourra valider le prix d’un véhicule de secours.</Text>}
      {quote?.requestId === p.id ?
        button('Confirmer la descente · ' + quote.amount.toLocaleString('fr-FR') + ' FC',
          { action: 'stop', requestId: p.id, quoteId: quote.quoteId }, true) :
        button('Voir le prix pour descendre', { action: 'quote', requestId: p.id }, true)}
    </> : p ? <Text style={s.hint}>{p.decision ? 'En attente de la reprise' : 'Réponse envoyée'}</Text> :
      ride.pendingId ? button('Retirer ma demande de descente', { action: 'withdraw', requestId: ride.pendingId }, true) :
      <>{button('Demander un arrêt d’urgence', { action: 'emergency' })}
      <Text style={s.hint}>Le conducteur reçoit la demande. Le trajet parcouru reste dû.</Text></>}
    {isLoading && <ActivityIndicator />}
    {!!error && <Text style={s.error} accessibilityLiveRegion="polite">{error}</Text>}
  </>;
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#fff' },
  top: { padding: 20, flexDirection: 'row', gap: 14, alignItems: 'center' },
  title: { flex: 1, fontSize: 20, fontWeight: '700', color: '#172342' },
  list: { paddingHorizontal: 20, paddingBottom: 36 },
  block: { paddingVertical: 20, borderTopWidth: 1, borderTopColor: '#E1E5EF', gap: 12 },
  hint: { fontSize: 14, color: '#566579' },
  place: { fontSize: 17, fontWeight: '600', color: '#172342' },
  primary: { padding: 16, borderRadius: 28, backgroundColor: '#BD3713', alignItems: 'center' },
  secondary: { padding: 16, borderRadius: 28, backgroundColor: '#F1F4F7', alignItems: 'center' },
  action: { fontSize: 16, textAlign: 'center', fontWeight: '700', color: '#172342' },
  white: { color: 'white' },
  error: { color: '#A21722', padding: 10 },
});
