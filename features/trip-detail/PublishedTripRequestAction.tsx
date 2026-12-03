import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text } from 'react-native';
import type { Href } from 'expo-router';
import type { Booking, Trip } from '@/types';
import { canRequestPublishedTrip, publishedTripRequestHref } from './publishedTripRequest';

export function PublishedTripRequestAction({ trip, isOwner, booking, disabled, onOpen }: {
  trip: Trip; isOwner: boolean; booking?: Booking | null; disabled?: boolean; onOpen: (href: Href) => void;
}) {
  if (!canRequestPublishedTrip(trip, isOwner, booking)) return null;
  return <Pressable style={s.action} accessibilityRole="button" disabled={disabled}
    accessibilityLabel="Commander avec ce conducteur à un autre horaire"
    accessibilityHint="Reprendre ces adresses et choisir votre heure. Le conducteur devra accepter."
    onPress={() => { if (!disabled) onOpen(publishedTripRequestHref(trip)); }}>
    <Ionicons name="time-outline" size={18} color="#B83D0D" accessible={false} />
    <Text style={s.label}>Autre horaire ? Commander avec ce conducteur</Text>
  </Pressable>;
}
const s = StyleSheet.create({ action: { minHeight: 44, paddingVertical: 10, paddingHorizontal: 4,
  flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
label: { flexShrink: 1, fontSize: 14, fontWeight: '600', color: '#B83D0D', textAlign: 'center' } });
