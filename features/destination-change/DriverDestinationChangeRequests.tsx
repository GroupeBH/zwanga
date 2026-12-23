import type { DriverRideAction, DriverRideActions } from '@/features/driver-navigation/driverRideActions';
import { Colors } from '@/constants/styles';
import { displayReadOptions, useDisplayReadsEnabled } from '@/hooks/useDisplayReads';
import { getTokenSessionVersion } from '@/services/tokenSession';
import { useDecideBookingDestinationChangeMutation, useGetBookingDestinationChangeQuery } from '@/store/api/destinationChangeApi';
import type { Booking } from '@/types';
import { getApiErrorMessage } from '@/utils/errorHelpers';
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import {
  DRIVER_REJECTION_REASONS, driverDestinationChangePollMs, driverPendingDestinationChange, fareDifference,
  formatCountdown, formatFare, isOnboardBooking, remainingSeconds,
} from './destinationChangeModel';

interface Props {
  actions?: DriverRideActions;
  bookings: Booking[] | undefined;
  /** Ongoing trip, focused screen and live data. */
  active: boolean;
  onPendingChange?: (pending: boolean) => void;
}

/** One watcher per onboard passenger: a request can only come from someone already in the vehicle. */
export function DriverDestinationChangeRequests({ actions, bookings, active, onPendingChange }: Props) {
  const onboard = useMemo(() => (bookings ?? []).filter(isOnboardBooking), [bookings]);
  const pollMs = driverDestinationChangePollMs(onboard.length);
  const [pending, setPending] = useState<string[]>([]);
  const hasPending = active && onboard.some(booking => pending.includes(booking.id));
  const report = useRef(onPendingChange);
  report.current = onPendingChange;
  useEffect(() => { report.current?.(hasPending); }, [hasPending]);
  useEffect(() => () => report.current?.(false), []);
  if (!active || !onboard.length) return null;
  return <View testID="driver-destination-changes" style={hasPending ? styles.list : undefined}>
    {onboard.map(booking => <DriverDestinationChangeCard key={booking.id} action={actions?.[booking.id]} booking={booking} pollMs={pollMs}
      onPending={value => setPending(current => value === current.includes(booking.id) ? current
        : value ? [...current, booking.id] : current.filter(id => id !== booking.id))} />)}
  </View>;
}

function DriverDestinationChangeCard({ action, booking, pollMs, onPending }: { action?: DriverRideAction; booking: Booking; pollMs: number; onPending: (pending: boolean) => void }) {
  const enabled = useDisplayReadsEnabled(true);
  const legacy = useGetBookingDestinationChangeQuery(booking.id, displayReadOptions(enabled && !action, pollMs));
  const currentData = action ? action.destinationChange : legacy.currentData;
  const isError = !action && legacy.isError;
  const [decide] = useDecideBookingDestinationChangeMutation();
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<'accept' | 'reject' | null>(null);
  const [refusing, setRefusing] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ id: string; message: string; error: boolean } | null>(null);
  // Answered here: hidden at once, without waiting for the status to be read again.
  const [answeredId, setAnsweredId] = useState<string | null>(null);
  const pendingChange = enabled && !isError ? driverPendingDestinationChange(currentData, booking.id, now) : null;
  const change = pendingChange && pendingChange.id !== answeredId ? pendingChange : null;
  const changeId = change?.id ?? null;
  const key = `${getTokenSessionVersion()}:${booking.id}:${changeId}`;
  const live = useRef(key);
  live.current = key;
  const mounted = useRef(true);
  const working = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const reportPending = useRef(onPending);
  reportPending.current = onPending;
  useEffect(() => { reportPending.current(Boolean(changeId)); }, [changeId]);
  useEffect(() => () => reportPending.current(false), []);
  useEffect(() => { setRefusing(false); setReason(null); }, [changeId]);
  useEffect(() => {
    if (!notice || changeId) return;
    const timer = setTimeout(() => setNotice(null), 12_000);
    return () => clearTimeout(timer);
  }, [notice, changeId]);
  const expiresAt = currentData?.status === 'pending_driver' ? currentData.expiresAt : null;
  useEffect(() => {
    if (!expiresAt) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [expiresAt]);

  const answer = async (accept: boolean) => {
    if (!change || working.current) return;
    const started = key;
    const current = () => mounted.current && live.current === started;
    working.current = true; setBusy(accept ? 'accept' : 'reject'); setNotice(null);
    try {
      const result = await decide({ bookingId: booking.id, accept, ...(accept || !reason ? {} : { reason }) }).unwrap();
      if (!mounted.current) return;
      setAnsweredId(change.id);
      // The server answers "expired" instead of applying a price computed from an outdated vehicle position.
      setNotice(result?.status === 'expired'
        ? { id: change.id, error: true, message: 'Cette demande a expiré : le véhicule a trop avancé. Le passager doit la refaire. Rien n’a été modifié.' }
        : { id: change.id, error: false, message: accept
          ? `Nouvelle destination acceptée. Prix : ${formatFare(change.proposedPassengerAmount)}, à encaisser à l’arrivée.`
          : 'Demande refusée. La destination et le prix restent inchangés.' });
    } catch (error) {
      if (current()) setNotice({ id: change.id, error: true,
        message: getApiErrorMessage(error, 'Votre réponse n’a pas pu être envoyée. Vérifiez la demande puis réessayez.') });
    } finally { working.current = false; if (mounted.current) setBusy(null); }
  };

  if (!change) {
    // Outcome of the answer just given; a later request replaces it.
    return notice ? <Text accessibilityLiveRegion="polite" style={[styles.outcome, notice.error && styles.error]}>{notice.message}</Text> : null;
  }
  const difference = fareDifference(change.proposedPassengerAmount - change.previousPassengerAmount);
  const disabled = busy !== null;
  return <View style={styles.card}>
    <View style={styles.heading}>
      <Ionicons name="swap-horizontal-outline" size={22} color={Colors.primaryDark} />
      <Text style={styles.title}>Changement de destination demandé</Text>
      <Text accessibilityLabel={`Temps restant pour répondre : ${formatCountdown(remainingSeconds(change.expiresAt, now))}`}
        style={styles.countdown}>{formatCountdown(remainingSeconds(change.expiresAt, now))}</Text>
    </View>
    <Text style={styles.name} numberOfLines={1}>{booking.passengerName || 'Passager'}</Text>
    <Text style={styles.destination} numberOfLines={3}>Nouvelle destination : {change.proposedDestination}</Text>
    {change.proposedDestinationReference && <Text style={styles.detail} numberOfLines={2}>Repère : {change.proposedDestinationReference}</Text>}
    <Text style={styles.fare}>Nouveau prix : {formatFare(change.proposedPassengerAmount)}</Text>
    <Text style={styles.detail}>Ancien prix : {formatFare(change.previousPassengerAmount)} · {difference.label}</Text>
    {refusing && <View style={styles.reasons}>
      <Text style={styles.detail}>Motif (facultatif)</Text>
      {DRIVER_REJECTION_REASONS.map(item => <TouchableOpacity key={item} accessibilityRole="radio" disabled={disabled}
        accessibilityState={{ checked: reason === item, disabled }} style={[styles.reason, reason === item && styles.reasonSelected]}
        onPress={() => setReason(current => current === item ? null : item)}>
        <Ionicons name={reason === item ? 'radio-button-on' : 'radio-button-off'} size={18} color={Colors.gray[700]} />
        <Text style={styles.reasonText}>{item}</Text>
      </TouchableOpacity>)}
    </View>}
    {notice?.id === change.id && notice.error && <Text accessibilityRole="alert" style={[styles.detail, styles.error]}>{notice.message}</Text>}
    <View style={styles.actions}>
      {refusing ? <>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Revenir à la demande sans refuser" disabled={disabled} style={[styles.button, styles.reject, disabled && styles.disabled]}
          onPress={() => setRefusing(false)}>
          <Text style={[styles.buttonText, styles.neutralText]}>Retour</Text>
        </TouchableOpacity>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Confirmer le refus du changement de destination"
          accessibilityState={{ disabled, busy: busy === 'reject' }} disabled={disabled}
          style={[styles.button, styles.confirmReject, disabled && styles.disabled]} onPress={() => { void answer(false); }}>
          {busy === 'reject' && <ActivityIndicator size="small" color={Colors.white} />}
          <Text style={[styles.buttonText, styles.acceptText]}>Confirmer le refus</Text>
        </TouchableOpacity>
      </> : <>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Refuser le changement de destination"
          accessibilityState={{ disabled }} disabled={disabled} style={[styles.button, styles.reject, disabled && styles.disabled]}
          onPress={() => setRefusing(true)}>
          <Ionicons name="close" size={18} color={Colors.danger} />
          <Text style={[styles.buttonText, styles.rejectText]}>Refuser</Text>
        </TouchableOpacity>
        <TouchableOpacity accessibilityRole="button"
          accessibilityLabel={`Accepter la nouvelle destination au prix de ${formatFare(change.proposedPassengerAmount)}`}
          accessibilityState={{ disabled, busy: busy === 'accept' }} disabled={disabled}
          style={[styles.button, styles.accept, disabled && styles.disabled]} onPress={() => { void answer(true); }}>
          {busy === 'accept' ? <ActivityIndicator size="small" color={Colors.white} /> : <Ionicons name="checkmark" size={18} color={Colors.white} />}
          <Text style={[styles.buttonText, styles.acceptText]}>Accepter</Text>
        </TouchableOpacity>
      </>}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  list: { gap: 8 },
  card: { padding: 12, gap: 5, backgroundColor: Colors.white, borderWidth: 1, borderColor: '#FFD8C6', borderRadius: 18 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, color: Colors.primaryDark, fontSize: 13, fontWeight: '700' },
  countdown: { color: Colors.gray[900], fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  name: { color: Colors.gray[900], fontSize: 16, fontWeight: '700' },
  destination: { color: Colors.gray[900], fontSize: 14, lineHeight: 20 },
  fare: { color: Colors.gray[900], fontSize: 17, fontWeight: '700' },
  detail: { color: Colors.gray[600], fontSize: 13, lineHeight: 18 },
  outcome: { color: Colors.gray[800], fontSize: 13, lineHeight: 18 },
  error: { color: Colors.dangerDark },
  reasons: { gap: 4 },
  reason: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, borderRadius: 10 },
  reasonSelected: { backgroundColor: Colors.gray[100] },
  reasonText: { flex: 1, color: Colors.gray[800], fontSize: 14 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  button: { flex: 1, minWidth: 110, minHeight: 44, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 10,
    flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6 },
  buttonText: { fontSize: 14, fontWeight: '700', flexShrink: 1 },
  reject: { borderWidth: 1, borderColor: '#F6CDCF' },
  rejectText: { color: Colors.danger },
  neutralText: { color: Colors.gray[800] },
  confirmReject: { backgroundColor: Colors.danger },
  accept: { backgroundColor: Colors.primary },
  acceptText: { color: Colors.white },
  disabled: { opacity: 0.6 },
});
