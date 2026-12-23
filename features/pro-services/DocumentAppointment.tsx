import { Ionicons } from '@expo/vector-icons';
import React, { useRef, useState } from 'react';
import { Text, View } from 'react-native';
import type { ProCase } from '@/types/proServices';
import { useRespondAppointmentMutation } from '@/store/api/proServicesApi';
import { ServiceButton } from '@/features/pro-services/ServiceLayout';
import { d, flow } from './documentFlow.styles';
import { proError } from './model';

const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/** French date written out by hand: Hermes may ignore locale options in toLocaleString. */
export function appointmentWhen(iso: string) {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return { day: 'Date à confirmer', time: '' };
  const day = `${DAYS[date.getDay()]} ${date.getDate() === 1 ? '1er' : date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
  return { day: day[0].toUpperCase() + day.slice(1), time: `${date.getHours()} h ${String(date.getMinutes()).padStart(2, '0')}` };
}

export function DocumentAppointment({ item, active }: { item: ProCase; active: boolean }) {
  const [respond,state] = useRespondAppointmentMutation();
  const [message,setMessage] = useState('');
  const lock = useRef(false);
  const slot = item.quote?.intake?.appointment;
  if (!item.awaitingSignatures || !slot) return null;
  const respondToSlot = async (answer: 'confirmed' | 'reschedule') => {
    if (!active || lock.current) return;
    lock.current = true; setMessage('');
    try {
      await respond({ id: item.id, slotId: slot.id, answer }).unwrap();
      setMessage(answer === 'confirmed' ? 'Rendez-vous confirmé.' : 'Demande de report envoyée.');
    } catch(error) { setMessage(proError(error)); }
    finally { lock.current = false; }
  };
  const confirmed = slot.state === 'confirmed', moved = slot.state === 'reschedule';
  const when = appointmentWhen(slot.startsAt);
  return <View style={[d.card, confirmed && d.cardDone]}>
    <View style={d.top}>
      <View style={[d.badge, confirmed && { backgroundColor: '#DDF0E4' }]}>
        <Ionicons name={confirmed ? 'checkmark-circle-outline' : moved ? 'time-outline' : 'calendar-outline'} size={22}
          color={confirmed ? flow.done : flow.accentText} />
      </View>
      <View style={[d.flex, { gap: 2 }]}>
        <Text accessibilityRole="header" style={d.label}>{confirmed ? 'Rendez-vous confirmé' :
          moved ? 'Nouveau créneau demandé' : 'Votre rendez-vous'}</Text>
        {moved ? <Text style={d.body}>Zwanga vous proposera un autre créneau.</Text> : <>
          <Text style={[d.label, { fontSize: 17, lineHeight: 23 }]}>{when.day}</Text>
          {!!when.time && <Text style={d.body}>{when.time} · heure de votre téléphone</Text>}
        </>}
      </View>
    </View>
    {!moved && <>
      <View style={d.top}>
        <Ionicons name="location-outline" size={20} color={flow.muted} />
        <Text selectable style={[d.body, d.fill]}>{slot.address}</Text>
      </View>
      <View style={d.top}>
        <Ionicons name="documents-outline" size={20} color={flow.muted} />
        <Text style={[d.body, d.fill]}>Apportez vos originaux pour finaliser le contrat.</Text>
      </View>
      {slot.state === 'proposed' && Date.parse(slot.startsAt) > Date.now() &&
        <ServiceButton title="Confirmer ce rendez-vous" icon="checkmark-outline" disabled={!active || state.isLoading} onPress={() => void respondToSlot('confirmed')} />}
      <ServiceButton title="Demander un autre créneau" secondary disabled={!active || state.isLoading}
        onPress={() => void respondToSlot('reschedule')} />
    </>}
    {!!message && <Text accessibilityLiveRegion="polite" style={d.body}>{message}</Text>}
  </View>;
}
