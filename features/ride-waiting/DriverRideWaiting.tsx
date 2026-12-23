import type { DriverRideAction, DriverRideActions } from '@/features/driver-navigation/driverRideActions';
import { Colors } from '@/constants/styles';
import { displayReadOptions, useDisplayReadsEnabled } from '@/hooks/useDisplayReads';
import { getTokenSessionVersion } from '@/services/tokenSession';
import {
  useDeclineBookingStopMutation, useEndBookingStopMutation, useGetBookingWaitingQuery, useStartBookingStopMutation,
} from '@/store/api/rideWaitingApi';
import type { Booking, Trip } from '@/types';
import { getApiErrorMessage } from '@/utils/errorHelpers';
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import {
  DRIVER_STOP_DECLINE_REASONS, driverWaitingPollMs, formatCountdown, isOnboardBooking, isWaitingWatchedBooking,
  runningWaitText, serverNow, stopResult, termsSentence,
} from './rideWaitingModel';

interface Props {
  actions?: DriverRideActions;
  bookings: Booking[] | undefined;
  trip: Pick<Trip, 'id' | 'status'> | null | undefined;
  /** Ongoing trip, focused screen and live data. */
  active: boolean;
  onPendingChange?: (pending: boolean) => void;
}

/** One watcher per passenger of the ongoing trip: waiting at their pickup point, then their stop requests. */
export function DriverRideWaiting({ actions, bookings, trip, active, onPendingChange }: Props) {
  const watched = useMemo(() => (bookings ?? []).filter(booking => isWaitingWatchedBooking(booking, trip)), [bookings, trip]);
  const [open, setOpen] = useState<string[]>([]);
  const hasOpen = active && watched.some(booking => open.includes(booking.id));
  const pollMs = driverWaitingPollMs(watched.length, hasOpen);
  const report = useRef(onPendingChange);
  report.current = onPendingChange;
  useEffect(() => { report.current?.(hasOpen); }, [hasOpen]);
  useEffect(() => () => report.current?.(false), []);
  if (!active || !watched.length) return null;
  return <View testID="driver-ride-waiting" style={hasOpen ? styles.list : undefined}>
    {watched.map(booking => <DriverRideWaitingCard key={booking.id} action={actions?.[booking.id]} booking={booking} tripId={trip?.id} pollMs={pollMs}
      onOpen={value => setOpen(current => value === current.includes(booking.id) ? current
        : value ? [...current, booking.id] : current.filter(id => id !== booking.id))} />)}
  </View>;
}

type Busy = 'start' | 'decline' | 'end' | null;

function DriverRideWaitingCard({ action, booking, tripId, pollMs, onOpen }: { action?: DriverRideAction; booking: Booking; tripId?: string; pollMs: number; onOpen: (open: boolean) => void }) {
  const enabled = useDisplayReadsEnabled(true);
  const legacy = useGetBookingWaitingQuery(booking.id, displayReadOptions(enabled && !action, pollMs));
  const currentData = action ? action.waiting : legacy.currentData;
  const isError = !action && legacy.isError;
  const [start] = useStartBookingStopMutation();
  const [decline] = useDeclineBookingStopMutation();
  const [end] = useEndBookingStopMutation();
  const [deviceNow, setDeviceNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<Busy>(null);
  const [refusing, setRefusing] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dismissedId, setDismissedId] = useState<string | null>(null);
  // Answered here: hidden at once, without waiting for the status to be read again.
  const [answeredId, setAnsweredId] = useState<string | null>(null);
  const waiting = enabled && !isError ? currentData ?? null : null;
  const now = serverNow(waiting, deviceNow);
  const onboard = isOnboardBooking(booking);
  const openStop = waiting?.stop ?? null;
  const requested = openStop?.status === 'requested' && openStop.id !== answeredId && openStop.expiresAt !== null &&
    Date.parse(openStop.expiresAt) > now ? openStop : null;
  const running = openStop?.status === 'active' && openStop.id !== answeredId ? openStop : null;
  const pickup = !onboard && waiting?.pickup?.status === 'waiting' ? waiting.pickup : null;
  const stopId = requested?.id ?? running?.id ?? null;
  const key = `${getTokenSessionVersion()}:${booking.id}:${stopId}`;
  const live = useRef(key);
  live.current = key;
  const mounted = useRef(true);
  const working = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const reportOpen = useRef(onOpen);
  reportOpen.current = onOpen;
  useEffect(() => { reportOpen.current(Boolean(stopId)); }, [stopId]);
  useEffect(() => () => reportOpen.current(false), []);
  useEffect(() => { setRefusing(false); setReason(null); setError(null); }, [stopId]);
  const ticking = Boolean(requested || running || pickup);
  useEffect(() => {
    if (!ticking) return;
    setDeviceNow(Date.now());
    const timer = setInterval(() => setDeviceNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [ticking]);

  const act = async (kind: Exclude<Busy, null>, fallback: string, action: () => Promise<unknown>, hide: boolean) => {
    if (!stopId || working.current) return;
    const started = key, id = stopId;
    working.current = true; setBusy(kind); setError(null);
    try {
      await action();
      if (mounted.current && hide) setAnsweredId(id);
    } catch (failure) {
      if (mounted.current && live.current === started) setError(getApiErrorMessage(failure, fallback));
    } finally { working.current = false; if (mounted.current) setBusy(null); }
  };
  const name = booking.passengerName || 'Passager';
  const disabled = busy !== null;
  const result = stopResult(waiting, now, 'driver', dismissedId);

  if (requested) return <View style={styles.card}>
    <View style={styles.heading}>
      <Ionicons name="pause-circle-outline" size={22} color={Colors.primaryDark} />
      <Text style={styles.title}>Arrêt demandé</Text>
      <Text accessibilityLabel={`Temps restant pour répondre : ${formatCountdown((Date.parse(requested.expiresAt!) - now) / 1000)}`}
        style={styles.countdown}>{formatCountdown((Date.parse(requested.expiresAt!) - now) / 1000)}</Text>
    </View>
    <Text style={styles.name} numberOfLines={1}>{name}</Text>
    {requested.note && <Text style={styles.detail} numberOfLines={2}>Motif : {requested.note}</Text>}
    <Text style={styles.detail}>Arrêtez-vous à un endroit sûr, puis démarrez l’arrêt : {termsSentence(requested.terms)} à la charge du passager.</Text>
    {refusing && <View style={styles.reasons}>
      <Text style={styles.detail}>Motif du refus (facultatif)</Text>
      {DRIVER_STOP_DECLINE_REASONS.map(item => <TouchableOpacity key={item} accessibilityRole="radio" disabled={disabled}
        accessibilityState={{ checked: reason === item, disabled }} style={[styles.reason, reason === item && styles.reasonSelected]}
        onPress={() => setReason(current => current === item ? null : item)}>
        <Ionicons name={reason === item ? 'radio-button-on' : 'radio-button-off'} size={18} color={Colors.gray[700]} />
        <Text style={styles.reasonText}>{item}</Text>
      </TouchableOpacity>)}
    </View>}
    {error && <Text accessibilityRole="alert" style={[styles.detail, styles.error]}>{error}</Text>}
    <View style={styles.actions}>
      {refusing ? <>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Revenir à la demande sans refuser" disabled={disabled}
          style={[styles.button, styles.outline, disabled && styles.disabled]} onPress={() => setRefusing(false)}>
          <Text style={[styles.buttonText, styles.neutralText]}>Retour</Text>
        </TouchableOpacity>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Confirmer le refus de l’arrêt"
          accessibilityState={{ disabled, busy: busy === 'decline' }} disabled={disabled} style={[styles.button, styles.danger, disabled && styles.disabled]}
          onPress={() => { void act('decline', 'Votre refus n’a pas pu être envoyé. Vérifiez la demande puis réessayez.',
            () => decline({ bookingId: booking.id, stopId: requested.id, ...(reason ? { reason } : {}) }).unwrap(), true); }}>
          {busy === 'decline' && <ActivityIndicator size="small" color={Colors.white} />}
          <Text style={[styles.buttonText, styles.lightText]}>Confirmer le refus</Text>
        </TouchableOpacity>
      </> : <>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Refuser l’arrêt demandé" accessibilityState={{ disabled }}
          disabled={disabled} style={[styles.button, styles.outline, disabled && styles.disabled]} onPress={() => setRefusing(true)}>
          <Ionicons name="close" size={18} color={Colors.danger} />
          <Text style={[styles.buttonText, styles.dangerText]}>Refuser</Text>
        </TouchableOpacity>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Démarrer l’arrêt de ${name} : le véhicule est arrêté`}
          accessibilityState={{ disabled, busy: busy === 'start' }} disabled={disabled} style={[styles.button, styles.primary, disabled && styles.disabled]}
          onPress={() => { void act('start', 'L’arrêt n’a pas pu être démarré. Vérifiez la demande puis réessayez.',
            () => start({ bookingId: booking.id, stopId: requested.id }).unwrap(), false); }}>
          {busy === 'start' ? <ActivityIndicator size="small" color={Colors.white} /> : <Ionicons name="pause" size={18} color={Colors.white} />}
          <Text style={[styles.buttonText, styles.lightText]}>Démarrer l’arrêt</Text>
        </TouchableOpacity>
      </>}
    </View>
  </View>;

  if (running?.startedAt) {
    const wait = runningWaitText(running.startedAt, now, running.terms, 'driver');
    return <View style={styles.card}>
      <View style={styles.heading}>
        <Ionicons name="pause-circle-outline" size={22} color={Colors.primaryDark} />
        <Text style={styles.title}>Arrêt en cours · {name}</Text>
        <Text accessibilityLabel={`Durée de l’arrêt : ${wait.elapsed}`} style={styles.countdown}>{wait.elapsed}</Text>
      </View>
      <Text style={styles.detail}>{wait.text}</Text>
      <Text style={styles.detail}>L’arrêt se termine aussi tout seul si le véhicule repart.</Text>
      {error && <Text accessibilityRole="alert" style={[styles.detail, styles.error]}>{error}</Text>}
      <View style={styles.actions}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Reprendre le trajet : ${name} est de retour`}
          accessibilityState={{ disabled, busy: busy === 'end' }} disabled={disabled} style={[styles.button, styles.primary, disabled && styles.disabled]}
          onPress={() => { void act('end', 'La fin de l’arrêt n’a pas pu être enregistrée. Vérifiez votre connexion puis réessayez.',
            () => end({ bookingId: booking.id, stopId: running.id, tripId }).unwrap(), true); }}>
          {busy === 'end' ? <ActivityIndicator size="small" color={Colors.white} /> : <Ionicons name="play" size={18} color={Colors.white} />}
          <Text style={[styles.buttonText, styles.lightText]}>Reprendre le trajet</Text>
        </TouchableOpacity>
      </View>
    </View>;
  }

  if (pickup) {
    const wait = runningWaitText(pickup.startedAt, now, pickup.terms, 'driver');
    // Nothing to do here: a timer the driver reads at a glance, then who pays what.
    // Read on focus only: a live region would announce the timer every second.
    return <View style={styles.line} accessible
      accessibilityLabel={`Attente de ${name} : ${wait.elapsed}. ${wait.text}`}>
      <Ionicons name="time-outline" size={18} color={wait.paid ? Colors.primaryDark : Colors.gray[600]} />
      <View style={styles.lineCopy}>
        <View style={styles.heading}>
          <Text style={styles.lineTitle} numberOfLines={1}>Attente de {name}</Text>
          <Text style={styles.countdown}>{wait.elapsed}</Text>
        </View>
        <Text style={[styles.outcome, wait.paid && styles.paid]}>{wait.text}</Text>
      </View>
    </View>;
  }
  // Outcome of the latest stop (fee added or not); a later request replaces it.
  return result ? <TouchableOpacity accessibilityRole="button" accessibilityHint="Masquer ce message" style={styles.line}
    onPress={() => setDismissedId(result.stop.id)}>
    <Ionicons name={result.tone === 'success' ? 'checkmark-circle-outline' : 'alert-circle-outline'} size={18}
      color={result.tone === 'success' ? Colors.successDark : Colors.gray[600]} />
    <View style={styles.lineCopy}>
      <Text accessibilityLiveRegion="polite" style={styles.lineTitle}>{name} · {result.title}</Text>
      <Text style={styles.outcome}>{result.message}</Text>
    </View>
    <Ionicons name="close" size={16} color={Colors.gray[500]} />
  </TouchableOpacity> : null;
}

const styles = StyleSheet.create({
  list: { gap: 8 },
  card: { padding: 12, gap: 5, backgroundColor: Colors.white, borderWidth: 1, borderColor: '#FFD8C6', borderRadius: 18 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, color: Colors.primaryDark, fontSize: 13, fontWeight: '700' },
  countdown: { color: Colors.gray[900], fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  name: { color: Colors.gray[900], fontSize: 16, fontWeight: '700' },
  detail: { color: Colors.gray[600], fontSize: 13, lineHeight: 18 },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, minHeight: 44 },
  lineCopy: { flex: 1, minWidth: 0, gap: 1 },
  lineTitle: { flex: 1, color: Colors.gray[900], fontSize: 14, fontWeight: '700' },
  outcome: { color: Colors.gray[800], fontSize: 13, lineHeight: 18, fontVariant: ['tabular-nums'] },
  paid: { color: Colors.gray[900], fontWeight: '600' },
  error: { color: Colors.dangerDark },
  reasons: { gap: 4 },
  reason: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, borderRadius: 10 },
  reasonSelected: { backgroundColor: Colors.gray[100] },
  reasonText: { flex: 1, color: Colors.gray[800], fontSize: 14 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  button: { flex: 1, minWidth: 110, minHeight: 44, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 10,
    flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6 },
  buttonText: { fontSize: 14, fontWeight: '700', flexShrink: 1 },
  outline: { borderWidth: 1, borderColor: '#F6CDCF' },
  danger: { backgroundColor: Colors.danger },
  primary: { backgroundColor: Colors.primary },
  dangerText: { color: Colors.danger },
  neutralText: { color: Colors.gray[800] },
  lightText: { color: Colors.white },
  disabled: { opacity: 0.6 },
});
