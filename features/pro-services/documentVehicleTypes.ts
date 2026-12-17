import type { ProApplication } from '@/types/proServices';
import type { DocumentVehicleType } from '@/types/documentPricing';

export const documentVehicleTypes = [
  { code: 'moto', label: 'Moto', icon: 'bicycle-outline' },
  { code: 'private-car', label: 'Voiture privée', icon: 'car-outline' },
  { code: 'taxi', label: 'Taxi', icon: 'car-sport-outline' },
  { code: 'minibus', label: 'Minibus', icon: 'bus-outline' },
] as const;
export function documentVehicleLabel(code: DocumentVehicleType | undefined) {
  return documentVehicleTypes.find(item => item.code === code)?.label;
}
export function applicationVehicleType(application: ProApplication) {
  return application.documentVehicleType ?? application.documentPack?.code;
}
