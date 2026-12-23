import { Colors } from '@/constants/styles';
import { pickupVehicleDetails } from '@/features/navigation/pickupAwareness';
import { pickupDriverDetails } from '@/features/navigation/PickupDriverDetails';
import type { Trip } from '@/types';
import { Ionicons } from '@expo/vector-icons';
import React, { memo, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

export const PASSENGER_RIDE_STEPS = ['Prise en charge', 'En route', 'Arrivée'] as const;

/** Where the ride stands, always at the same place of the panel: done, current, still to come. */
export function PassengerRideSteps({ step }: { step: 0 | 1 | 2 }) {
  // Announced when it changes: the steps now carry « en route » alone, without a sentence repeating it below.
  return <View testID="passenger-ride-steps" style={s.steps} accessible accessibilityRole="progressbar" accessibilityLiveRegion="polite"
    accessibilityLabel={`Étape ${step + 1} sur 3 : ${PASSENGER_RIDE_STEPS[step]}.${step < 2 ? ` Ensuite : ${PASSENGER_RIDE_STEPS[step + 1]}.` : ''}`}>
    {PASSENGER_RIDE_STEPS.map((label, index) => <React.Fragment key={label}>
      {index > 0 && <View style={[s.link, index <= step && s.linkDone]} />}
      <View style={s.step}>
        <Ionicons name={index < step ? 'checkmark-circle' : index === step ? 'radio-button-on' : 'ellipse-outline'} size={14}
          color={index < step ? Colors.successDark : index === step ? Colors.primary : Colors.gray[400]} />
        <Text style={[s.stepLabel, index < step && s.stepDone, index === step && s.stepCurrent]}>{label}</Text>
      </View>
    </React.Fragment>)}
  </View>;
}

/**
 * Who is coming and in which vehicle, with the contact button where the name is.
 * Reuses the assigned trip: no extra profile query; one bounded image.
 */
export const PassengerRideDriverCard = memo(function PassengerRideDriverCard({ trip, beforeBoarding, onContact, contactDisabled }: {
  trip?: Trip | null; beforeBoarding?: boolean; onContact?: () => void; contactDisabled?: boolean;
}) {
  const { name, photo } = pickupDriverDetails(trip);
  const vehicle = pickupVehicleDetails(trip);
  const [failedPhoto, setFailedPhoto] = useState<string | null>(null);
  const showPhoto = Boolean(photo && failedPhoto !== photo);
  const description = [vehicle.name, vehicle.color].filter(Boolean).join(' · ');
  return <View testID="passenger-ride-driver" style={s.driver}>
    <View style={s.avatar}>
      <Ionicons name="person" size={22} color={Colors.gray[500]} />
      {showPhoto ? <Image source={{ uri: photo }} style={s.photo} resizeMode="cover" resizeMethod="resize" fadeDuration={0}
        onError={() => setFailedPhoto(photo)} accessible={false} /> : null}
    </View>
    <View style={s.identity} accessible
      accessibilityLabel={`Votre conducteur : ${name || 'nom non disponible'}. Véhicule : ${description || 'à confirmer avec le conducteur'}. Plaque : ${vehicle.plate || 'à confirmer avec le conducteur'}.${vehicle.plate && beforeBoarding ? ' À vérifier avant de monter.' : ''}`}>
      <Text style={s.name} numberOfLines={1}>{name || 'Votre conducteur'}</Text>
      <Text style={s.vehicle}>{description || 'Véhicule à confirmer avec le conducteur'}</Text>
      {vehicle.plate ? <View style={s.plateRow}>
        <Text style={s.plate}>{vehicle.plate}</Text>
        {/* Short enough to stay beside the plate on a small phone; the screen reader says it in full. */}
        {beforeBoarding && <Text style={s.plateHint}>à vérifier</Text>}
      </View> : null}
    </View>
    {onContact && <TouchableOpacity style={[s.contact, contactDisabled && s.disabled]} disabled={contactDisabled} onPress={onContact}
      accessibilityRole="button" accessibilityLabel="Contacter le conducteur" accessibilityState={{ disabled: Boolean(contactDisabled) }}>
      <Ionicons name="call-outline" size={19} color={Colors.primaryDark} />
      <Text style={s.contactLabel}>Contacter</Text>
    </TouchableOpacity>}
  </View>;
});

/** One action of the ride, described once and shown either in the quick row or in the ride details. */
export interface RideOption {
  key: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  /** One short word under the icon of the quick row. */
  label: string;
  /** The full name, in the ride details. */
  title: string;
  /** What happens when it is pressed; also the screen reader hint. */
  description: string;
  accessibilityLabel: string;
  onPress: () => void;
  danger?: boolean;
  busy?: boolean;
  disabled?: boolean;
  /** For an action that opens a sheet. */
  expanded?: boolean;
}

const optionState = (option: RideOption) => ({ disabled: Boolean(option.disabled), busy: Boolean(option.busy),
  ...(option.expanded === undefined ? {} : { expanded: option.expanded }) });

/** One of at most four equal actions under the ride status: icon above a short word, on a single row. */
export function RideQuickAction({ option }: { option: RideOption }) {
  const color = option.danger ? Colors.dangerDark : Colors.primaryDark;
  return <TouchableOpacity testID={`ride-quick-${option.key}`} style={[rideQuickStyles.action, option.disabled && s.disabled]} activeOpacity={0.8}
    disabled={option.disabled} onPress={option.onPress} accessibilityRole="button" accessibilityLabel={option.accessibilityLabel}
    accessibilityHint={option.description} accessibilityState={optionState(option)}>
    {option.busy ? <ActivityIndicator size="small" color={color} /> : <Ionicons name={option.icon} size={22} color={color} />}
    <Text style={[rideQuickStyles.label, option.danger && s.dangerLabel]}>{option.label}</Text>
  </TouchableOpacity>;
}

/** The same action in the ride details: its full name and what happens, on one row. */
export function RideOptionRow({ option }: { option: RideOption }) {
  const color = option.danger ? Colors.dangerDark : Colors.primaryDark;
  return <TouchableOpacity testID={`ride-option-${option.key}`} style={[s.option, option.disabled && s.disabled]} activeOpacity={0.8}
    disabled={option.disabled} onPress={option.onPress} accessibilityRole="button" accessibilityLabel={option.accessibilityLabel}
    accessibilityHint={option.description} accessibilityState={optionState(option)}>
    <View style={[s.optionIcon, option.danger && s.optionIconDanger]}>
      {option.busy ? <ActivityIndicator size="small" color={color} /> : <Ionicons name={option.icon} size={21} color={color} />}
    </View>
    <View style={s.optionCopy}>
      <Text style={[s.optionTitle, option.danger && s.dangerLabel]}>{option.title}</Text>
      <Text style={s.optionText}>{option.description}</Text>
    </View>
    <Ionicons name="chevron-forward" size={18} color={Colors.gray[500]} />
  </TouchableOpacity>;
}

export const rideQuickStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'stretch', gap: 8 },
  action: { flex: 1, flexBasis: 0, minWidth: 0, minHeight: 56, alignItems: 'center', justifyContent: 'center', gap: 4,
    paddingHorizontal: 4, paddingVertical: 8, borderRadius: 14, borderWidth: 1, borderColor: Colors.gray[200], backgroundColor: Colors.gray[50] },
  label: { color: Colors.gray[900], fontSize: 12, lineHeight: 16, fontWeight: '700', textAlign: 'center' },
});

const s = StyleSheet.create({
  steps: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, paddingBottom: 8 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  link: { flexGrow: 1, flexBasis: 8, minWidth: 8, height: 2, borderRadius: 1, backgroundColor: Colors.gray[200] },
  linkDone: { backgroundColor: Colors.primary },
  stepLabel: { fontSize: 12, lineHeight: 16, color: Colors.gray[600] },
  stepDone: { color: Colors.gray[700] },
  stepCurrent: { color: Colors.gray[900], fontWeight: '700' },
  driver: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  avatar: { width: 44, height: 44, borderRadius: 22, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.gray[100] },
  photo: { ...StyleSheet.absoluteFillObject, width: 44, height: 44 },
  identity: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontSize: 15, lineHeight: 20, fontWeight: '700', color: Colors.gray[900] },
  vehicle: { fontSize: 13, lineHeight: 18, color: Colors.gray[700] },
  plateRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 6, rowGap: 2 },
  plate: { fontSize: 13, lineHeight: 18, fontWeight: '700', letterSpacing: 0.8, color: Colors.gray[900],
    backgroundColor: Colors.gray[100], borderRadius: 6, paddingHorizontal: 6, overflow: 'hidden' },
  plateHint: { fontSize: 11, lineHeight: 16, color: Colors.gray[600] },
  contact: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, borderRadius: 14,
    borderWidth: 1, borderColor: Colors.gray[200], backgroundColor: Colors.white },
  contactLabel: { fontSize: 12, fontWeight: '700', color: Colors.primaryDark },
  dangerLabel: { color: Colors.dangerDark },
  disabled: { opacity: 0.5 },
  option: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 12,
    borderRadius: 14, borderWidth: 1, borderColor: Colors.gray[200], backgroundColor: Colors.white },
  optionIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.gray[50] },
  optionIconDanger: { backgroundColor: Colors.danger + '12' },
  optionCopy: { flex: 1, minWidth: 0, gap: 2 },
  optionTitle: { fontSize: 15, lineHeight: 20, fontWeight: '700', color: Colors.gray[900] },
  optionText: { fontSize: 12, lineHeight: 17, color: Colors.gray[600] },
});
