import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import type { usePassengerNavigationController } from '@/hooks/passenger-navigation/usePassengerNavigationController';
import { NavigationLoading } from '@/features/navigation/NavigationLoading';
import { useRescueOffersQuery } from '@/store/api/guestRidesApi';
import { PassengerNavigationMap } from './PassengerNavigationMap';
import { DRIVER_FIX_TTL, recentDriverFix, remoteRideState } from './remoteRideState';

type Model = ReturnType<typeof usePassengerNavigationController>;

function GuestRescueLink({ data }: { data: Model['data'] }) {
  const { currentData, isError } = useRescueOffersQuery(data.passengerId ?? '', {
    skip: !data.passengerId || !data.isScreenActive || !data.isOnline, refetchOnMountOrArgChange: true,
  });
  const offer = currentData?.find(item => item.guest && item.bookingId === data.booking?.id);
  if (isError || !offer) return null;
  return <Pressable accessibilityRole="button" style={s.details}
    onPress={() => data.router.push({ pathname: '/ride-rescue', params: { id: offer.bookingId } })}>
    <Text style={s.link}>Véhicule de secours · Voir le prix</Text>
  </Pressable>;
}

export function GuestRideMonitor({ model, onLayout }: { model: Model; onLayout: () => void }) {
  const { data, state, driverCamera } = model;
  const booking = data.booking!, trip = data.trip!;
  const ride = remoteRideState(booking, trip, data.passengerId);
  const active = ride.live && data.isScreenActive && data.isOnline && !data.offlineBooking && !data.offlineTrip;
  const timestamp = state.lastUpdate?.getTime();
  const [, tick] = useState(0);
  useEffect(() => {
    if (!active || !timestamp || !recentDriverFix(timestamp, Date.now())) return;
    const timer = setTimeout(() => tick(n => n + 1), Math.max(1, timestamp + DRIVER_FIX_TTL - Date.now()));
    return () => clearTimeout(timer);
  }, [active, timestamp]);
  const fresh = active && !!driverCamera.displayedDriverLocation && recentDriverFix(timestamp, Date.now());
  const hint = !ride.owner ? 'Ouvrez le trajet depuis vos réservations.'
    : ride.ended ? 'Le suivi du véhicule est terminé.'
    : !data.isOnline || data.offlineBooking || data.offlineTrip ? 'Hors connexion · Suivi en pause'
    : ride.pause === 'pending' ? 'Votre invité peut répondre à la demande du conducteur.'
    : ride.pause === 'confirmed' ? 'Votre invité peut attendre la reprise ou confirmer sa descente.'
    : !ride.live ? 'Le suivi commence au démarrage du trajet.'
    : fresh ? 'Position du conducteur · ' + state.lastUpdate!.toLocaleTimeString('fr-FR')
    : timestamp ? 'Signal GPS en attente de mise à jour' : 'En attente de la position du conducteur';
  const next = ride.onboard || ride.ended
    ? booking.passengerDestination || trip.arrival?.address
    : booking.passengerOrigin || trip.departure?.address;
  return <View style={[s.screen, { paddingTop: data.insets.top }]} onLayout={onLayout}>
    <StatusBar barStyle="dark-content" backgroundColor="white" />
    <View style={s.row}>
      <Pressable accessibilityRole="button" accessibilityLabel="Retour" onPress={state.navigateBackSafely} style={s.icon}>
        <Ionicons name="arrow-back" size={24} color="#202C4C" />
      </Pressable>
      <View style={s.copy}>
        <Text style={s.title}>Suivi à distance</Text>
        {ride.owner && <Text numberOfLines={1} style={s.secondary}>Pour {booking.guestPassenger?.name || 'votre invité'}</Text>}
      </View>
    </View>
    <View style={s.map}>
      {ride.owner && state.isNavigationMapReady
        ? <PassengerNavigationMap state={state} camera={model.camera} context={model.context}
            handleTrackingMarkerReady={model.handleTrackingMarkerReady}
            driverCamera={fresh ? driverCamera : { ...driverCamera, displayedDriverLocation: null }}
            data={data} coordinates={model.coordinates} presentation={model.presentation} />
        : ride.owner && <NavigationLoading compact label="Préparation de la carte" />}
    </View>
    <ScrollView style={s.summary} contentContainerStyle={{ paddingBottom: Math.max(data.insets.bottom, 12) }}>
      <View style={s.row}>
        <View style={[s.dot, fresh && s.live]} />
        <View style={s.copy}>
          <Text accessibilityLiveRegion="polite" style={s.title}>{ride.status}</Text>
          <Text style={s.secondary}>{hint}</Text>
        </View>
        {fresh && <Pressable accessibilityRole="button" accessibilityLabel="Recentrer sur le conducteur" style={s.icon}
          onPress={() => {
            const center = driverCamera.displayedDriverLocation;
            if (center && state.isNativeMapReady) state.mapRef.current?.animateCamera({ center }, { duration: 350 });
          }}>
          <Ionicons name="locate-outline" size={23} color="#BE400D" />
        </Pressable>}
      </View>
      {ride.owner && !!next && <Text style={s.next} numberOfLines={2}>
        {ride.onboard || ride.ended ? 'Arrivée' : 'Prise en charge'} · {next}
      </Text>}
      {ride.owner && ride.ended && <GuestRescueLink data={data} />}
      {ride.owner && ride.ended && <Pressable accessibilityRole="button" style={s.details}
        onPress={() => data.router.push(`/trip/${trip.id}`)}><Text style={s.link}>Détails et paiement</Text></Pressable>}
    </ScrollView>
  </View>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FFF' },
  row: { paddingHorizontal: 16, paddingVertical: 12, gap: 12, flexDirection: 'row', alignItems: 'center' },
  title: { color: '#202C4C', fontSize: 19, fontWeight: '700' },
  secondary: { color: '#52617B', fontSize: 14, marginTop: 2 },
  icon: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#F5F6F8', alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1 }, map: { flex: 1, overflow: 'hidden', backgroundColor: '#F2F3F5' },
  summary: { flexGrow: 0, maxHeight: '38%' },
  dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: '#8D97AC' },
  live: { backgroundColor: '#16854C' },
  next: { color: '#202C4C', fontSize: 15, fontWeight: '600', paddingHorizontal: 16, paddingBottom: 6 },
  details: { padding: 14, alignItems: 'center' }, link: { fontSize: 16, fontWeight: '700', color: '#BE400D' },
});
