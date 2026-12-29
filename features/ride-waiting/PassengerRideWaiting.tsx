import { Colors } from '@/constants/styles';
import type { usePassengerRideWaiting } from '@/hooks/ride-waiting/usePassengerRideWaiting';
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { formatFare, runningWaitText, termsSentence, waitFeeOutcome } from './rideWaitingModel';

export const PASSENGER_STOP_NOTES = ['Achat rapide', 'Récupérer quelque chose', 'Besoin personnel'] as const;

interface Props { model: ReturnType<typeof usePassengerRideWaiting> }

/**
 * What costs money or awaits an answer right now: the driver waiting at the pickup point, a stop requested or running,
 * and the outcome of the last stop. Shown above the ordinary actions of the ride screen; empty when nothing is open.
 */
export function PassengerRideWaitingStatus({ model }: Props) {
  const { stop, pickup, result, busy } = model;
  const pickupWait = pickup ? runningWaitText(pickup.startedAt, model.now, pickup.terms, 'passenger') : null;
  const stopWait = stop?.status === 'active' && stop.startedAt ? runningWaitText(stop.startedAt, model.now, stop.terms, 'passenger') : null;
  const working = busy !== null;
  if (!pickupWait && !model.settledPickup && !result && !stop && !model.error) return null;
  return <View testID="passenger-ride-waiting" style={styles.container}>
    {/* No live region on a card whose timer changes every second: a screen reader would announce it without end. */}
    {pickupWait && <View style={[styles.card, pickupWait.paid ? styles.paid : styles.info]}>
      <Ionicons name="time-outline" size={22} color={pickupWait.paid ? Colors.dangerDark : Colors.warningDark} />
      <View style={styles.copy}>
        <Text style={styles.title}>Votre conducteur vous attend · {pickupWait.elapsed}</Text>
        <Text style={styles.text}>{pickupWait.text}</Text>
        <Text style={styles.text}>Le compteur s’arrête dès que votre embarquement est validé.</Text>
      </View>
    </View>}

    {model.settledPickup && <Text style={styles.text} accessibilityLiveRegion="polite">
      Attente à l’embarquement · {waitFeeOutcome(model.settledPickup, 'passenger')}
    </Text>}

    {result && <View style={[styles.card, result.tone === 'success' ? styles.success : styles.info]} accessibilityLiveRegion="polite">
      <Ionicons name={result.tone === 'success' ? 'checkmark-circle-outline' : 'alert-circle-outline'} size={22}
        color={result.tone === 'success' ? Colors.successDark : Colors.warningDark} />
      <View style={styles.copy}>
        <Text style={styles.title}>{result.title}</Text>
        <Text style={styles.text}>{result.message}</Text>
        <TouchableOpacity accessibilityRole="button" style={styles.link} onPress={model.dismissResult}>
          <Text style={styles.linkText}>Compris</Text>
        </TouchableOpacity>
      </View>
    </View>}

    {stop?.status === 'requested' && <View style={[styles.card, styles.info]} accessibilityLiveRegion="polite">
      <Ionicons name="hourglass-outline" size={22} color={Colors.warningDark} />
      <View style={styles.copy}>
        <Text style={styles.title}>Arrêt demandé · en attente du conducteur</Text>
        <Text style={styles.text}>{model.requestExpired ? 'Délai écoulé. Vérification de la réponse…'
          : `Le compteur ne démarre que lorsque le conducteur arrête le véhicule : ${termsSentence(stop.terms)}.`}</Text>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Annuler ma demande d’arrêt"
          accessibilityState={{ disabled: working, busy: busy === 'cancel' }} disabled={working}
          style={[styles.secondary, working && styles.disabled]} onPress={() => { void model.cancelRequest(); }}>
          {busy === 'cancel' && <ActivityIndicator size="small" color={Colors.danger} />}
          <Text style={styles.secondaryText}>{busy === 'cancel' ? 'Annulation…' : 'Annuler la demande'}</Text>
        </TouchableOpacity>
      </View>
    </View>}

    {stopWait && <View style={[styles.card, stopWait.paid ? styles.paid : styles.info]}>
      <Ionicons name="pause-circle-outline" size={22} color={stopWait.paid ? Colors.dangerDark : Colors.warningDark} />
      <View style={styles.copy}>
        <Text style={styles.title}>Arrêt en cours · {stopWait.elapsed}</Text>
        <Text style={styles.text}>{stopWait.text}</Text>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Je suis de retour dans le véhicule"
          accessibilityHint="Arrête le compteur de l’arrêt." accessibilityState={{ disabled: working, busy: busy === 'end' }}
          disabled={working} style={[styles.primary, working && styles.disabled]} onPress={() => { void model.endStop(); }}>
          {busy === 'end' ? <ActivityIndicator size="small" color={Colors.white} /> : <Ionicons name="checkmark" size={18} color={Colors.white} />}
          <Text style={styles.primaryText}>{busy === 'end' ? 'Enregistrement…' : 'Je suis de retour'}</Text>
        </TouchableOpacity>
      </View>
    </View>}

    {model.error && <Text accessibilityRole="alert" style={styles.error}>{model.error}</Text>}
  </View>;
}

/**
 * The second step of a stop request (conditions, optional reason, send), the waiting fees already included in the price,
 * and the retry when the state is unknown. The request itself starts from the action tile of the ride panel with one tap. The reason editor is optional.
 */
export function PassengerRideWaitingActions({ model }: Props) {
  const [note, setNote] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (!model.confirming) { setNote(null); setExpanded(false); }
  }, [model.confirming]);
  const { waiting, busy } = model;
  const terms = waiting?.terms;
  const working = busy !== null;
  const total = waiting && waiting.totalFeeAmount > 0 ? waiting.totalFeeAmount : 0;
  if (!(model.canRequest && terms) && !total && !model.statusUnavailable) return null;
  return <View testID="passenger-ride-waiting-actions" style={styles.container}>
    {model.canRequest && !model.confirming && terms && <TouchableOpacity accessibilityRole="button"
      accessibilityHint="Ajouter un motif avant de demander l’arrêt" disabled={working} onPress={model.openRequest}
      style={styles.reason}>
      <Text style={[styles.text, { flex: 1 }]}>Arrêt · {terms.maxBillableMinutes && terms.ratePerMinute
        ? `${terms.freeMinutes ? `${terms.freeMinutes} min offertes · ` : ''}${formatFare(terms.ratePerMinute)}/min · max. ${formatFare(terms.maxBillableMinutes * terms.ratePerMinute)}`
        : 'Sans frais d’attente'}</Text>
      <Text style={styles.linkText}>Motif</Text>
    </TouchableOpacity>}
    {model.canRequest && model.confirming && terms && <View style={[styles.card, styles.confirm]}>
      <View style={styles.copy}>
        <Text style={styles.stopTitle}>Arrêt temporaire</Text>
        <Text style={styles.title}>
          {terms.maxBillableMinutes && terms.ratePerMinute
            ? `${terms.freeMinutes ? `${terms.freeMinutes} min gratuite${terms.freeMinutes > 1 ? 's' : ''}, puis ` : ''}${formatFare(terms.ratePerMinute)}/min · max. ${formatFare(terms.maxBillableMinutes * terms.ratePerMinute)}`
            : 'Sans frais d’attente'}
        </Text>
        <Text style={styles.text}>Le conducteur lance le compteur à l’arrêt.</Text>
        <TouchableOpacity accessibilityRole="button" disabled={working} style={styles.reason}
          accessibilityState={{ expanded, disabled: working }} onPress={() => setExpanded(value => !value)}>
          <Text style={styles.reasonText}>{note ? `Motif · ${note}` : 'Ajouter un motif (facultatif)'}</Text>
          <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={Colors.gray[700]} />
        </TouchableOpacity>
        {expanded && <View style={styles.notes}>
          {PASSENGER_STOP_NOTES.map(item => <TouchableOpacity key={item} accessibilityRole="radio" disabled={working}
            accessibilityState={{ checked: note === item, disabled: working }} style={[styles.note, note === item && styles.noteSelected]}
            onPress={() => { setNote(current => current === item ? null : item); setExpanded(false); }}>
            <Text style={styles.noteText}>{item}</Text>
          </TouchableOpacity>)}
        </View>}
        <View style={styles.actions}>
          <TouchableOpacity accessibilityRole="button" disabled={working} style={[styles.back, working && styles.disabled]}
            onPress={model.closeRequest}>
            <Text style={styles.neutralText}>Retour</Text>
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Envoyer la demande d’arrêt au conducteur"
            accessibilityState={{ disabled: working, busy: busy === 'request' }} disabled={working}
            style={[styles.primary, styles.action, working && styles.disabled]} onPress={() => { void model.confirmRequest(note ?? undefined); }}>
            {busy === 'request' && <ActivityIndicator size="small" color={Colors.white} />}
            <Text style={styles.primaryText}>{busy === 'request' ? 'Envoi…' : 'Demander l’arrêt'}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>}

    {total > 0 && <Text style={styles.total}>
      Frais d’attente inclus dans votre prix : {formatFare(total)}
    </Text>}
    {model.statusUnavailable && <TouchableOpacity accessibilityRole="button" style={styles.link} onPress={() => { void model.retryStatus(); }}>
      <Text style={styles.text}>Arrêts et attente : état indisponible. <Text style={styles.linkText}>Réessayer</Text></Text>
    </TouchableOpacity>}
  </View>;
}

const styles = StyleSheet.create({
  container: { gap: 8 },
  card: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, borderRadius: 14, borderWidth: 1 },
  info: { borderColor: Colors.warning + '44', backgroundColor: Colors.warning + '12' },
  paid: { borderColor: Colors.danger + '44', backgroundColor: Colors.danger + '0D' },
  success: { borderColor: Colors.success + '44', backgroundColor: Colors.success + '12' },
  confirm: { borderColor: Colors.gray[200], backgroundColor: Colors.white, padding: 12 },
  stopTitle: { fontSize: 17, fontWeight: '700', color: Colors.gray[900], marginBottom: 3 },
  reason: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 6 },
  reasonText: { flex: 1, fontSize: 14, color: Colors.gray[700] },
  back: { minHeight: 44, marginTop: 4, paddingHorizontal: 14, justifyContent: 'center', alignItems: 'center' },
  copy: { flex: 1, minWidth: 0, gap: 3 },
  title: { color: Colors.gray[900], fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  text: { color: Colors.gray[700], fontSize: 13, lineHeight: 18 },
  total: { color: Colors.gray[800], fontSize: 13, fontWeight: '600' },
  error: { color: Colors.dangerDark, fontSize: 13, lineHeight: 18 },
  link: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  linkText: { color: Colors.primaryDark, fontSize: 14, fontWeight: '700' },
  notes: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  note: { minHeight: 44, maxWidth: '100%', justifyContent: 'center', paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: Colors.gray[300] },
  noteSelected: { borderColor: Colors.primary, backgroundColor: Colors.primary + '14' },
  noteText: { color: Colors.gray[800], fontSize: 13 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  action: { flex: 1, minWidth: 145, backgroundColor: '#C34412' },
  primary: { minHeight: 44, marginTop: 4, borderRadius: 12, backgroundColor: Colors.primary, paddingHorizontal: 12,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  primaryText: { color: Colors.white, fontSize: 14, fontWeight: '700', flexShrink: 1 },
  secondary: { minHeight: 44, marginTop: 4, borderRadius: 12, borderWidth: 1, borderColor: Colors.danger + '33', backgroundColor: Colors.white,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 12 },
  secondaryText: { color: Colors.danger, fontSize: 14, fontWeight: '700' },
  neutralText: { color: Colors.gray[800], fontSize: 14, fontWeight: '700' },
  disabled: { opacity: 0.65 },
});
