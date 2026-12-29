import { useState } from 'react';
import { Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/styles';
import { homeRequestStyles as s } from '@/features/trip-request/homeRequestStyles';
import { TRIP_PAYMENT_MODE_OPTIONS } from '@/features/trip-request/requestFormModel';
import type { RequestTripController } from '@/hooks/trip-request/useRequestTripController';
import { RequestBudgetFields } from './RequestBudgetFields';
import { RequestDriverPicker } from './RequestDriverPicker';
import { suggestRequestReference } from '@/features/trip-request/requestReference';

export function HomeRequestExtras({ form }: { form: RequestTripController }) {
  const [showOptions, setShowOptions] = useState(false);
  const [showExtras, setShowExtras] = useState(false);
  const departureSuggested = suggestRequestReference(form.departureAddress, form.departureLocation);
  const arrivalSuggested = suggestRequestReference(form.arrivalAddress, form.arrivalLocation);
  const hasExtraReference = (!departureSuggested && form.departureReference) || (!arrivalSuggested && form.arrivalReference);
  const payment = TRIP_PAYMENT_MODE_OPTIONS.find(option => option.id === form.requestPaymentMode)?.label ?? 'Paiement à choisir';
  return <>
    <TouchableOpacity style={s.extrasToggle} accessibilityRole="button" accessibilityState={{ expanded: showOptions }}
      accessibilityLabel={`Modifier le paiement et les places : ${payment}, ${form.requestSeatsLabel}`}
      onPress={() => setShowOptions(value => !value)}>
      <Ionicons name="wallet-outline" size={20} color={Colors.gray[700]} />
      <Text style={[s.locationText, s.locationCopy]}>{payment} · {form.numberOfSeats} place{form.numberOfSeats > 1 ? 's' : ''}</Text>
      <Ionicons name={showOptions ? 'chevron-up' : 'chevron-down'} size={18} color={Colors.gray[600]} />
    </TouchableOpacity>
    {showOptions && <View style={s.extras}><RequestBudgetFields {...form} compact section="options" /></View>}
    <TouchableOpacity style={s.extrasToggle} accessibilityRole="button" accessibilityState={{ expanded: showExtras }}
      onPress={() => setShowExtras(value => !value)}>
      <Ionicons name="options-outline" size={20} color={Colors.gray[700]} />
      <Text style={[s.locationText, s.locationCopy]}>{form.targetDriver ? 'Pour ' + form.targetDriver.name
        : hasExtraReference || form.description ? 'Modifier les précisions'
          : form.isDestinationRecovery ? 'Repères et note' : 'Repères, note et conducteur'}</Text>
      <Ionicons name={showExtras ? 'chevron-up' : 'chevron-down'} size={18} color={Colors.gray[600]} />
    </TouchableOpacity>
    {showExtras && <View style={s.extras}>
      {([
        ['Repère au départ', form.departureReference, form.setDepartureReference, 'Ex. Devant la pharmacie', departureSuggested],
        ['Repère à l’arrivée', form.arrivalReference, form.setArrivalReference, 'Ex. Portail bleu', arrivalSuggested],
        ['Note pour le conducteur', form.description, form.setDescription, 'Ex. J’ai un bagage', false],
      ] as const).filter(([, , , , suggested]) => !suggested).map(([label, value, onChangeText, placeholder]) => <View key={label}>
        <Text style={s.label}>{label}</Text>
        <TextInput style={s.input} accessibilityLabel={label} value={value} onChangeText={onChangeText}
          placeholder={placeholder} placeholderTextColor={Colors.gray[500]} maxLength={200} returnKeyType="done" />
      </View>)}
      {!form.isDestinationRecovery && <RequestDriverPicker departure={form.departureLocation} vehicleType={form.selectedVehicleType}
        vehicleTypes={form.selectedVehicleTypes} seats={form.hasSpecifiedNumberOfSeats ? form.numberOfSeats : 1}
        getDepartureWindow={form.hasChosenDepartureTime ? form.getCurrentDepartureWindow : undefined}
        selected={form.targetDriver} onSelect={form.setTargetDriver} disabled={form.isCreating} />}
    </View>}
  </>;
}
