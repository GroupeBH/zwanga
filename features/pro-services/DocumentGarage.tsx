import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import type { User, Vehicle } from '@/types';
import type { IntakeOptions } from '@/types/proServices';
import { useGetVehiclesQuery } from '@/store/api/vehicleApi';
import { displayReadOptions, useDisplayReadsEnabled } from '@/hooks/useDisplayReads';
import type { useProServiceForm } from './useProServiceForm';
import { d, flow } from './documentFlow.styles';

const model = (vehicle: Vehicle) => [vehicle.brand, vehicle.model].filter(Boolean).join(' ').trim();
export function DocumentGarage({ owner, active, editing, controller: c, policy }: {
  owner: User; active: boolean; editing?: boolean; policy?: IntakeOptions; controller: ReturnType<typeof useProServiceForm>;
}) {
  const enabled = useDisplayReadsEnabled(active);
  const query = useGetVehiclesQuery(undefined, displayReadOptions(enabled));
  const vehicles = (query.currentData ?? owner.vehicles ?? (owner.vehicle ? [owner.vehicle] : []))
    .filter(v => v.ownerId === owner.id && v.isActive !== false && v.licensePlate && model(v));
  const choose = (vehicle?: Vehicle) => {
    if (!active || c.locked || c.additionsOnly) return;
    const type = vehicle?.type === 'motorcycle_2_wheels' ? 'moto'
      : vehicle?.type === 'car' && owner.driverCategory === 'private' ? 'private-car' : undefined;
    // A car may be a taxi. Always expose the tariff selection for confirmation.
    c.change('documentVehicleType', type && (!policy || policy.prices.some(row => row.vehicle === type)) ? type : undefined);
    c.change('vehicleDescription', vehicle ? model(vehicle) : '');
    c.change('plate', vehicle?.licensePlate ?? '');
  };
  const attempted = useRef(false);
  const selected = vehicles.find(v => v.licensePlate === c.form.plate && model(v) === c.form.vehicleDescription);
  useEffect(() => {
    if (!active || c.locked || attempted.current || query.isFetching || !vehicles.length) return;
    attempted.current = true;
    if (!editing && vehicles.length === 1 && !c.form.documentVehicleType && !c.form.vehicleDescription && !c.form.plate)
      choose(vehicles[0]);
  });
  if (!vehicles.length) return null;
  return <View accessibilityRole="radiogroup" style={d.field}>
    {vehicles.map(vehicle => {
      const checked = selected?.id === vehicle.id;
      return <TouchableOpacity key={vehicle.id} accessibilityRole="radio" accessibilityState={{ checked }}
        disabled={!active || c.locked} onPress={() => { attempted.current = true; if (!checked) choose(vehicle); }}
        style={[d.row, { paddingVertical: 9, borderBottomColor: flow.line, borderBottomWidth: 1 }]}>
        <Ionicons name={vehicle.type === 'car' ? 'car-outline' : 'bicycle-outline'} size={22} color={flow.ink} />
        <View style={d.flex}>
          <Text style={d.label}>{model(vehicle)}</Text>
          <Text style={d.small}>{vehicle.licensePlate}</Text>
        </View>
        <Ionicons name={checked ? 'checkmark-circle' : 'ellipse-outline'} size={23} color={checked ? flow.accentText : flow.muted} />
      </TouchableOpacity>;
    })}
    <TouchableOpacity accessibilityRole="radio" accessibilityState={{ checked: !selected }}
      style={[d.row, { minHeight: 44 }]} disabled={!active || c.locked}
      onPress={() => { attempted.current = true; if (selected) choose(); }}>
      <Ionicons name="add-outline" size={21} color={flow.accentText} />
      <Text style={d.progressStep}>Utiliser un autre véhicule</Text>
    </TouchableOpacity>
  </View>;
}
