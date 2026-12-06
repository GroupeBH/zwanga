import { Colors } from '@/constants/styles';
import { RideModal as Modal } from '@/features/navigation/RideModal';
import { RIDE_OVERLAY_PRIORITY } from '@/features/navigation/rideOverlayStore';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { quotePresentation, type DestinationChangeQuote } from './destinationChangeModel';

interface Props {
  visible: boolean;
  destination: string;
  quote: DestinationChangeQuote | null;
  notice: string | null;
  error: string | null;
  busy: 'quote' | 'submit' | 'cancel' | null;
  now: number;
  bottomInset: number;
  onConfirm: () => void;
  onRequote: () => void;
  onChooseAnother: () => void;
  onClose: () => void;
}

/** Explicit confirmation of the displayed price. Closing it sends nothing. */
export function DestinationChangeQuoteSheet(props: Props) {
  const { height } = useWindowDimensions();
  const view = props.quote ? quotePresentation(props.quote, props.now) : null;
  const submitting = props.busy === 'submit', quoting = props.busy === 'quote';
  return <Modal visible={props.visible} transparent animationType="slide" priority={RIDE_OVERLAY_PRIORITY.confirmation}
    onRequestClose={props.onClose}>
    <View style={styles.overlay}>
      <View style={[styles.sheet, { paddingBottom: Math.max(props.bottomInset, 16) + 8, maxHeight: height * 0.86 }]}>
        <View style={styles.handle} />
        <Text accessibilityRole="header" style={styles.title}>Nouvelle destination</Text>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content} bounces={false} showsVerticalScrollIndicator>
          <View style={styles.destination}>
            <Ionicons name="flag-outline" size={20} color={Colors.primaryDark} />
            <Text style={styles.destinationText}>{props.destination}</Text>
          </View>
          {props.notice && <Text accessibilityRole="alert" style={styles.notice}>{props.notice}</Text>}
          {quoting && <View style={styles.loading} accessibilityLiveRegion="polite">
            <ActivityIndicator size="small" color={Colors.primary} />
            <Text style={styles.detail}>Calcul du nouveau prix selon la position du véhicule…</Text>
          </View>}
          {view && !quoting && <>
            <View style={styles.fares} accessibilityLabel={`Prix actuel ${view.currentFare}, nouveau prix ${view.newFare}. ${view.difference.label}.`}>
              <View style={styles.fare}>
                <Text style={styles.label}>Prix actuel</Text>
                <Text style={styles.currentFare}>{view.currentFare}</Text>
              </View>
              <Ionicons name="arrow-forward" size={20} color={Colors.gray[600]} accessible={false} />
              <View style={styles.fare}>
                <Text style={styles.label}>Nouveau prix</Text>
                <Text style={styles.newFare}>{view.newFare}</Text>
              </View>
            </View>
            <Text style={[styles.difference, view.difference.tone === 'increase' && styles.increase,
              view.difference.tone === 'decrease' && styles.decrease]}>{view.difference.label}</Text>
            <View style={styles.distances}>
              <Text style={styles.detail}>Déjà parcouru : {view.travelled}</Text>
              <Text style={styles.detail}>Reste jusqu’à la nouvelle destination : {view.remaining}</Text>
              <Text style={styles.detail}>Trajet total : {view.total}{view.rate ? ` · ${view.rate}` : ''}</Text>
            </View>
            <Text style={styles.detail}>Le nouveau prix se règle à l’arrivée. Rien ne change tant que le conducteur n’a pas accepté.</Text>
            <Text accessibilityLiveRegion="polite" style={[styles.validity, view.expired && styles.increase]}>{view.validity}</Text>
          </>}
          {props.error && <Text accessibilityRole="alert" style={styles.error}>{props.error}</Text>}
        </ScrollView>
        <View style={styles.actions}>
          {view && !view.expired && !quoting ? <TouchableOpacity accessibilityRole="button" disabled={submitting}
            accessibilityState={{ disabled: submitting, busy: submitting }} accessibilityLabel={`Confirmer la nouvelle destination au prix de ${view.newFare}`}
            style={[styles.button, styles.primary, submitting && styles.disabled]} onPress={props.onConfirm}>
            {submitting && <ActivityIndicator size="small" color={Colors.white} />}
            <Text style={styles.primaryText}>{submitting ? 'Envoi au conducteur…' : `Confirmer · ${view.newFare}`}</Text>
          </TouchableOpacity> : !quoting && <TouchableOpacity accessibilityRole="button" style={[styles.button, styles.primary]} onPress={props.onRequote}>
            <Text style={styles.primaryText}>{view?.expired ? 'Recalculer le prix' : 'Réessayer le calcul'}</Text>
          </TouchableOpacity>}
          {!submitting && <View style={styles.secondaryRow}>
            <TouchableOpacity accessibilityRole="button" style={[styles.button, styles.secondary]} onPress={props.onChooseAnother} disabled={quoting}>
              <Text style={styles.secondaryText}>Autre lieu</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" style={[styles.button, styles.secondary]} onPress={props.onClose}>
              <Text style={styles.secondaryText}>Garder ma destination</Text>
            </TouchableOpacity>
          </View>}
        </View>
      </View>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(15, 23, 42, 0.55)' },
  sheet: { backgroundColor: Colors.white, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 20, paddingTop: 8 },
  handle: { alignSelf: 'center', width: 42, height: 4, borderRadius: 2, marginBottom: 12, backgroundColor: Colors.gray[300] },
  title: { color: Colors.gray[900], fontSize: 20, fontWeight: '700' },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { gap: 10, paddingVertical: 12 },
  destination: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  destinationText: { flex: 1, color: Colors.gray[900], fontSize: 15, lineHeight: 21, fontWeight: '600' },
  notice: { color: Colors.gray[900], backgroundColor: Colors.warning + '22', borderRadius: 12, padding: 10, fontSize: 13, lineHeight: 19 },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12 },
  fares: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 14, backgroundColor: Colors.gray[100] },
  fare: { flex: 1, minWidth: 0, gap: 2 },
  label: { color: Colors.gray[700], fontSize: 12, fontWeight: '600' },
  currentFare: { color: Colors.gray[700], fontSize: 17, fontWeight: '600' },
  newFare: { color: Colors.gray[900], fontSize: 24, fontWeight: '800' },
  difference: { color: Colors.gray[800], fontSize: 14, fontWeight: '700' },
  increase: { color: Colors.dangerDark },
  decrease: { color: Colors.successDark },
  distances: { gap: 2 },
  detail: { color: Colors.gray[600], fontSize: 13, lineHeight: 19 },
  validity: { color: Colors.gray[800], fontSize: 13, fontWeight: '600' },
  error: { color: Colors.dangerDark, fontSize: 13, lineHeight: 19 },
  actions: { gap: 8, paddingTop: 4 },
  secondaryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { minHeight: 48, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  primary: { backgroundColor: Colors.primary },
  primaryText: { color: Colors.white, fontSize: 15, fontWeight: '700', flexShrink: 1, textAlign: 'center' },
  secondary: { flex: 1, minWidth: 130, borderWidth: 1, borderColor: Colors.gray[300], backgroundColor: Colors.white },
  secondaryText: { color: Colors.gray[800], fontSize: 14, fontWeight: '600', textAlign: 'center' },
  disabled: { opacity: 0.65 },
});
