import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { documentVehicleTypes } from './documentVehicleTypes';
import type { useProServiceForm } from './useProServiceForm';
import { f } from './ServiceForm.styles';
import { s } from './ServiceLayout';

export function DocumentVehicleStep({ controller: c, active }: {
  controller: ReturnType<typeof useProServiceForm>; active: boolean;
}) {
  return <View style={f.section}>
    <View style={f.intro}>
      <Text style={f.title}>Pour quel véhicule ?</Text>
      <Text style={s.text}>Les tarifs des documents seront adaptés à votre choix.</Text>
    </View>
    <View style={f.options}>
      {documentVehicleTypes.map((vehicle, index) => {
        const selected = c.form.documentVehicleType === vehicle.code;
        const disabled = c.locked || !active;
        return <TouchableOpacity key={vehicle.code} accessibilityRole="radio" accessibilityLabel={vehicle.label}
          accessibilityState={{ checked: selected, disabled }} disabled={disabled}
          style={[f.option, index > 0 && f.optionDivider, selected && f.optionSelected]}
          onPress={() => { if (!disabled) c.change('documentVehicleType', vehicle.code); }}>
          <Ionicons name={vehicle.icon} size={27} color={selected ? '#C34412' : '#647582'} />
          <Text style={[f.optionLabel, selected && f.selectedLabel]}>{vehicle.label}</Text>
          <Ionicons name={selected ? 'radio-button-on' : 'radio-button-off'} size={24} color={selected ? '#C34412' : '#8A99A2'} />
        </TouchableOpacity>;
      })}
    </View>
    <Text style={f.small}>Choisissez ensuite vos documents. Le total sera estimé à la fin.</Text>
  </View>;
}
