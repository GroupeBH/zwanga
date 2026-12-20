import type { IntakeOptions } from '@/types/proServices';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { documentVehicleTypes } from './documentVehicleTypes';
import type { useProServiceForm } from './useProServiceForm';
import { f } from './ServiceForm.styles';
import { s } from './ServiceLayout';

export function DocumentVehicleStep({ controller: c, active, policy }: {
  controller: ReturnType<typeof useProServiceForm>; active: boolean; policy?: IntakeOptions;
}) {
  return <View style={f.section}>
    <View style={f.intro}>
      <Text style={f.title}>Pour quel véhicule ?</Text>
      <Text style={s.text}>Les tarifs dépendent du véhicule choisi.</Text>
    </View>
    {/* Four large tiles: one glance, one tap, the choice stays visible. */}
    <View style={f.vehicleGrid} accessibilityRole="radiogroup">
      {documentVehicleTypes.map(vehicle => {
        const selected = c.form.documentVehicleType === vehicle.code;
        const available = !policy || (Array.isArray(policy.prices) && policy.prices.some(row => row?.vehicle === vehicle.code));
        const disabled = c.locked || !active || !available;
        return <TouchableOpacity key={vehicle.code} accessibilityRole="radio" accessibilityLabel={vehicle.label}
          accessibilityHint={available ? undefined : 'Indisponible pour ce véhicule.'}
          accessibilityState={{ checked: selected, disabled }} disabled={disabled} activeOpacity={0.75}
          style={[f.vehicleTile, selected && f.vehicleTileSelected, !available && f.vehicleTileDisabled]}
          onPress={() => { if (!disabled) c.change('documentVehicleType', vehicle.code); }}>
          <View style={f.tileHead}>
            <View style={[f.vehicleIcon, selected && f.vehicleIconSelected]}>
              <Ionicons name={vehicle.icon} size={28} color={selected ? '#C34412' : available ? '#405568' : '#8A99A2'} />
            </View>
            <Ionicons name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={selected ? '#C34412' : '#A3B0B8'} />
          </View>
          <Text style={[f.vehicleLabel, !available && f.small]}>{vehicle.label}</Text>
          {!available && <Text style={f.small}>Indisponible</Text>}
        </TouchableOpacity>;
      })}
    </View>
  </View>;
}
