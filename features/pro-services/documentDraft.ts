import type { ContractProfile, ProApplication } from '@/types/proServices';
import { documentVehicleLabel } from './documentVehicleTypes';

// Suggested examples only. Published requirements always come from the intake policy.
const suggestions = new Map<string, string[]>([
  ['nouveau-permis', ['Photo d’identité']],
  ['renouvellement-permis', ['Permis actuel']],
  ['attestation-perte', ['Déclaration de perte']],
  ['carte-rose', ['Justificatif de propriété']],
  ['plaque-immatriculation', ['Justificatif de propriété']],
  ['mutation', ['Carte rose', 'Acte de cession']],
  ...['vignette-annuelle', 'autocollant-hvk', 'controle-technique', 'autorisation-transport',
    'assurance-auto', 'fiche-enregistrement', 'taxe-stationnement'].map((code): [string, string[]] => [code, ['Carte rose']]),
]);

export function suggestedPieces(codes: string[]) {
  if (!codes.length) return [];
  return [...new Set(['Pièce d’identité', ...codes.flatMap(code => suggestions.get(code) ?? [])])];
}

export function isLocalApi(baseUrl: string) {
  try {
    const url = new URL(baseUrl);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return false;
    const host = url.hostname;
    if (['localhost', '[::1]', '::1'].includes(host)) return true;
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return false;
    const octets = host.split('.').map(Number);
    if (octets.some(value => value > 255)) return false;
    const [a, b] = octets;
    return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
  } catch {
    return false;
  }
}

export function canTryDocumentSignature() {
  if (!__DEV__) return false;
  // Use the resolved API destination, never a route parameter or a catalogue flag.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return isLocalApi(require('@/config/env').API_BASE_URL);
}

export function exampleProfile(application: ProApplication): ContractProfile {
  return {
    birthDate: '01/01/2000', birthPlace: 'Ville exemple', address: 'Avenue de démonstration',
    identityType: 'Spécimen', mobileMoney: '0000000000',
    vehicle: application.vehicleDescription || documentVehicleLabel(application.documentVehicleType) || 'Véhicule test',
    chassis: 'TEST-0000', plate: application.plate || 'TEST',
    usage: ({ moto: 'moto-taxi', taxi: 'taxi', minibus: 'taxi-bus', 'private-car': 'privé' } as const)[application.documentVehicleType ?? 'private-car'],
    language: 'français',
  };
}
