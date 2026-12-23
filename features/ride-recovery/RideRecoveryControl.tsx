import { FormModal } from '@/components/forms/FormLayout';
import { Colors } from '@/constants/styles';
import { DriverBookingRevenue } from '@/features/driver-payments/DriverBookingRevenue';
import { useScreenIsActive } from '@/hooks/useAppIsActive';
import { useRideActionFeedback } from '@/hooks/navigation/useRideActionFeedback';
import { rideOutbox } from '@/services/rideOutbox';
import { useGetRideDeclarationsQuery } from '@/store/api/rideRecoveryApi';
import { useAppSelector } from '@/store/hooks';
import type { Booking } from '@/types';
import { Ionicons } from '@expo/vector-icons';
import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RideOutboxError } from './rideOutboxEngine';
import { useRideStageHandover } from './useRideStageHandover';
import { RIDE_CONFIRM_LABEL, rideActionQuestion, rideBookingStages, rideRecoveryTrigger, rideStageMessage } from './rideRecoveryPresentation';
import {
  isNearRideStop,
  type RideDecision,
  type RideOutboxEntry,
  type RideSnapshot,
  type RideStage,
} from './rideRecoveryModel';

const EMPTY_BOOKINGS: Booking[] = [];
const EMPTY_SNAPSHOTS: RideSnapshot[] = [];
const EMPTY_ENTRIES: RideOutboxEntry[] = [];
// Same action orange as Home; readable white labels (> 4.5:1 contrast).
const ACTION_ORANGE = '#D1430F';
const riderName = (item?: Booking) => item?.guestPassenger?.name || item?.passengerName || 'Passager';
export interface RecoveryFix { latitude: number; longitude: number; recordedAt: number; accuracy?: number }
interface Props {
  tripId: string;
  tripRequestId?: string | null;
  booking?: Booking;
  bookings?: Booking[];
  actor: 'driver' | 'passenger';
  compact?: boolean;
  condensed?: boolean;
  /** Driver navigation keeps the next action obvious without changing declaration rules. */
  driverNavigation?: boolean;
  /** Small map panel; same handlers, queue and confirmation rules. */
  mapCompact?: boolean;
  /** Hide ordinary arrival controls while cruising; pending/error states stay visible. */
  hideWhenCruising?: boolean;
  /** Far from the stop: the same one-tap confirmation, shown as a quiet outlined row instead of the main action. */
  subdued?: boolean;
  secondaryActions?: React.ReactNode;
  driverOverviewOnly?: boolean;
  preferredBookingId?: string;
  preferredStage?: RideStage;
  counterpartFixAt?: number;
  missedBookingId?: string;
  fix?: RecoveryFix | null;
  destination?: { latitude: number; longitude: number } | null;
}

export const RideRecoveryControl = memo(function RideRecoveryControl({ tripId, tripRequestId, booking, bookings = EMPTY_BOOKINGS, actor, compact, condensed, driverNavigation, mapCompact, hideWhenCruising, subdued, secondaryActions, driverOverviewOnly, preferredBookingId, preferredStage, counterpartFixAt, missedBookingId, fix, destination }: Props) {
  const active = useScreenIsActive();
  const feedback = useRideActionFeedback();
  const online = useAppSelector(state => state.zwangaApi.config.online);
  const recovery = useAppSelector(state => state.rideRecovery);
  const userId = useAppSelector(state => state.auth.user?.id);
  const [visible, setVisible] = useState(false);
  const [choice, setChoice] = useState<{ bookingId: string; stage: RideStage; decision: RideDecision } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [delayed, setDelayed] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [savedStageKey, setSavedStageKey] = useState<string | null>(null);
  const savingRef = useRef(false);
  const liveAction = useRef<string | undefined>(undefined);
  const nextTapAt = useRef(0);
  const savedStageRef = useRef<string | null>(null);
  const mounted = useRef(true);
  const shownArrivalPrompt = useRef<string | null>(null);
  const lifecycle = useMemo(() => ({ active, actor, tripId, userId }), [active, actor, tripId, userId]);
  const latestLifecycle = useRef(lifecycle);
  latestLifecycle.current = lifecycle;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { setVisible(false); setChoice(null); setSelectedId(null); setSavedStageKey(null); savedStageRef.current = null; setError(null); }, [lifecycle]);
  const entries = recovery.userId === userId ? recovery.entries : EMPTY_ENTRIES;
  const relevant = useMemo(() => (booking ? [booking] : bookings).filter(item => item.tripId === tripId &&
    (actor !== 'passenger' || item.passengerId === userId) && ['accepted', 'completed'].includes(item.status)), [actor, booking, bookings, tripId, userId]);
  const { currentData: snapshots = EMPTY_SNAPSHOTS, isError, refetch } = useGetRideDeclarationsQuery(
    actor === 'passenger' ? { bookingId: booking?.id } : { tripId },
    { skip: !active || !tripId || !online || (actor === 'passenger' && relevant.length === 0), pollingInterval: active ? 30_000 : 0, skipPollingIfUnfocused: true, refetchOnFocus: true, refetchOnReconnect: true },
  );
  const bookingRows = useMemo(() => relevant.map(item => ({
    item, stages: rideBookingStages(item, snapshots.find(value => value.bookingId === item.id), entries, actor, tripRequestId, online),
  })), [actor, entries, relevant, snapshots, tripRequestId, online]);
  const handoverBlocked = useRideStageHandover(bookingRows, `${userId}:${actor}:${tripId}`);
  const driverOnly = bookingRows.some(row => row.stages.some(stage => stage.driverOnly));
  const arrivalPrompt = bookingRows.flatMap(row => row.stages).find(stage => stage.arrivalPromptId && !stage.unavailable);
  useEffect(() => {
    if (active && actor === 'passenger' && arrivalPrompt?.arrivalPromptId && shownArrivalPrompt.current !== arrivalPrompt.arrivalPromptId) {
      shownArrivalPrompt.current = arrivalPrompt.arrivalPromptId;
      setVisible(true); // Proposal only: never enqueue consent automatically.
    }
  }, [active, actor, arrivalPrompt?.arrivalPromptId]);
  const rowsRef = useRef(bookingRows);
  rowsRef.current = bookingRows;
  const preferred = driverNavigation && mapCompact && actor === 'driver' && !driverOverviewOnly
    ? bookingRows.find(row => row.item.id === preferredBookingId) : undefined;
  const missed = actor === 'driver' && driverNavigation && !driverOverviewOnly && missedBookingId
    ? bookingRows.find(row => row.item.id === missedBookingId && row.stages.some(stage => !stage.unavailable)) : undefined;
  const first = visible && missed?.item.id === selectedId ? missed : preferred;
  const orderedRows = useMemo(() => first
    ? [first, ...bookingRows.filter(row => row !== first)] : bookingRows, [bookingRows, first]);
  const selected = choice ? relevant.find(item => item.id === choice.bookingId) : relevant.find(item => item.id === selectedId) ?? orderedRows[0]?.item;
  useEffect(() => {
    if (!choice && ((!visible && preferred) || !relevant.some(item => item.id === selectedId))) {
      setSelectedId(orderedRows[0]?.item.id ?? null);
    }
  }, [choice, relevant, selectedId, visible, orderedRows, preferred]);
  const trigger = useMemo(() => rideRecoveryTrigger(actor, bookingRows.flatMap(row => row.stages.filter(stage => !stage.unavailable).map(stage => stage.stage))), [actor, bookingRows]);
  const nearStop = relevant.some(item => {
    const pickedUp = item.pickedUp || snapshots.find(snapshot => snapshot.bookingId === item.id)?.pickup.status === 'confirmed';
    return !item.droppedOff && isNearRideStop(fix ?? null, pickedUp ? (item.passengerDestinationCoordinates ?? destination) : item.passengerOriginCoordinates);
  });
  useEffect(() => {
    setDelayed(false);
    if (!active || !nearStop) return;
    const timer = setTimeout(() => setDelayed(true), 20_000);
    return () => clearTimeout(timer);
  }, [active, nearStop]);
  const hasPending = entries.some(entry => entry.tripId === tripId && entry.state !== 'confirmed') || snapshots.some(snapshot =>
    [snapshot.pickup, snapshot.dropoff].some(stage => stage.status === 'awaiting_other' || stage.status === 'disputed'));

  const saveChoice = async (requested = choice) => {
    if (!requested || savingRef.current || !active || latestLifecycle.current !== lifecycle || !mounted.current) return;
    if (requested.decision === 'confirm' && handoverBlocked(requested.bookingId, requested.stage)) return;
    if (requested.decision === 'confirm' && savedStageRef.current === `${requested.bookingId}:${requested.stage}`) return;
    const row = rowsRef.current.find(value => value.item.id === requested.bookingId);
    const stage = row?.stages.find(value => value.stage === requested.stage);
    if (!stage || stage.unavailable || (requested.decision === 'reject' && stage.other !== 'confirm')) {
      setChoice(null);
      setError('Cette étape a changé. Vérifiez les confirmations de ce passager avant de continuer.');
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setError(null);
    const target = { tripId, bookingId: requested.bookingId, stage: requested.stage, actor,
      passengerName: row?.item.guestPassenger?.name || row?.item.passengerName, numberOfSeats: row?.item.numberOfSeats };
    try {
      const freshFix = fix && Date.now() - fix.recordedAt <= 30_000 && Date.now() >= fix.recordedAt && (fix.accuracy ?? 0) <= 100 ? fix : null;
      const receipt = await rideOutbox.enqueue({ ...requested, tripId, ...(stage.arrivalPromptId ? { arrivalPromptId: stage.arrivalPromptId } : {}), ...(freshFix ? {
        latitude: freshFix.latitude, longitude: freshFix.longitude, accuracy: freshFix.accuracy,
      } : {}) });
      if (mounted.current && latestLifecycle.current === lifecycle) {
        setChoice(null);
        if (requested.decision === 'confirm') {
          if (driverNavigation && actor === 'driver') nextTapAt.current = Date.now() + 900;
          const key = `${requested.bookingId}:${requested.stage}`; savedStageRef.current = key; setSavedStageKey(key);
          setVisible(false);
          feedback.saved(target, receipt);
        }
      }
      // Sending is owned by the coordinator, not by a modal's lifetime.
    } catch (err) {
      if (mounted.current && latestLifecycle.current === lifecycle) {
        setError(err instanceof RideOutboxError ? err.message : 'Impossible d’enregistrer la confirmation sur ce téléphone. Réessayez avant de quitter cet écran.');
        if (requested.decision === 'confirm') feedback.failed(target, err);
      }
    } finally { savingRef.current = false; if (mounted.current) setSaving(false); }
  };
  const close = () => { if (!saving) { setVisible(false); setChoice(null); setError(null); } };
  const highlighted = delayed || hasPending || !online || isError;
  const directRow = actor === 'passenger' ? bookingRows.find(row => row.item.id === booking?.id)
    : preferredBookingId ? bookingRows.find(row => row.item.id === preferredBookingId)
    : bookingRows.length === 1 ? bookingRows[0] : undefined;
  // A stale pickup waypoint must never become a one-tap dropoff action.
  const overview = Boolean(driverNavigation && driverOverviewOnly);
  const directStage = overview ? undefined : directRow?.stages.find(stage => !stage.unavailable &&
    (actor !== 'driver' || !preferredStage || stage.stage === preferredStage));
  const directKey = directStage ? `${directRow!.item.id}:${directStage.stage}` : undefined;
  liveAction.current = directKey;
  const saved = Boolean(directKey && savedStageKey === directKey);
  const handover = Boolean(directStage && directRow && handoverBlocked(directRow.item.id, directStage.stage));
  const pendingStage = directRow?.stages.find(stage => stage.status !== 'confirmed' && stage.entry?.state !== 'confirmed' &&
    (stage.entry || stage.own === 'confirm'));
  const inlineStage = overview ? undefined : pendingStage ?? directStage ?? directRow?.stages.find(stage => stage.readOnly && stage.status !== 'confirmed');
  const entryLabel = overview ? 'Mes passagers' : !directStage && actor === 'driver'
    ? bookingRows.length > 1 ? 'Mes passagers' : driverNavigation ? 'Voir la réponse du passager' : 'Voir les confirmations'
    : trigger.label;
  const smallMap = Boolean(mapCompact && driverNavigation && actor === 'driver');
  const sharedHint = smallMap && bookingRows.length > 1 && directStage && !pendingStage && !saved &&
    !handover && directStage.status !== 'awaiting_other';
  const cruising = Boolean(smallMap && hideWhenCruising && !hasPending && online && !isError &&
    !error && !recovery.error && !saving && !visible);
  // Never quiet once proposed by the server, pending, offline or already answered. For an arrival, never quiet near the stop either;
  // for boarding the caller decides (the passenger stands at the pickup point long before the vehicle is there).
  const now = Date.now();
  const detecting = Boolean(((smallMap && directRow?.item.id === preferredBookingId) || (actor === 'passenger' && condensed)) &&
    directStage && !directStage.guest && !directStage.arrivalPromptId &&
    online && !isError && !hasPending && !handover && !saving && !saved && !error && !recovery.error &&
    fix && fix.accuracy != null && fix.accuracy >= 0 && fix.accuracy <= 70 &&
    now >= fix.recordedAt && now - fix.recordedAt < 10_000 &&
    counterpartFixAt && now >= counterpartFixAt && now - counterpartFixAt < 10_000);
  const quiet = detecting || Boolean(subdued && directStage && !directStage.arrivalPromptId && !hasPending && online && !isError &&
    (directStage.stage === 'pickup' || (!nearStop && !delayed)) && !saving && !saved && !error && !recovery.error);
  const actionLabel = directStage ? saving ? 'Enregistrement…' : saved ? 'Confirmation enregistrée'
    : detecting ? 'Confirmer à la main'
    : smallMap && bookingRows.length > 1 ? directStage.stage === 'pickup' ? 'Confirmer l’embarquement' : 'Confirmer la dépose'
    : smallMap ? directStage.stage === 'pickup' ? 'Confirmer : passager à bord' : 'Confirmer l’arrivée du passager'
    : RIDE_CONFIRM_LABEL : entryLabel;
  // Cancel an in-progress touch if GPS or synchronization changes the target before release.
  const triggerButton =
    <TouchableOpacity key={smallMap ? directKey ?? 'overview' : undefined}
      disabled={!active || saving || saved || handover} onPress={() => {
      if (!active || savingRef.current || liveAction.current !== directKey) return;
      if (directStage && directRow) {
        if (Date.now() < nextTapAt.current) return;
        if (!saved && savedStageRef.current !== directKey) void saveChoice({ bookingId: directRow.item.id, stage: directStage.stage, decision: 'confirm' });
      } else setVisible(true);
    }} style={[styles.trigger, compact && styles.compact, highlighted && styles.triggerHighlighted, Boolean(directStage) && styles.primaryTrigger, quiet && styles.quietTrigger, driverNavigation && styles.navigationTrigger, overview && styles.navigationOverview, smallMap && styles.mapTrigger]}
      accessibilityRole="button" accessibilityLabel={directStage
        ? `${saving || saved ? actionLabel : `${directStage.question} ${actionLabel}`}${actor === 'driver' ? ` : ${riderName(directRow?.item)}` : ''}`
        : actor === 'driver' ? entryLabel : trigger.accessibilityLabel}
      accessibilityState={{ disabled: !active || saving || saved || handover, busy: saving || pendingStage?.entry?.state === 'sending' }}
      accessibilityHint={directStage?.arrivalPromptId ? 'Confirme votre arrivée réelle, termine votre course et ouvre le paiement après validation du serveur.' : directStage ? `Enregistre votre validation pour toutes les places de cette réservation${actor === 'driver' ? `, ${riderName(directRow?.item)}` : ''}.${directStage.driverOnly ? ' Votre confirmation suffit ; la détection automatique reste active.' : ' L’autre personne confirme de son côté.'}` : 'Consulte les confirmations du trajet.'}>
      {saving ? <ActivityIndicator color={directStage ? Colors.white : Colors.primaryDark} /> : !overview && !quiet && <Ionicons name={directStage ? directStage.stage === 'pickup' ? 'car-outline' : 'flag-outline' : trigger.icon} size={20} color={directStage ? Colors.white : Colors.primaryDark} />}
      <Text style={[styles.triggerLabel, Boolean(directStage) && styles.primaryLabel, quiet && styles.quietLabel]}>{actionLabel}</Text>
      {!overview && !compact && !directStage && <Ionicons name="chevron-forward" size={18} color={Colors.gray[600]} />}
    </TouchableOpacity>;
  return <>
    {!cruising && <>
    {quiet ? <View testID="ride-action-quiet" style={styles.quietRow}>
      <Text testID="ride-action-question" style={styles.quietQuestion}>{detecting ? 'Détection GPS automatique' : directStage!.question}</Text>
      {triggerButton}
    </View> : <>
    {directStage && !smallMap && <Text testID="ride-action-question" style={[styles.actionQuestion, compact && styles.compactQuestion]}>{directStage.question}</Text>}
    {!overview && triggerButton}
    </>}
    {handover && <Text style={styles.hint} accessibilityLiveRegion="polite">Embarquement confirmé. La validation d’arrivée sera disponible dans un instant.</Text>}
    {quiet || sharedHint ? null : inlineStage ? <Text style={styles.hint} accessibilityLiveRegion="polite">{inlineStage.arrivalPromptId || inlineStage.readOnly || pendingStage || inlineStage.status === 'awaiting_other'
      ? rideStageMessage(inlineStage, actor)
      : saved ? 'Enregistré sur ce téléphone. Envoi dès que la connexion le permet.'
      : smallMap ? 'À confirmer uniquement à l’arrêt.'
      : driverNavigation && actor === 'driver' ? directStage?.stage === 'pickup'
        ? 'Appuyez quand le passager est dans le véhicule. Véhicule à l’arrêt.'
        : 'Appuyez quand le passager est descendu. Véhicule à l’arrêt.'
      : condensed && actor === 'driver' ? `${riderName(directRow?.item)} · ${directRow?.item.numberOfSeats} place(s). À confirmer à l’arrêt.`
      : condensed && actor === 'passenger' ? directStage?.stage === 'dropoff'
        ? 'À destination, confirmez pour passer au paiement.'
        : 'Appuyez une fois dans le véhicule.'
      : actor === 'driver' ? `Pour ${riderName(directRow?.item)} · ${directRow?.item.numberOfSeats} place(s). ${driverOnly ? 'Votre confirmation suffit ; la détection automatique reste active.' : 'Le passager confirme de son côté.'}`
      : directStage?.stage === 'dropoff' ? 'Appuyez une fois à destination. Le conducteur confirme aussi votre arrivée à destination ; la détection automatique reste active.'
      : 'Appuyez une fois dans le véhicule. Le conducteur confirme aussi de son côté ; la détection automatique reste active.'}</Text>
      : !compact && !overview && highlighted && <Text style={styles.hint}>{!online ? 'Connexion indisponible : vos confirmations peuvent être enregistrées sur ce téléphone.' : hasPending ? 'Une confirmation du trajet est en attente.' : 'La validation tarde ? Vérifiez les confirmations du trajet.'}</Text>}
    </>}
    <View style={[driverNavigation && styles.navigationSecondary, smallMap && styles.mapSecondary]}>
    {!cruising && !detecting && sharedHint && <Text style={[styles.hint, styles.sharedHint]}>À l’arrêt uniquement</Text>}
    {cruising && <TouchableOpacity disabled={!active} accessibilityRole="button" accessibilityLabel="Voir les confirmations des passagers"
      style={styles.navigationPassengers} onPress={() => { if (active && !savingRef.current) setVisible(true); }}>
      <Text style={styles.rejectLabel}>Passagers</Text>
    </TouchableOpacity>}
    {overview && triggerButton}
    {!cruising && (missed || (actor === 'driver' && bookingRows.length > 1 && directStage) ||
      (directRow && directStage && directRow.stages.some(stage => stage.other === 'confirm' && !stage.unavailable))) &&
      <TouchableOpacity disabled={!active || saving} accessibilityRole="button" style={[styles.refresh, condensed && styles.condensedRefresh, driverNavigation && styles.navigationPassengers]}
        onPress={() => {
          if (!active || savingRef.current) return;
          if (missed) setSelectedId(missed.item.id);
          setVisible(true);
        }}>
        <Text style={styles.rejectLabel}>{missed ? 'Arrêt dépassé · Vérifier' : actor === 'driver' && bookingRows.length > 1 ? driverNavigation ? 'Passagers' : 'Tous les passagers' : 'Voir les confirmations'}</Text>
      </TouchableOpacity>}
    {secondaryActions}
    </View>
    {!visible && (error || recovery.error) && <Text style={styles.error} accessibilityLiveRegion="polite">{error || recovery.error}</Text>}
    <FormModal visible={visible && active} transparent animationType="slide" onRequestClose={close} statusBarTranslucent>
      <View style={styles.overlay}>
        <SafeAreaView edges={['bottom']} style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.heading}><Text style={styles.title}>{actor === 'driver' ? 'Mes passagers' : 'Mon trajet'}</Text>{actor === 'driver' && <Text style={styles.subtitle}>Confirmez uniquement à l’arrêt.</Text>}</View>
            <TouchableOpacity onPress={close} disabled={saving} style={styles.close} accessibilityRole="button" accessibilityLabel="Fermer les confirmations"><Ionicons name="close" size={25} color={Colors.gray[800]} /></TouchableOpacity>
          </View>
          <FlatList data={orderedRows} keyExtractor={row => row.item.id} extraData={[selected?.id, choice, saving, active, visible, savedStageKey, handoverBlocked]}
            initialNumToRender={6} maxToRenderPerBatch={6} windowSize={3} removeClippedSubviews={false}
            contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"
            ListHeaderComponent={<>
            <Text style={styles.explanation}>{arrivalPrompt ? 'Votre accord suffit pour valider votre arrivée près de la destination. Ne confirmez pas si vous êtes encore en route.'
              : selected?.isGuestRide ? 'Le conducteur confirme les étapes de l’invité.'
              : actor === 'passenger' && driverOnly ? 'Le conducteur confirme les étapes si le GPS ne les détecte pas.'
              : 'Le GPS détecte l’embarquement et la dépose. En cas de doute, confirmez à l’arrêt.'}</Text>
            {isError && <Text style={styles.notice}>Le serveur n’est pas joignable pour le moment. Les informations ci-dessous peuvent ne pas être à jour.</Text>}
            {relevant.length === 0 && <Text style={styles.explanation}>Aucune réservation à confirmer pour ce trajet.</Text>}
            </>}
            renderItem={({ item: { item, stages } }) => {
              return <View key={item.id} style={styles.booking}>
                {actor === 'driver' && <TouchableOpacity disabled={Boolean(choice) || saving} onPress={() => setSelectedId(item.id)}
                  accessibilityRole="button" accessibilityLabel={`Voir les confirmations de ${riderName(item)}`}
                  accessibilityState={{ expanded: selected?.id === item.id }} style={styles.passengerRow}>
                  <View style={styles.heading}>
                    <Text style={styles.passenger}>{riderName(item)} · {item.numberOfSeats} place{item.numberOfSeats > 1 ? 's' : ''}</Text>
                    <Text style={styles.status} numberOfLines={1}>{item.passengerOrigin || 'Départ'} → {item.passengerDestination || 'Destination'}</Text>
                  </View>
                  <Ionicons name={selected?.id === item.id ? 'chevron-up' : 'chevron-down'} size={20} color={Colors.gray[600]} />
                </TouchableOpacity>}
                {selected?.id === item.id && stages.map(stageInfo => {
                  const { stage, entry, status, canArrive, unavailable, other, question } = stageInfo;
                  const stageLabel = savedStageKey === `${item.id}:${stage}` ? 'Validation enregistrée' : saving ? 'Enregistrement…' : RIDE_CONFIRM_LABEL;
                  return <View key={stage} testID={`ride-stage-${item.id}-${stage}`} style={styles.stage}>
                    <View style={styles.stageHeading}><Ionicons name={status === 'confirmed' ? 'checkmark-circle' : stage === 'pickup' ? 'car-outline' : 'flag-outline'} size={23} color={status === 'confirmed' ? Colors.successDark : Colors.primary} /><Text style={styles.stageTitle}>{unavailable ? stage === 'pickup' ? 'Dans le véhicule' : 'Arrivée' : question}</Text></View>
                    <Text style={styles.status} accessibilityLiveRegion="polite">{rideStageMessage(stageInfo, actor)}</Text>
                    {handoverBlocked(item.id, stage) && <Text style={styles.hint} accessibilityLiveRegion="polite">Embarquement confirmé. La validation d’arrivée sera disponible dans un instant.</Text>}
                    {actor === 'driver' && stage === 'dropoff' && (status === 'confirmed' || entry?.state === 'confirmed') &&
                      <DriverBookingRevenue bookingId={item.id} active={active && visible} />}
                    {!unavailable && <View style={styles.actions}>
                      <TouchableOpacity disabled={Boolean(choice) || saving || !active || savedStageKey === `${item.id}:${stage}` || handoverBlocked(item.id, stage)} style={styles.confirm} onPress={() => { if (!choice) void saveChoice({ bookingId: item.id, stage, decision: 'confirm' }); }} accessibilityRole="button"
                        accessibilityLabel={`${stageLabel === RIDE_CONFIRM_LABEL ? `${question} ${stageLabel}` : stageLabel}${actor === 'driver' ? ` : ${riderName(item)}` : ''}`}><Text style={styles.confirmLabel}>{stageLabel}</Text></TouchableOpacity>
                      {other === 'confirm' && <TouchableOpacity disabled={Boolean(choice) || saving || !active} style={styles.reject} onPress={() => { if (!savingRef.current && !choice && active) setChoice({ bookingId: item.id, stage, decision: 'reject' }); }} accessibilityRole="button"><Text style={styles.rejectLabel}>Ce n’est pas exact</Text></TouchableOpacity>}
                    </View>}
                    {stage === 'dropoff' && !canArrive && status !== 'confirmed' && <Text style={styles.hint}>{actor === 'driver' ? 'Confirmez d’abord que le passager est dans le véhicule.' : 'Confirmez d’abord que vous êtes dans le véhicule.'}</Text>}
                  </View>;
                })}
              </View>;
            }} />
          {choice && <View style={styles.review}>
            <Text style={styles.passenger}>{selected ? riderName(selected) : 'Réservation indisponible'} · {selected?.numberOfSeats ?? '—'} place(s)</Text>
            <Text style={styles.stageTitle}>{choice.decision === 'reject' ? 'Signaler votre désaccord ?' : rideActionQuestion(actor, choice.stage)}</Text>
            <Text style={styles.status}>Cette réponse concerne toutes les places de cette réservation, pas les autres réservations du trajet. Elle sera sauvegardée, puis transmise au serveur.</Text>
            <View style={styles.actions}>
              <TouchableOpacity style={styles.reject} disabled={saving} onPress={() => setChoice(null)} accessibilityRole="button"><Text style={styles.rejectLabel}>Retour</Text></TouchableOpacity>
              <TouchableOpacity style={styles.confirm} disabled={saving} onPress={() => void saveChoice()} accessibilityRole="button">{saving ? <ActivityIndicator color="white" /> : <Text style={styles.confirmLabel}>Enregistrer ma réponse</Text>}</TouchableOpacity>
            </View>
          </View>}
          {(error || recovery.error) && <Text style={styles.error} accessibilityLiveRegion="polite">{error || recovery.error}</Text>}
          {!choice && <TouchableOpacity style={styles.refresh} onPress={() => { if (online && active) void refetch(); }} disabled={!online || !active} accessibilityRole="button"><Text style={styles.rejectLabel}>Actualiser les confirmations</Text></TouchableOpacity>}
        </SafeAreaView>
      </View>
    </FormModal>
  </>;
});

const styles = StyleSheet.create({
  trigger: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, backgroundColor: Colors.white, borderWidth: 1, borderColor: Colors.gray[200] },
  compact: { alignSelf: 'center', flexDirection: 'column', gap: 2, paddingHorizontal: 8, maxWidth: 126 },
  triggerHighlighted: { borderColor: Colors.primary, backgroundColor: '#FFF4EC' },
  primaryTrigger: { minHeight: 48, backgroundColor: ACTION_ORANGE, borderColor: ACTION_ORANGE },
  navigationTrigger: { minHeight: 52, paddingVertical: 12 },
  mapTrigger: { minHeight: 44, paddingVertical: 8 },
  mapSecondary: { marginTop: 4 },
  sharedHint: { flex: 1, marginTop: 0 },
  navigationSecondary: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 6, marginTop: 8 },
  navigationPassengers: { marginRight: 'auto', paddingHorizontal: 4, minHeight: 44, justifyContent: 'center' },
  navigationOverview: { flex: 1, minHeight: 48, paddingVertical: 8, paddingHorizontal: 4, borderWidth: 0, backgroundColor: Colors.gray[100] },
  triggerLabel: { color: Colors.primaryDark, fontWeight: '700', fontSize: 12, textAlign: 'center', flexShrink: 1 },
  primaryLabel: { color: Colors.white, fontSize: 15 },
  quietRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  quietQuestion: { flexShrink: 1, color: Colors.gray[700], fontSize: 14, lineHeight: 20 },
  quietTrigger: { minHeight: 44, paddingHorizontal: 14, backgroundColor: Colors.white, borderColor: ACTION_ORANGE },
  quietLabel: { color: ACTION_ORANGE, fontSize: 14 },
  actionQuestion: { color: Colors.gray[900], fontSize: 15, lineHeight: 21, fontWeight: '600', marginBottom: 6 },
  compactQuestion: { alignSelf: 'center', maxWidth: 126, textAlign: 'center' },
  hint: { color: Colors.gray[600], fontSize: 12, lineHeight: 18, marginTop: 5 },
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(10, 20, 30, 0.45)' },
  sheet: { height: '85%', backgroundColor: Colors.white, borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', padding: 20, gap: 12, borderBottomWidth: 1, borderBottomColor: Colors.gray[100] },
  heading: { flex: 1 }, title: { color: Colors.gray[900], fontSize: 23, fontWeight: '700' },
  subtitle: { color: Colors.gray[600], fontSize: 13, marginTop: 6 },
  close: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center', borderRadius: 22, backgroundColor: Colors.gray[100] },
  content: { padding: 20, paddingBottom: 28, gap: 16 },
  explanation: { fontSize: 14, lineHeight: 21, color: Colors.gray[700] },
  notice: { fontSize: 13, lineHeight: 20, color: Colors.primaryDark, backgroundColor: '#FFF4EC', padding: 12, borderRadius: 12 },
  booking: { borderTopWidth: 1, borderTopColor: Colors.gray[200], paddingTop: 12 },
  passenger: { fontSize: 17, fontWeight: '700', color: Colors.gray[900], marginBottom: 12 },
  passengerRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 10 },
  stage: { paddingVertical: 12, gap: 8 }, stageHeading: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stageTitle: { fontSize: 16, fontWeight: '700', color: Colors.gray[900], flexShrink: 1 },
  status: { color: Colors.gray[600], fontSize: 13, lineHeight: 20 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 4 },
  confirm: { flexGrow: 1, minHeight: 48, paddingHorizontal: 14, paddingVertical: 13, borderRadius: 14, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  confirmLabel: { color: Colors.white, fontWeight: '700', fontSize: 14, textAlign: 'center' },
  reject: { minHeight: 48, padding: 13, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: Colors.gray[100] },
  rejectLabel: { fontWeight: '600', color: Colors.gray[700], fontSize: 14 },
  review: { borderTopWidth: 1, borderTopColor: Colors.gray[200], padding: 18, gap: 8, backgroundColor: Colors.gray[50] },
  error: { color: Colors.dangerDark, paddingHorizontal: 20, paddingVertical: 10, fontSize: 13 },
  refresh: { alignItems: 'center', padding: 18, minHeight: 48, marginBottom: 8 },
  condensedRefresh: { padding: 8, minHeight: 44, marginBottom: 0 },
});
