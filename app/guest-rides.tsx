import React, { useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useScreenIsActive } from '@/hooks/useAppIsActive';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppSelector } from '@/store/hooks';
import { GuestRide, GuestRow, useGuestRideActionMutation, useGuestRideQuery, useGuestRidesQuery } from '@/store/api/guestRidesApi';
import { RidePause } from '@/features/guest-rides/RidePause';
import { DRIVER_FIX_TTL, recentDriverFix } from '@/features/passenger-navigation/remoteRideState';

export default function GuestRidesScreen() {
  const accountId = useAppSelector(state => state.auth.user?.id);
  return accountId ? <Rides key={accountId} accountId={accountId} /> : null;
}

function Rides({ accountId }: { accountId: string }) {
  const router = useRouter();
  const active = useScreenIsActive();
  const { currentData, isError, refetch } = useGuestRidesQuery(accountId, { refetchOnMountOrArgChange: true });
  return <SafeAreaView style={s.page}>
    <View style={s.top}>
      <Pressable onPress={() => router.back()} accessibilityLabel="Retour" accessibilityRole="button" hitSlop={12}>
        <Ionicons name="arrow-back" size={26} color="#172342" />
      </Pressable>
      <Text style={s.title}>Mes trajets invités</Text>
      <Pressable onPress={refetch} accessibilityLabel="Actualiser" accessibilityRole="button" hitSlop={12}>
        <Ionicons name="refresh" size={24} color="#172342" />
      </Pressable>
    </View>
    <ScrollView contentContainerStyle={s.list}>
      {isError ? <Text style={s.error}>Trajets indisponibles. Actualisez pour réessayer.</Text> :
        !currentData ? <ActivityIndicator /> : !currentData.length ? <Text>Aucun trajet invité associé.</Text> :
        currentData.map(row => <View key={row.bookingId} style={s.block}>
          <Text style={s.hint}>{new Date(row.pickedUpAt).toLocaleString('fr-FR')} · Invité {row.guestId.slice(0,8).toUpperCase()}</Text>
          <RideDetail row={row} accountId={accountId} screenActive={active} />
        </View>)}
    </ScrollView>
  </SafeAreaView>;
}

const modes: Record<string, string> = { cash: 'Espèces', electronic: 'Mobile Money', points: 'Jetons' };
const statuses: Record<string, string> = {
  pending: 'À régler', initiated: 'En cours', succeeded: 'Réglé', failed: 'Échec',
  cancelled: 'Annulé', not_required: 'Aucun règlement requis',
};
const time = (date: string) => new Date(date).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

function DriverPosition({ location }: Pick<GuestRide, 'location'>) {
  const [, tick] = useState(0);
  const [unavailable, setUnavailable] = useState(false);
  const stamp = location ? Date.parse(location.updatedAt) : 0;
  React.useEffect(() => {
    if (!recentDriverFix(stamp, Date.now())) return;
    const timer = setTimeout(() => tick(n => n + 1), Math.max(1, stamp + DRIVER_FIX_TTL - Date.now()));
    return () => clearTimeout(timer);
  }, [stamp]);
  if (!location || !recentDriverFix(stamp, Date.now())) return <Text style={s.hint}>Position du véhicule en attente</Text>;
  return <Pressable accessibilityRole="link" style={s.secondary} onPress={() => {
    if (!recentDriverFix(stamp, Date.now())) return;
    void Linking.openURL('https://www.google.com/maps/search/?api=1&query=' + location.latitude + ',' + location.longitude)
      .catch(() => setUnavailable(true));
  }}>
    <Text style={s.action}>Position à {time(location.updatedAt)} · Google Maps</Text>
    {unavailable && <Text style={s.error}>Carte indisponible</Text>}
  </Pressable>;
}

function RideDetail({ row, accountId, screenActive }: { row: GuestRow; accountId: string; screenActive: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const [ended, setEnded] = useState(!row.active);
  const scope = { accountId, bookingId: row.bookingId };
  const enabled = screenActive && (row.active || expanded);
  const { currentData: ride, isError, refetch } = useGuestRideQuery(scope, {
    skip: !enabled, pollingInterval: enabled && !ended ? 10000 : 0, refetchOnMountOrArgChange: true,
  });
  const [run] = useGuestRideActionMutation();
  React.useEffect(() => {
    if (ride) setEnded(ride.phase === 'ended');
  }, [ride]);
  const vehicle = ride?.vehicle, payment = ride?.payment;
  const details = [vehicle?.brand, vehicle?.model, vehicle?.color, vehicle?.licensePlate].filter(Boolean).join(' · ');
  const p = ride?.pause;
  const live = enabled && !ended && !isError && !!ride && ride.phase !== 'ended';
  return <>
    {live && p && <RidePause viewer="guest" key={p.id} pause={p} phase={ride.phase}
      send={async command => {
        const result = await run({ ...scope, ...command }).unwrap();
        if ('quoteId' in result) return result;
        if (result.phase === 'ended') setEnded(true);
        await refetch();
      }} />}
    <Text style={s.place}>●  {ride?.origin || row.origin}</Text>
    {!!ride?.originReference && <Text style={s.hint}>{ride.originReference}</Text>}
    <Text style={s.place}>■  {ride?.destination || row.destination}</Text>
    {!!ride?.destinationReference && <Text style={s.hint}>{ride.destinationReference}</Text>}
    {!row.active && <Pressable accessibilityRole="button" onPress={() => setExpanded(!expanded)} style={s.secondary}>
      <Text style={s.action}>{expanded ? 'Masquer les détails' : 'Trajet terminé · Voir les détails'}</Text>
    </Pressable>}
    {enabled && (isError ? <Pressable style={s.secondary} accessibilityRole="button" onPress={refetch}>
      <Text style={s.action}>Actualiser le trajet</Text>
    </Pressable> : !ride ? <ActivityIndicator /> : <>
      <Text style={s.place}>{ended || ride.phase === 'ended' ? 'Trajet terminé' : ride.phase === 'paused' ? 'Trajet en pause' : 'En route'}
        {ride.seats ? ' · ' + ride.seats + (ride.seats > 1 ? ' places' : ' place') : ''}</Text>
      {!!ride.driver && <Text style={s.place}>{ride.driver}</Text>}
      {!!details && <Text style={s.hint}>{details}</Text>}
      {live && <DriverPosition location={ride.location} />}
      <Text style={s.hint}>{[ride.departureDate && 'Prévu à ' + time(ride.departureDate),
        ride.startedAt && 'Départ à ' + time(ride.startedAt),
        ride.pickedUpAt && 'À bord à ' + time(ride.pickedUpAt),
        ride.droppedOffAt && 'Descente à ' + time(ride.droppedOffAt),
        live && ride.phase === 'ongoing' && ride.estimatedArrivalDate && 'Arrivée estimée à ' + time(ride.estimatedArrivalDate),
      ].filter(Boolean).join(' · ')}</Text>
      {payment && <Text style={s.place}>{[payment.amount == null ? 'Prix à préciser' : payment.amount === 0 ?
        'Gratuit' : payment.amount.toLocaleString('fr-FR') + ' FC',
        payment.amount !== 0 && modes[payment.mode], statuses[payment.status]].filter(Boolean).join(' · ')}</Text>}
      {!!payment && payment.waitingFees > 0 && <Text style={s.hint}>Dont {payment.waitingFees.toLocaleString('fr-FR')} FC d’attente</Text>}
    </>)}
  </>;
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#fff' },
  top: { padding: 20, flexDirection: 'row', gap: 14, alignItems: 'center' },
  title: { flex: 1, fontSize: 20, fontWeight: '700', color: '#172342' },
  list: { paddingHorizontal: 20, paddingBottom: 36 },
  block: { paddingVertical: 20, borderTopWidth: 1, borderTopColor: '#E1E5EF', gap: 12 },
  hint: { fontSize: 14, color: '#566579' },
  place: { fontSize: 17, fontWeight: '600', color: '#172342' },
  secondary: { padding: 16, borderRadius: 28, backgroundColor: '#F1F4F7', alignItems: 'center' },
  action: { fontSize: 16, textAlign: 'center', fontWeight: '700', color: '#172342' },
  error: { color: '#A21722', padding: 10 },
});
