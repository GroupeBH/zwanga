import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAppSelector } from '@/store/hooks';
import { useConfirmRescueMutation, useRescuePriceQuery } from '@/store/api/guestRidesApi';
import { getTripRequestDetailHref } from '@/utils/requestNavigation';
import { getApiErrorMessage } from '@/utils/errorHelpers';

const money = (amount: number) => amount.toLocaleString('fr-FR') + ' FC';

export default function RideRescueScreen() {
  const accountId = useAppSelector(state => state.auth.user?.id);
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!accountId || typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return <SafeAreaView><Text>Trajet indisponible</Text></SafeAreaView>;
  return <Rescue key={accountId + id} accountId={accountId} bookingId={id} />;
}

function Rescue(scope: { accountId: string; bookingId: string }) {
  const router = useRouter();
  const { currentData, refetch, isError, isFetching, error } = useRescuePriceQuery(scope, { refetchOnMountOrArgChange: true });
  const [send, { isLoading }] = useConfirmRescueMutation();
  const [message, setMessage] = useState('');
  const [expired, setExpired] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(true);
  const quote = currentData && 'quoteId' in currentData ? currentData : null;
  const previous = currentData && 'requestId' in currentData ? currentData.requestId : null;
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (!quote) return;
    const remaining = Date.parse(quote.expiresAt) - Date.now();
    setExpired(!(remaining > 0));
    if (remaining > 0) {
      const timer = setTimeout(() => setExpired(true), remaining);
      return () => clearTimeout(timer);
    }
  }, [quote]);

  const confirm = async () => {
    if (!quote || isError || isFetching || lock.current || expired) return;
    if (!(Date.parse(quote.expiresAt) > Date.now())) { setExpired(true); return; }
    lock.current = true;
    try {
      const { requestId } = await send({ ...scope, quoteId: quote.quoteId }).unwrap();
      if (mounted.current) router.replace(getTripRequestDetailHref(requestId));
    } catch (e) {
      if (mounted.current) setMessage(getApiErrorMessage(e, 'Recherche non confirmée. Vérifiez la demande.'));
    } finally { lock.current = false; }
  };
  return <SafeAreaView style={s.page}>
    <View style={s.head}>
      <Pressable onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/trips')}
        accessibilityRole="button" accessibilityLabel="Retour" hitSlop={12}>
        <Ionicons name="arrow-back" size={26} color="#172342" />
      </Pressable>
      <Text style={s.title}>Véhicule de secours</Text>
    </View>
    <ScrollView contentContainerStyle={s.body}>
      {isFetching ? <ActivityIndicator size="large" color="#C84008" /> : previous ?
        <Pressable style={s.cta} onPress={() => router.replace(getTripRequestDetailHref(previous))}>
          <Text style={s.label}>Suivre la recherche</Text></Pressable> :
        isError || !quote || message || expired ? <>
          <Text accessibilityLiveRegion="polite" style={s.info}>{message || (expired ? 'Tarif expiré.' :
            getApiErrorMessage(error, 'Impossible de vérifier le trajet interrompu.'))}</Text>
          <Pressable style={s.cta} onPress={() => { setMessage(''); void refetch(); }}><Text style={s.label}>Actualiser</Text></Pressable>
        </> : <>
          <Text style={s.info}>{quote.guest ? 'Pour votre invité' : 'Pour vous'} · {quote.seats} place{quote.seats > 1 ? 's' : ''}</Text>
          <Text style={s.title}>Du point d’arrêt à {quote.destination}</Text>
          <Text style={s.info}>Partie déjà parcourue · {money(quote.previous)}</Text>
          <View style={s.price}>
            <Text style={s.info}>Nouveau trajet · {quote.paymentMode === 'points' ? 'Jetons' : quote.paymentMode === 'electronic' ? 'Mobile Money' : 'Cash'}</Text>
            <Text style={s.amount}>{money(quote.total)}</Text>
          </View>
          <Text style={s.info}>Recherche immédiate à proximité. Après 3 min sans conducteur confirmé, Zwanga alerte le support.</Text>
          <Pressable accessibilityRole="button" disabled={isLoading} style={s.cta} onPress={confirm}>
            {isLoading ? <ActivityIndicator color="white" /> : <Text style={s.label}>Confirmer et chercher · {money(quote.total)}</Text>}
          </Pressable>
        </>}
    </ScrollView>
  </SafeAreaView>;
}
const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: 'white' },
  head: { flexDirection: 'row', gap: 18, alignItems: 'center', padding: 20 },
  title: { color: '#172342', fontSize: 21, fontWeight: '700' },
  body: { padding: 20, gap: 20 },
  info: { fontSize: 16, lineHeight: 23, color: '#536078' },
  price: { paddingVertical: 20, borderColor: '#DFE4EB', borderTopWidth: 1, borderBottomWidth: 1 },
  amount: { fontSize: 34, fontWeight: '800', color: '#172342', marginTop: 6 },
  cta: { backgroundColor: '#C84008', padding: 17, alignItems: 'center', borderRadius: 28 },
  label: { color: 'white', fontWeight: '700', fontSize: 17, textAlign: 'center' },
});
