import { Colors } from '@/constants/styles';
import { useGetPassengerInterruptionFarePreviewQuery } from '@/store/api/bookingApi';
import type { Booking } from '@/types';
import React, { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { getInterruptionFareBase, isValidPassengerFarePreview } from './interruptionFarePreview';

interface Props {
  booking: Booking;
  coordinates: { latitude: number; longitude: number } | null;
  onReasonChange?: (reason: 'emergency' | 'other') => void;
}
const numbers = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
const money = (amount: number) => `${numbers.format(amount)} FC`;

/** Content of the existing ride dialog; no extra native modal or GPS subscription. */
export function PassengerInterruptionFarePreview({ booking, coordinates, onReasonChange }: Props) {
  const { height } = useWindowDimensions();
  const [detailsVisible, setDetailsVisible] = useState(false);
  const [urgent, setUrgent] = useState(false);
  const base = getInterruptionFareBase(booking);
  const { currentData, isFetching, isError, refetch } = useGetPassengerInterruptionFarePreviewQuery(
    { bookingId: booking.id, coordinates },
    { skip: base.initialAmount === 0, refetchOnMountOrArgChange: true, refetchOnFocus: false, refetchOnReconnect: false },
  );
  const quote = !isFetching && !isError && isValidPassengerFarePreview(currentData, booking.id) ? currentData : null;
  const minimum = quote?.minimumAmount ?? base.minimumAmount;
  const initial = quote?.originalPassengerAmount ?? base.initialAmount;

  return <ScrollView style={{ maxHeight: height * 0.42 }} contentContainerStyle={styles.content} bounces={false}>
    <Text style={styles.explanation}>Le conducteur doit confirmer l’arrêt. Descendez dans un lieu sûr.</Text>
    {booking.numberOfSeats > 1 && <Text style={styles.detail}>Pour les {booking.numberOfSeats} personnes de votre réservation uniquement.</Text>}
    <View style={styles.estimate}>
      <Text style={styles.label}>Coût estimé de votre course</Text>
      {initial === 0 ? <Text style={styles.amount}>Gratuit</Text> : quote ?
        <Text style={styles.amount}>{money(quote.passengerAmount)}</Text> : isFetching ? <View style={styles.loading}>
        <ActivityIndicator size="small" color={Colors.primary} />
        <Text style={styles.detail}>Calcul en cours…</Text>
      </View> : <>
        <Text style={styles.detail}>Estimation indisponible. Vous pouvez demander l’arrêt.</Text>
        <TouchableOpacity onPress={() => void refetch()} accessibilityRole="button" style={styles.retry}>
          <Text style={styles.retryText}>Réessayer</Text>
        </TouchableOpacity>
      </>}
      {initial !== 0 && <Text style={styles.detail}>{minimum === null ? 'Minimum standard : 1 500 FC, plafonné au prix initial.' : `Minimum inclus : ${money(minimum)}.`}</Text>}
      <Text style={styles.detail}>{quote && quote.prepaidAmount > 0 ? 'Déjà payé · aucun second paiement.' : 'Aucun paiement maintenant.'}</Text>
    </View>
    {onReasonChange && <View style={styles.reason}>
      <Text style={styles.label}>Arrêt urgent</Text>
      <Switch accessibilityLabel="Signaler un arrêt urgent" value={urgent}
        trackColor={{ false: Colors.gray[300], true: Colors.primary }} onValueChange={value => {
          setUrgent(value); onReasonChange(value ? 'emergency' : 'other');
        }} />
    </View>}
    {initial !== 0 && <>
      <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: detailsVisible }}
        style={styles.retry} onPress={() => setDetailsVisible(value => !value)}>
        <Text style={styles.retryText}>{detailsVisible ? 'Masquer le détail' : 'Détail du calcul'}</Text>
      </TouchableOpacity>
      {detailsVisible && <View style={styles.estimate}>
        {initial !== null && <Text style={styles.detail}>Prix initial : {money(initial)} · total pour {booking.numberOfSeats} place{booking.numberOfSeats > 1 ? 's' : ''}.</Text>}
        <Text style={styles.detail}>Le minimum est inclus, pas ajouté. Le total ne dépasse jamais le prix initial.</Text>
        {quote && <Text style={styles.detail}>{numbers.format(quote.travelledDistanceMeters / 1000)} km sur {numbers.format(quote.plannedDistanceMeters / 1000)} km parcourus.</Text>}
        {quote && quote.prepaidAmount > 0 && <Text style={styles.detail}>Déjà payé : {money(quote.prepaidAmount)}. L’éventuelle différence sera créditée en jetons.</Text>}
        <Text style={styles.detail}>Le montant final dépendra de la position transmise avec votre demande.</Text>
      </View>}
    </>}
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { gap: 8, paddingBottom: 4 },
  explanation: { color: Colors.gray[600], fontSize: 14, lineHeight: 20 },
  label: { color: Colors.gray[700], fontSize: 13, fontWeight: '600' },
  reason: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  detail: { color: Colors.gray[600], fontSize: 12, lineHeight: 18 },
  estimate: { gap: 5 },
  amount: { color: Colors.gray[900], fontSize: 26, fontWeight: '800' },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  retry: { minHeight: 44, justifyContent: 'center' },
  retryText: { color: Colors.primary, fontSize: 13, fontWeight: '700' },
});
