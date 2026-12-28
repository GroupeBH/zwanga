import React, { useContext, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ACTION_COLORS } from '@/constants/actionColors';
import { RideInformationAutoDismiss } from '@/features/navigation/RideInformationAutoDismiss';
import { RideOverlayVisibilityContext } from '@/features/navigation/rideOverlayContext';
import { useAppIsActive } from '@/hooks/useAppIsActive';
import { getTokenSessionVersion } from '@/services/tokenSession';
import { useCreateReviewMutation } from '@/store/api/reviewApi';
import { useTripRatingStatus } from '@/hooks/rating/useTripRatingStatus';
import { useGetTripByIdQuery } from '@/store/api/tripApi';
import { getApiErrorMessage } from '@/utils/errorHelpers';

export type RideRatingTarget = { id: string; name: string };
interface Props {
  userId: string;
  tripId: string;
  // The driver rates each distinct account once. The passenger rates the driver.
  passengers?: RideRatingTarget[];
  driver?: RideRatingTarget;
  summary: string;
  details: React.ReactNode;
  onInvoice?: () => void;
  onMore: () => void;
  onClose: () => void;
}

/** Mounted inside the existing end-of-ride sheet. No new native modal or automatic submission. */
export function RideRatingPrompt({ userId, tripId, passengers, driver, summary, details, onInvoice, onMore, onClose }: Props) {
  const visible = useContext(RideOverlayVisibilityContext);
  const foreground = useAppIsActive();
  const [version] = useState(getTokenSessionVersion);
  const [expanded, setExpanded] = useState(false);
  const [saved, setSaved] = useState<string[]>([]);
  const [selection, setSelection] = useState<{ id: string; stars: number }>();
  const [error, setError] = useState<{ id: string; message: string }>();
  const active = visible && foreground && version === getTokenSessionVersion();
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const lock = useRef(false);
  const [createReview, { isLoading }] = useCreateReviewMutation();
  const checked = useTripRatingStatus(userId, tripId, active);
  const lookup = useGetTripByIdQuery(tripId, { skip: !active || Boolean(passengers || driver) });
  const trip = lookup.currentData;
  const remaining = passengers?.filter(item => !saved.includes(item.id) && checked.canRate(item.id, saved.length > 0));
  const target = remaining ? remaining[0]
    : driver ?? (trip?.id === tripId ? { id: trip.driverId, name: trip.driverName } : undefined);
  const live = useRef({ active, targetId: target?.id });
  live.current = { active, targetId: target?.id };
  const done = checked.ready && (remaining ? !remaining.length
    : Boolean(target?.id && target.id !== userId && (!checked.canRate(target.id) || saved.includes(target.id))));
  const loading = checked.loading || (!passengers && !driver && lookup.isLoading);
  const stars = target && selection?.id === target.id ? selection.stars : 0;
  const eligible = Boolean(active && checked.ready && !done && !loading && target?.id && target.id !== userId);
  const submit = async () => {
    if (!mounted.current || !live.current.active || !target || live.current.targetId !== target.id || !eligible || !stars || lock.current || isLoading ||
      version !== getTokenSessionVersion()) return;
    lock.current = true;
    setError(undefined);
    try {
      await createReview({ tripId, ratedUserId: target.id, rating: stars }).unwrap();
    } catch (failure) {
      lock.current = false;
      if (mounted.current && version === getTokenSessionVersion()) {
        setError({ id: target.id, message: getApiErrorMessage(failure, 'Avis non envoyé. Réessayez.') });
      }
      return;
    }
    if (!mounted.current || version !== getTokenSessionVersion()) return;
    live.current.targetId = undefined;
    setSaved(previous => [...previous, target.id]);
    setSelection(undefined);
    if (remaining?.some(item => item.id !== target.id)) {
      lock.current = false;
    } else if (live.current.active) onClose();
  };

  return <ScrollView style={{ width: '100%', flexGrow: 0 }} bounces={false} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
    <View style={s.header}>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${summary} · Détails`} accessibilityState={{ expanded }} onPress={() => setExpanded(value => !value)} style={s.receipt}>
        <Ionicons name="checkmark-circle" size={19} color="#187548" />
        <Text style={s.summary}>{summary}</Text>
        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color="#187548" />
      </TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Fermer la notation" disabled={isLoading} style={s.close} onPress={onClose}>
        <Ionicons name="close" size={24} color="#536071" />
      </TouchableOpacity>
    </View>
    {expanded && details}
    {loading ? <ActivityIndicator color={ACTION_COLORS.orange} /> : done ? <>
      <Text style={s.title}>Avis enregistré</Text>
      {!expanded && <RideInformationAutoDismiss noticeKey={tripId} onDismiss={onClose} />}
    </> : eligible && target ? <>
      <Text style={s.title} accessibilityRole="header">{passengers ? 'Noter le passager' : 'Noter le conducteur'}</Text>
      {!!target.name && <Text style={s.name}>{target.name}{remaining && remaining.length + saved.length > 1
        ? ` · ${saved.length + 1}/${remaining.length + saved.length}` : ''}</Text>}
      <View style={s.row}>
        {[1, 2, 3, 4, 5].map(value => <TouchableOpacity key={value} accessibilityRole="radio"
          accessibilityLabel={`${value} sur 5`} accessibilityState={{ checked: stars === value, disabled: isLoading }}
          disabled={isLoading} style={s.star} onPress={() => { setError(undefined); setSelection({ id: target.id, stars: value }); }}>
          <Ionicons name={value <= stars ? 'star' : 'star-outline'} size={34} color={value <= stars ? '#C84A08' : '#64748B'} />
        </TouchableOpacity>)}
      </View>
      {error?.id === target.id && <Text accessibilityRole="alert" style={s.error}>{error.message}</Text>}
      {!!stars && <TouchableOpacity accessibilityRole="button" disabled={isLoading} style={s.send} onPress={submit}>
        {isLoading ? <ActivityIndicator color="#FFFFFF" /> : <Text style={s.sendText}>Envoyer</Text>}
      </TouchableOpacity>}
    </> : <Text style={s.name}>Notation indisponible pour le moment.</Text>}
    <View style={s.links}>
      <TouchableOpacity accessibilityRole="button" disabled={isLoading} style={s.link} onPress={onClose}>
        <Text style={s.label}>{done ? 'Fermer' : 'Plus tard'}</Text>
      </TouchableOpacity>
      {eligible && !stars && <TouchableOpacity accessibilityRole="button" style={s.link} onPress={onMore}>
        <Text style={s.label}>Avis détaillé</Text>
      </TouchableOpacity>}
      {active && !loading && checked.error && <TouchableOpacity accessibilityRole="button" style={s.link} onPress={() => checked.retry()}>
        <Text style={s.label}>Réessayer</Text>
      </TouchableOpacity>}
      {onInvoice && <TouchableOpacity accessibilityRole="button" disabled={isLoading} style={s.link} onPress={onInvoice}>
        <Text style={s.label}>Facture</Text>
      </TouchableOpacity>}
    </View>
  </ScrollView>;
}

const s = StyleSheet.create({
  content: { paddingVertical: 4, gap: 8 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  receipt: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 },
  summary: { flexShrink: 1, fontWeight: '700', fontSize: 15, color: '#187548' },
  close: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  title: { color: '#1E294A', fontSize: 21, fontWeight: '700', textAlign: 'center' },
  name: { color: '#52617A', fontSize: 16, textAlign: 'center' },
  row: { flexDirection: 'row', justifyContent: 'center' },
  star: { flex: 1, maxWidth: 56, height: 52, alignItems: 'center', justifyContent: 'center' },
  send: { backgroundColor: ACTION_COLORS.orange, minHeight: 48, borderRadius: 16, padding: 12, alignItems: 'center', justifyContent: 'center' },
  sendText: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  error: { color: '#B91C1C', textAlign: 'center' },
  links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-evenly' },
  link: { paddingHorizontal: 8, minHeight: 44, justifyContent: 'center' },
  label: { color: '#415270', fontSize: 14, fontWeight: '600' },
});
