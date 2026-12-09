import LocationPickerModal from '@/components/LocationPickerModal';
import { Colors } from '@/constants/styles';
import type { usePassengerDestinationChange } from '@/hooks/destination-change/usePassengerDestinationChange';
import type { Booking, Trip } from '@/types';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { useRouter, type Href } from 'expo-router';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { DestinationChangeQuoteSheet } from './DestinationChangeQuoteSheet';
import { formatCountdown, formatFare } from './destinationChangeModel';

interface Props {
  /** The single instance of the hook, owned by the ride panel: its action tile calls `model.openPicker`. */
  model: ReturnType<typeof usePassengerDestinationChange>;
  booking: Booking;
  trip: Trip;
  active: boolean;
  bottomInset: number;
}

/**
 * Passenger side of an in-ride destination change: wait, cancel, read the driver's answer, plus the address picker
 * and the price confirmation. Nothing is laid out while there is nothing to say.
 */
export function PassengerDestinationChange({ model, booking, trip, active, bottomInset }: Props) {
  const router = useRouter();
  const { view } = model;
  const destination = booking.passengerDestinationCoordinates ? {
    ...booking.passengerDestinationCoordinates,
    title: booking.passengerDestination || trip.arrival.address || 'Destination actuelle',
    address: booking.passengerDestination || trip.arrival.address || '',
  } : null;
  const cancelling = model.busy === 'cancel';
  return <>
    {model.rejectedChange && <TouchableOpacity accessibilityRole="button" disabled={!active}
      style={styles.recovery} onPress={() => router.push({ pathname: '/booking/change-driver/[id]', params: { id: booking.id } } as Href)}>
      <Ionicons name="swap-horizontal-outline" size={22} color={Colors.primaryDark} />
      <View style={styles.copy}><Text style={styles.linkText}>{booking.status === 'completed' ? 'Reprendre vers ma destination' : 'Changer de conducteur'}</Text>
        <Text style={styles.text}>Continuer vers {model.rejectedChange.proposedDestination}</Text></View>
      <Ionicons name="chevron-forward" size={18} color={Colors.primaryDark} />
    </TouchableOpacity>}
  {(view.kind !== 'none' || model.statusUnavailable) && <View testID="passenger-destination-change" style={styles.container}>
    {view.kind === 'result' && <View style={[styles.card, view.tone === 'success' ? styles.success : styles.warning]} accessibilityLiveRegion="polite">
      <Ionicons name={view.tone === 'success' ? 'checkmark-circle-outline' : 'alert-circle-outline'} size={22}
        color={view.tone === 'success' ? Colors.successDark : Colors.warningDark} />
      <View style={styles.copy}>
        <Text style={styles.title}>{view.title}</Text>
        <Text style={styles.text}>{view.message}</Text>
        <TouchableOpacity accessibilityRole="button" style={styles.link} onPress={model.dismissResult}>
          <Text style={styles.linkText}>Compris</Text>
        </TouchableOpacity>
      </View>
    </View>}

    {view.kind === 'pending' && <View style={[styles.card, styles.pending]} accessibilityLiveRegion="polite">
      <Ionicons name="hourglass-outline" size={22} color={Colors.warningDark} />
      <View style={styles.copy}>
        <Text style={styles.title}>Nouvelle destination · en attente du conducteur</Text>
        <Text style={styles.text}>{view.change.proposedDestination}</Text>
        <Text style={styles.text}>Nouveau prix : {formatFare(view.change.proposedPassengerAmount)} (actuel : {formatFare(view.change.previousPassengerAmount)}), à régler à l’arrivée.</Text>
        <Text style={styles.text}>{view.seconds > 0
          ? `Réponse attendue avant ${formatCountdown(view.seconds)}. Rien ne change tant que le conducteur n’a pas accepté.`
          : 'Délai écoulé. Vérification de la réponse…'}</Text>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Annuler ma demande de changement de destination"
          accessibilityState={{ disabled: cancelling, busy: cancelling }} disabled={cancelling}
          style={[styles.cancel, cancelling && styles.disabled]} onPress={() => { void model.cancelRequest(); }}>
          {cancelling && <ActivityIndicator size="small" color={Colors.danger} />}
          <Text style={styles.cancelText}>{cancelling ? 'Annulation…' : 'Annuler la demande'}</Text>
        </TouchableOpacity>
        {model.cancelError && <Text accessibilityRole="alert" style={styles.error}>{model.cancelError}</Text>}
      </View>
    </View>}

    {model.statusUnavailable && <TouchableOpacity accessibilityRole="button" style={styles.link} onPress={() => { void model.retryStatus(); }}>
      <Text style={styles.text}>Changement de destination : état indisponible. <Text style={styles.linkText}>Réessayer</Text></Text>
    </TouchableOpacity>}
  </View>}

    <LocationPickerModal visible={model.pickerVisible} active={active} title="Nouvelle destination"
      contextLabel="Choisissez le lieu, puis vérifiez le nouveau prix avant de confirmer." confirmLabel="Voir le nouveau prix"
      initialLocation={destination} autoLocateOnOpen={false}
      onClose={model.closePicker} onSelect={model.selectDestination} />
    <DestinationChangeQuoteSheet visible={Boolean(model.draft) && !model.pickerVisible}
      destination={model.draft?.input.destination ?? ''} quote={model.draft?.quote ?? null}
      notice={model.draft?.notice ?? null} error={model.draft?.error ?? null}
      busy={model.busy} now={model.now} bottomInset={bottomInset}
      onConfirm={() => { void model.confirm(); }} onRequote={model.requote}
      onChooseAnother={model.openPicker} onClose={model.closeDraft} />
  </>;
}

const styles = StyleSheet.create({
  recovery: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, marginBottom: 8, borderRadius: 14, backgroundColor: Colors.primary + '12', minHeight: 50 },
  container: { gap: 8 },
  card: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, borderRadius: 14, borderWidth: 1 },
  pending: { borderColor: Colors.warning + '44', backgroundColor: Colors.warning + '12' },
  warning: { borderColor: Colors.warning + '44', backgroundColor: Colors.warning + '12' },
  success: { borderColor: Colors.success + '44', backgroundColor: Colors.success + '12' },
  copy: { flex: 1, minWidth: 0, gap: 3 },
  title: { color: Colors.gray[900], fontSize: 14, fontWeight: '700' },
  text: { color: Colors.gray[700], fontSize: 13, lineHeight: 18 },
  error: { color: Colors.dangerDark, fontSize: 13, lineHeight: 18 },
  link: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  linkText: { color: Colors.primaryDark, fontSize: 14, fontWeight: '700' },
  cancel: { minHeight: 44, marginTop: 4, borderRadius: 12, borderWidth: 1, borderColor: Colors.danger + '33', backgroundColor: Colors.white,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 12 },
  cancelText: { color: Colors.danger, fontSize: 14, fontWeight: '700' },
  disabled: { opacity: 0.65 },
});
