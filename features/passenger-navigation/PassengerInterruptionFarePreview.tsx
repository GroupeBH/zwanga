import { Colors } from '@/constants/styles';
import { useGetPassengerStopEstimateQuery } from '@/store/api/passengerStopEstimateApi';
import type { Booking } from '@/types';
import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { getInterruptionFareBase, isPassengerStopRange, isValidPassengerFarePreview } from './interruptionFarePreview';

interface Props {
  booking: Booking;
  coordinates: { latitude: number; longitude: number } | null;
  onReasonChange?: (reason: 'emergency' | 'other') => void;
}
const numbers = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
const money = (amount: number) => `${numbers.format(amount)} FC`;

/** Content of the existing ride dialog; no extra native modal or GPS subscription. */
export function PassengerInterruptionFarePreview({ booking, onReasonChange }: Props) {
  const { height } = useWindowDimensions();
  const [detailsVisible, setDetailsVisible] = useState(false);
  const [urgent, setUrgent] = useState(false);
  const base = getInterruptionFareBase(booking);
  const { currentData, isFetching, isError, refetch } = useGetPassengerStopEstimateQuery(
    booking.id,
    { skip: base.initialAmount === 0, refetchOnMountOrArgChange: true, refetchOnFocus: false, refetchOnReconnect: false },
  );
  const data = !isFetching && !isError ? currentData : undefined;
  const quote = isValidPassengerFarePreview(data, booking.id) ? data : null;
  const range = isPassengerStopRange(data, booking.id) ? data : null;
  const estimate = quote ?? range;
  const minimum = estimate?.minimumAmount ?? base.minimumAmount;
  const initial = estimate?.originalPassengerAmount ?? base.initialAmount;
  const passengerFix = quote?.estimateSource === 'passenger';

  return <ScrollView style={{ maxHeight: height * 0.42 }} contentContainerStyle={styles.content} bounces={false}>
    {onReasonChange && <TouchableOpacity
      accessibilityRole="switch" accessibilityLabel="Arrêt d’urgence"
      accessibilityHint="Choisit le motif uniquement. Appuyez ensuite sur Demander l’arrêt pour envoyer la demande."
      accessibilityState={{ checked: urgent }} aria-checked={urgent} activeOpacity={0.8}
      style={[styles.reason, urgent && styles.reasonSelected]}
      onPress={() => { const value = !urgent; setUrgent(value); onReasonChange(value ? 'emergency' : 'other'); }}>
      <View style={styles.reasonContent} pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Ionicons name={urgent ? 'alert-circle' : 'alert-circle-outline'} size={24} color={styles.reasonTitle.color} />
        <View style={styles.reasonCopy}>
          <Text style={styles.reasonTitle}>Arrêt d’urgence</Text>
          <Text style={styles.reasonHint}>{urgent ? 'Sélectionné · à confirmer' : 'À signaler au conducteur'}</Text>
        </View>
        <Switch accessible={false} focusable={false} value={urgent}
          trackColor={{ false: Colors.gray[600], true: styles.reasonTitle.color }}
          thumbColor={Colors.white} ios_backgroundColor={Colors.gray[600]} />
      </View>
    </TouchableOpacity>}
    <Text style={styles.explanation}>Le conducteur doit confirmer l’arrêt. Descendez dans un lieu sûr.</Text>
    {booking.numberOfSeats > 1 && <Text style={styles.detail}>Pour les {booking.numberOfSeats} personnes de votre réservation uniquement.</Text>}
    <View style={styles.estimate}>
      <Text style={styles.label}>Coût estimé de votre course</Text>
      {initial === 0 ? <Text style={styles.amount}>Gratuit</Text> : quote ?
        <Text style={styles.amount}>{money(quote.passengerAmount)}</Text> : range ?
        <Text style={styles.amount}>{range.minimumAmount === range.originalPassengerAmount
          ? money(range.minimumAmount) : `${money(range.minimumAmount)} à ${money(range.originalPassengerAmount)}`}</Text> : isFetching ? <View style={styles.loading}>
        <ActivityIndicator size="small" color={Colors.primary} />
        <Text style={styles.detail}>Calcul en cours…</Text>
      </View> : <Text style={styles.detail}>Estimation indisponible. Vous pouvez demander l’arrêt.</Text>}
      {passengerFix && <Text style={styles.detail}>Estimation indicative selon votre position. En attente du GPS du conducteur.</Text>}
      {range && <Text style={styles.detail}>Distance à confirmer. Vous pouvez déjà demander l’arrêt.</Text>}
      {initial !== 0 && !isFetching && (!quote || passengerFix) &&
        <TouchableOpacity onPress={() => void refetch()} accessibilityRole="button" style={styles.retry}>
          <Text style={styles.retryText}>{estimate ? 'Actualiser le montant' : 'Réessayer'}</Text>
        </TouchableOpacity>}
      {initial !== 0 && !range && <Text style={styles.detail}>{minimum === null ? 'Minimum standard de 1 500 FC, plafonné au prix initial.' : `Minimum inclus : ${money(minimum)}.`}</Text>}
      {!!estimate?.waitingFeeAmount && <Text style={styles.detail}>{money(estimate.waitingFeeAmount)} d’attente déjà inclus.</Text>}
      <Text style={styles.detail}>{estimate && estimate.prepaidAmount > 0 ? 'Déjà payé · aucun second paiement.' : 'Aucun paiement maintenant.'}</Text>
    </View>
    {initial !== 0 && <>
      <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: detailsVisible }}
        style={styles.retry} onPress={() => setDetailsVisible(value => !value)}>
        <Text style={styles.retryText}>{detailsVisible ? 'Masquer le détail' : 'Détail du calcul'}</Text>
      </TouchableOpacity>
      {detailsVisible && <View style={styles.estimate}>
        {initial !== null && <Text style={styles.detail}>Prix initial : {money(initial)} · total pour {booking.numberOfSeats} place{booking.numberOfSeats > 1 ? 's' : ''}.</Text>}
        <Text style={styles.detail}>Le minimum est inclus, pas ajouté. Le total ne dépasse jamais le prix initial.</Text>
        {quote && <Text style={styles.detail}>{numbers.format(quote.travelledDistanceMeters / 1000)} km sur {numbers.format(quote.plannedDistanceMeters / 1000)} km parcourus.</Text>}
        {estimate && estimate.prepaidAmount > 0 && <Text style={styles.detail}>Déjà payé : {money(estimate.prepaidAmount)}. L’éventuelle différence sera créditée en jetons.</Text>}
        <Text style={styles.detail}>Le montant final dépend de la position du conducteur à la confirmation de l’arrêt.</Text>
      </View>}
    </>}
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { gap: 8, paddingBottom: 4 },
  explanation: { color: Colors.gray[600], fontSize: 14, lineHeight: 20 },
  label: { color: Colors.gray[700], fontSize: 13, fontWeight: '600' },
  reason: { minHeight: 64, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: '#B91C1C', backgroundColor: '#FFF1F0' },
  reasonSelected: { backgroundColor: '#FEE2E2' },
  reasonContent: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  reasonCopy: { flex: 1, minWidth: 0, gap: 2 },
  reasonTitle: { color: '#B91C1C', fontSize: 16, lineHeight: 21, fontWeight: '700' },
  reasonHint: { color: Colors.gray[700], fontSize: 12, lineHeight: 17 },
  detail: { color: Colors.gray[600], fontSize: 12, lineHeight: 18 },
  estimate: { gap: 5 },
  amount: { color: Colors.gray[900], fontSize: 26, fontWeight: '800' },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  retry: { minHeight: 44, justifyContent: 'center' },
  retryText: { color: Colors.primary, fontSize: 13, fontWeight: '700' },
});
