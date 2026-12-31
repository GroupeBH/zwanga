import { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { requestPriceLabel, requestTotalPrice } from '@/features/trip-request/requestPriceDisplay';
import { PassengerPriceOffer } from './PassengerPriceOffers';
import type { VerifiedPrice } from './passengerOfferAlert';

type Props = {
  verified?: VerifiedPrice;
  shown: boolean;
  failed: boolean;
  offline: boolean;
  checking: boolean;
  toDriver: boolean;
  refresh: () => void;
  onClose: () => void;
  onOpen: () => void;
  silence: () => void;
  current: () => boolean;
};

// Only this label ticks. The map and the price editor do not need a per-second render.
function TimeLeft({ until }: { until: number }) {
  const remaining = () => Math.max(0, Math.ceil((until - Date.now()) / 1000));
  const [seconds, setSeconds] = useState(remaining);
  useEffect(() => {
    const update = () => setSeconds(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [until]);
  return <Text style={s.time} accessibilityLabel={`Encore ${seconds} secondes pour répondre`}>
    {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
  </Text>;
}

export function RidePriceProposal({ verified, shown, failed, offline, checking, toDriver, refresh, onClose, onOpen, silence, current }: Props) {
  const { request, offer } = verified ?? {};
  const canRespond = () => !!verified && shown && !offline && !checking && !failed && current() && Date.now() < verified.until;
  const final = offer?.negotiationStage === 'driver_final';
  const needsDetail = toDriver || offer?.requiresPassengerKyc;
  const route = [request?.departure?.name, request?.arrival?.name].filter(Boolean).join(' → ');
  return <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.backdrop}>
    <View style={s.card}>
      <View style={s.top}>
        <Text accessibilityRole="header" style={s.title}>{toDriver ? 'Prix du passager' : final ? 'Prix ferme' : 'Nouvelle offre'}</Text>
        {shown && verified && <TimeLeft until={verified.until} />}
        <Pressable accessibilityRole="button" accessibilityLabel="Fermer sans refuser l’offre" onPress={onClose} style={s.close}>
          <Text style={s.cross}>×</Text>
        </Pressable>
      </View>
      <ScrollView bounces={false} keyboardShouldPersistTaps="handled" contentContainerStyle={s.body}>
        {request && offer && <>
          {!!route && <Text numberOfLines={2} style={s.route}>{route}</Text>}
          <View style={s.total}>
            <Text style={s.meta} numberOfLines={1}>{toDriver ? 'Offre du passager' : offer.driverName || 'Conducteur'} · {request.numberOfSeats} place{request.numberOfSeats > 1 ? 's' : ''}</Text>
            <Text style={s.amount} accessibilityLiveRegion="polite">{requestPriceLabel(offer.pricePerSeat, request.numberOfSeats)}</Text>
            <Text style={s.meta}>Total du trajet{!toDriver && requestTotalPrice(request.maxPricePerSeat, request.numberOfSeats) !== null
              ? ` · Votre budget ${requestPriceLabel(request.maxPricePerSeat, request.numberOfSeats)}` : ''}</Text>
          </View>
        </>}
        {offline ? <Text style={s.meta} accessibilityLiveRegion="polite">En attente de connexion…</Text> : failed ? <View style={s.status}>
          <Text style={s.meta} accessibilityRole="alert">Impossible de vérifier l’offre.</Text>
          <Pressable accessibilityRole="button" style={s.action} onPress={refresh}><Text style={s.actionText}>Réessayer</Text></Pressable>
        </View> : (!verified || checking) && <View style={s.status}>
          <ActivityIndicator color="#BA3E0F" /><Text accessibilityLiveRegion="polite" style={s.meta}>Vérification de l’offre…</Text>
        </View>}
        {request && offer && (needsDetail ? <Pressable accessibilityRole="button" style={s.action} onPress={onOpen}>
          <Text style={s.actionText}>{toDriver ? 'Répondre au passager' : 'Voir les conditions'}</Text>
        </Pressable> : <PassengerPriceOffer request={request} offer={offer} enabled={canRespond()}
          refresh={refresh} panel={{ canRespond, silence, open: onOpen }} />)}
        {(!needsDetail || !verified) && <Pressable accessibilityRole="button" onPress={onOpen} style={s.link}>
          <Text style={s.linkText}>Voir la commande</Text>
        </Pressable>}
      </ScrollView>
    </View>
  </KeyboardAvoidingView>;
}

const s = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16, backgroundColor: 'rgba(15,23,42,0.54)' },
  card: { width: '100%', maxWidth: 420, maxHeight: '88%', borderRadius: 24, backgroundColor: 'white', padding: 18 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  title: { flex: 1, fontWeight: '800', color: '#1F2947', fontSize: 22 },
  time: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'], color: '#9B350E' },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F2F4F6' },
  cross: { fontSize: 25, color: '#344054' },
  body: { gap: 8 }, route: { color: '#344054', fontSize: 15, fontWeight: '600', marginBottom: 4 },
  total: { alignItems: 'center', backgroundColor: '#FFF3E9', padding: 14, borderRadius: 16, gap: 4 },
  amount: { color: '#1F2947', fontWeight: '800', textAlign: 'center', fontSize: 32 },
  meta: { color: '#475467', textAlign: 'center', fontSize: 14 },
  status: { gap: 12, paddingVertical: 16 },
  action: { minHeight: 48, borderRadius: 24, backgroundColor: '#CE4613', alignItems: 'center', justifyContent: 'center' },
  actionText: { color: '#FFFFFF', fontWeight: '700', fontSize: 16 },
  link: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  linkText: { color: '#344054', fontWeight: '600', fontSize: 15 },
});
