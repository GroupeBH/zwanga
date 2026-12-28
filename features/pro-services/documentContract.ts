import type { ContractProfile, ProApplication } from '@/types/proServices';

export const identityFields = [
  ['birthDate', 'Date de naissance', 10, 'JJ/MM/AAAA'],
  ['birthPlace', 'Lieu de naissance', 100, 'Ville ou localité'],
  ['address', 'Adresse complète', 240, 'N°, avenue, quartier, commune, ville'],
  ['identityType', 'Type de pièce d’identité', 60, 'Nom de la pièce présentée'],
  ['mobileMoney', 'Numéro Mobile Money', 16, 'Numéro du titulaire'],
] as const;
/** Usual documents, offered as one-tap choices; any other piece can still be typed. */
export const IDENTITY_TYPES = ['Carte d’électeur', 'Passeport', 'Permis de conduire'] as const;
/** Screen-only marker for « Autre » before anything is typed. Its brackets are refused by
 * prepareProfile, so it can never be sent to the server. */
export const OTHER_IDENTITY_TYPE = '[autre]';
export const vehicleFields = [
  ['vehicle', 'Marque et modèle', 180, 'Type, marque et modèle'],
  ['chassis', 'N° de châssis', 60, 'Référence du véhicule'],
  ['plate', 'Plaque', 40, 'Ou « À immatriculer »'],
] as const;
export const initialProfile = (app: ProApplication): ContractProfile => ({
  birthDate: '', birthPlace: '', address: '', identityType: '',
  mobileMoney: (app.phone ?? '').replace(/[ ()-]/g, ''), vehicle: app.vehicleDescription || '',
  chassis: '', plate: app.plate || '', usage: '', language: '',
});

const minimum: Partial<Record<keyof ContractProfile, number>> = { address: 6, chassis: 4, vehicle: 3 };
export function vehicleError(draft: ContractProfile) {
  for (const [key, label, max] of vehicleFields) {
    const value = draft[key].trim();
    if (value.length < (minimum[key] ?? 2) || value.length > max || /[\[\]\r\n]/.test(value))
      return `Vérifiez le champ « ${label} ».`;
  }
  if (!['privé', 'taxi', 'taxi-bus', 'moto-taxi'].includes(draft.usage) || !['français', 'lingala'].includes(draft.language))
    return 'Choisissez l’usage du véhicule et la langue des explications.';
}
export function prepareProfile(draft: ContractProfile, identityOnly = false) {
  const profile = { ...draft };
  for (const [key, label, max] of identityFields) {
    const value = draft[key].trim();
    if (value.length < (minimum[key] ?? 2) || value.length > max || /[\[\]\r\n]/.test(value))
      return { error: key === 'identityType' ? 'Choisissez votre pièce d’identité, ou précisez-la avec « Autre ».'
        : `Vérifiez le champ « ${label} ».` };
    profile[key] = value;
  }
  const iso = profile.birthDate.split('/').reverse().join('-');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || !Number.isFinite(Date.parse(iso)) ||
      new Date(iso).toISOString().slice(0, 10) !== iso || iso < '1900-01-01' ||
      iso >= new Date(Date.now() + 3600000).toISOString().slice(0, 10))
    return { error: 'Indiquez une date de naissance valide au format JJ/MM/AAAA.' };
  profile.birthDate = iso;
  if (!/^\+?\d{8,15}$/.test(profile.mobileMoney)) return { error: 'Vérifiez le numéro Mobile Money.' };
  if (!identityOnly) {
    const error = vehicleError(profile);
    if (error) return { error };
    for (const [key] of vehicleFields) profile[key] = draft[key].trim();
  }
  return { profile };
}
