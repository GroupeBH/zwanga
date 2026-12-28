import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useDriverDispatchStatusQuery } from '@/store/api/driverDispatchApi';
import { useUpdateTripMutation } from '@/store/api/tripApi';
import { ownsTrip } from '@/features/activity/tripParticipation';
import { HOME_DASHBOARD_COLORS as colors } from '@/features/home/homeDashboardTheme';
import { pauseHistoryAt } from '@/utils/rideHistory';
import type { Trip } from '@/types';

const REMIND_AFTER = 15 * 60_000;
const SNOOZE = 60 * 60_000;

// A pause is represented as an upcoming trip with a start time. Never pick a
// different publication when the server identifies a specific blocking ride.
export function driverPause(trips: readonly Trip[], driverId: string, lockedId?: string | null, now = Date.now()) {
  let latest: Trip | undefined;
  let since = -Infinity;
  for (const trip of trips) {
    if (!ownsTrip(trip, driverId) || trip.status !== 'upcoming' || !trip.startedAt || !trip.updatedAt ||
        trip.completedAt || trip.isExpired || (lockedId ? trip.id !== lockedId : pauseHistoryAt(trip) <= now)) continue;
    const time = Math.max(Date.parse(trip.startedAt), Date.parse(trip.updatedAt));
    // A small clock skew between the server and the phone must not lose a new pause.
    if (time > since && time <= now + 60_000) { since = time; latest = trip; }
  }
  return latest && { trip: latest, due: since + REMIND_AFTER, version: latest.id + ':' + latest.updatedAt };
}

export function DriverPauseReminder({ driverId, trips, openTrip }: {
  driverId: string; trips: readonly Trip[]; openTrip: (id: string) => void;
}) {
  const { data, isError } = useDriverDispatchStatusQuery();
  const lockedId = data?.activeTripId;
  const pause = useMemo(() => driverPause(trips, driverId, lockedId), [trips, driverId, lockedId]);
  if (!pause || !data || isError) return null;
  return <PauseChoice key={pause.version} {...pause} driverId={driverId} openTrip={openTrip}
    locked={lockedId === pause.trip.id} />;
}

type PauseProps = NonNullable<ReturnType<typeof driverPause>> & {
  driverId: string; locked: boolean; openTrip: (id: string) => void;
};

export function PauseChoice({ trip, due, version, driverId, locked, openTrip }: PauseProps) {
  const storageKey = 'zwanga.pauseReminder.v1:' + driverId;
  const [remindAt, setRemindAt] = useState<number>();
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState('');
  const [closed, setClosed] = useState(false);
  const [update, { isLoading }] = useUpdateTripMutation();
  const sending = useRef(false);
  useEffect(() => {
    let current = true;
    void AsyncStorage.getItem(storageKey).then(value => {
      const saved = value && JSON.parse(value);
      const until = saved?.version === version && Number.isFinite(saved.until) ? saved.until : 0;
      if (current) setRemindAt(Math.max(due, Math.min(until, Date.now() + SNOOZE)));
    }).catch(() => { if (current) setRemindAt(due); });
    return () => { current = false; };
  }, [due, storageKey, version]);
  useEffect(() => {
    if (!remindAt) return;
    const timer = setTimeout(() => setRemindAt(0), Math.max(0, remindAt - Date.now()));
    return () => clearTimeout(timer);
  }, [remindAt]);
  if (closed || remindAt === undefined || remindAt > Date.now()) return null;

  const canCancel = trip.canCancelPause === true && !trip.tripRequestId && Boolean(trip.updatedAt);
  const later = () => {
    const until = Date.now() + SNOOZE;
    setRemindAt(until);
    setMessage('');
    void AsyncStorage.setItem(storageKey, JSON.stringify({ version, until })).catch(() => undefined);
  };
  const decide = async () => {
    if (sending.current || isLoading) return;
    if (!canCancel || message) { openTrip(trip.id); return; }
    if (!confirming) { setConfirming(true); return; }
    sending.current = true;
    try {
      await update({ id: trip.id, updates: { status: 'cancelled', expectedPauseUpdatedAt: trip.updatedAt! } }).unwrap();
      setClosed(true);
    } catch {
      setMessage('Annulation non confirmée. Vérifiez le trajet.');
      setConfirming(false);
    } finally { sending.current = false; }
  };
  const asking = confirming && canCancel;
  const primary = isLoading ? 'Annulation…' : !canCancel || message ? 'Gérer le trajet' : asking ? 'Confirmer' : 'Annuler le trajet';
  return <View style={styles.card}>
    <Text accessibilityLiveRegion="polite" style={styles.title}>{asking ? 'Annuler ce trajet ?' : 'Pause prolongée'}</Text>
    <TouchableOpacity accessibilityRole="button" accessibilityHint="Ouvrir le trajet" disabled={isLoading}
      onPress={() => openTrip(trip.id)} style={styles.route}>
      <Text numberOfLines={2} style={styles.routeText}>{trip.departure.name} → {trip.arrival.name} ›</Text>
    </TouchableOpacity>
    <Text style={styles.detail} accessibilityLiveRegion="polite">{message || (asking
      ? 'Les réservations seront annulées.'
      : locked ? 'Ce trajet bloque votre disponibilité.' : 'Reprendre ce trajet plus tard ?')}</Text>
    <View style={styles.row}>
      <TouchableOpacity accessibilityRole="button" style={styles.button} disabled={isLoading}
        onPress={asking ? () => setConfirming(false) : later}>
        <Text style={styles.title}>{asking ? 'Retour' : 'Plus tard · 1 h'}</Text>
      </TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" style={[styles.button, styles.action]} disabled={isLoading} onPress={decide}>
        <Text style={[styles.title, canCancel && !message && styles.destructive]}>{primary}</Text>
      </TouchableOpacity>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  card: { padding: 12, borderRadius: 16, backgroundColor: colors.price },
  title: { fontSize: 14, fontWeight: '700', color: colors.ink, textAlign: 'center' },
  route: { minHeight: 44, justifyContent: 'center' },
  routeText: { fontSize: 16, fontWeight: '700', color: colors.ink },
  detail: { color: colors.ink, fontSize: 13, marginBottom: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { flexGrow: 1, flexBasis: 110, minHeight: 44, padding: 8, justifyContent: 'center', borderRadius: 12 },
  action: { backgroundColor: 'white' },
  destructive: { color: '#AB291B' },
});
