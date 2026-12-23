import { useIsFocused } from '@react-navigation/native';
import { usePathname, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useGuestRidesQuery, useRescueOffersQuery } from '@/store/api/guestRidesApi';
import { useAppSelector } from '@/store/hooks';

export function GuestRideEntry({ activeOnly = false }: { activeOnly?: boolean }) {
  const account = useAppSelector(state => state.auth.user);
  const router = useRouter();
  const path = usePathname();
  const focused = useIsFocused();
  const insets = useSafeAreaInsets();
  const offers = useRescueOffersQuery(account?.id ?? '', {
    skip: !focused || !account?.id, refetchOnMountOrArgChange: 15, refetchOnReconnect: true,
  });
  const { currentData, isError } = useGuestRidesQuery(account?.id ?? '', {
    skip: !account?.id || !focused || account.isPhoneVerified === false,
    refetchOnMountOrArgChange: 30, refetchOnReconnect: true,
  });
  const active = currentData?.find(item => item.active);
  // Mes trajets already shows every available offer and the full history entry.
  if (!focused || (activeOnly && path === '/trips')) return null;
  return <>
    {!offers.isError && offers.currentData?.slice(0, activeOnly ? 1 : undefined).map(item =>
      <Pressable key={item.bookingId} accessibilityRole="button"
        style={[s.bar, { backgroundColor: '#B93B09' }, activeOnly && { paddingTop: insets.top + 10 }]}
        onPress={() => router.push({ pathname: '/ride-rescue', params: { id: item.bookingId } })}>
        <Ionicons name="car-outline" color="white" size={20} />
        <Text style={s.text} numberOfLines={2}>Véhicule de secours{item.guest ? ' pour votre invité' : ''} · {item.destination}</Text>
        <Ionicons name="chevron-forward" color="white" size={20} />
      </Pressable>)}
  {!isError && !!currentData?.length && (!activeOnly || !!active) &&
  <Pressable accessibilityRole="button" onPress={() => router.push('/guest-rides')}
    style={[s.bar, activeOnly && { paddingTop: insets.top + 10 }]}>
    <Ionicons name="ticket-outline" color="white" size={20} />
    <Text style={s.text}>{active ? 'Trajet invité · Gérer mes arrêts' : 'Mes trajets comme invité'}</Text>
    <Ionicons name="chevron-forward" color="white" size={20} />
  </Pressable>}
  </>;
}
const s = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#1C2A4B', paddingVertical: 12, paddingHorizontal: 18, gap: 10 },
  text: { color: 'white', fontSize: 15, fontWeight: '700', flex: 1 },
});
