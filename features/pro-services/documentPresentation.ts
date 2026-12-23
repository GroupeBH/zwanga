import type { ServiceStatus } from '@/types/proServices';

export type DocumentPictureKind = 'licence' | 'plate' | 'registration' | 'transfer' | 'loss' | 'sticker' | 'inspection' | 'transport' | 'insurance' | 'document';
const documents: Record<string, { label: string; kind: DocumentPictureKind; color: string }> = {
  'nouveau-permis': { label: 'Nouveau permis', kind: 'licence', color: '#426DAD' },
  'renouvellement-permis': { label: 'Renouvellement du permis', kind: 'licence', color: '#426DAD' },
  'plaque-immatriculation': { label: 'Immatriculation', kind: 'plate', color: '#304A67' },
  'carte-rose': { label: 'Carte rose', kind: 'registration', color: '#AD5972' },
  mutation: { label: 'Mutation', kind: 'transfer', color: '#8467A8' },
  'attestation-perte': { label: 'Attestation de perte', kind: 'loss', color: '#A47736' },
  'vignette-annuelle': { label: 'Vignette annuelle', kind: 'sticker', color: '#35836A' },
  'autocollant-hvk': { label: 'Autocollant HVK', kind: 'sticker', color: '#B46B28' },
  'controle-technique': { label: 'Contrôle technique', kind: 'inspection', color: '#447E88' },
  'autorisation-transport': { label: 'Autorisation de transport', kind: 'transport', color: '#517655' },
  'assurance-auto': { label: 'Assurance automobile', kind: 'insurance', color: '#35836A' },
  'fiche-enregistrement': { label: 'Fiche d’enregistrement', kind: 'registration', color: '#304A67' },
  'taxe-stationnement': { label: 'Taxe de stationnement', kind: 'transport', color: '#517655' },
};
export function documentPresentation(code: string, label?: string) {
  const known = documents[code];
  return { kind: known?.kind ?? 'document', color: known?.color ?? '#60748C',
    label: label || known?.label || 'Document demandé' };
}

const stages = ['Demande', 'Étude', 'Devis', 'Démarches', 'Remise'];
const statusCopy: Record<ServiceStatus, { stage: number; title: string; next: string }> = {
  submitted: { stage: 0, title: 'Demande reçue', next: 'L’équipe va étudier votre dossier.' },
  reviewing: { stage: 1, title: 'Dossier en étude', next: 'La réponse de l’équipe apparaîtra ici.' },
  needs_info: { stage: 1, title: 'À vous de compléter', next: 'Consultez le message de l’équipe et complétez votre demande.' },
  quoted: { stage: 2, title: 'Votre devis est prêt', next: 'Lisez le devis et ses conditions avant de l’accepter.' },
  accepted: { stage: 2, title: 'Devis accepté', next: 'L’équipe prépare la suite de vos démarches.' },
  processing: { stage: 3, title: 'Démarches en cours', next: 'Consultez ici l’avancement et les messages de l’équipe.' },
  ready: { stage: 4, title: 'Prêt à remettre', next: 'Consultez les instructions de l’équipe pour la remise.' },
  completed: { stage: 4, title: 'Démarches terminées', next: 'Votre dossier et ses justificatifs restent accessibles ici.' },
  rejected: { stage: -1, title: 'Demande non retenue', next: 'Consultez la réponse de l’équipe avant de modifier votre dossier.' },
  cancelled: { stage: -1, title: 'Demande annulée', next: 'Votre dossier reste consultable. Aucune nouvelle demande n’est envoyée.' },
};
export function documentProgress(status: ServiceStatus) {
  return { stages, ...(statusCopy[status] ?? { stage: -1, title: 'Suivi du dossier', next: 'Actualisez pour vérifier son avancement.' }) };
}

const eventLabels: Record<string, string> = {
  contract_replaced: 'Version précédente archivée',
  contract_signed: 'Contrat signé par le demandeur', appointment_proposed: 'Rendez-vous proposé',
  appointment_reschedule: 'Report demandé', appointment_confirmed: 'Rendez-vous confirmé',
  contract_approved: 'Accord de principe enregistré', contract_verified: 'Signatures vérifiées',
  submitted: 'Demande reçue', application_updated: 'Demande mise à jour', quoted: 'Devis proposé',
  accepted: 'Devis accepté', status_changed: 'Dossier mis à jour', ledger_recorded: 'Versement enregistré',
  document_receive: 'Original pris en garde', document_return: 'Original restitué',
};
export function documentNews(events: { id: string; action: string; createdAt: string }[] = []) {
  const seen = new Set<string>();
  return events.filter(event => {
    if (!eventLabels[event.action] || !Number.isFinite(Date.parse(event.createdAt)) || seen.has(event.id)) return false;
    seen.add(event.id); return true;
  }).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 5)
    .map(event => ({ ...event, label: eventLabels[event.action] }));
}
