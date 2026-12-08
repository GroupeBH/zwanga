import type { ProfessionalCard } from '@/store/api/professionalCardApi';
export function professionalCardState(card: ProfessionalCard | undefined, available: boolean) {
  if (!available) return { active: false, label: 'Vérification indisponible', hint: 'Reconnectez-vous puis actualisez la carte pour confirmer sa validité.' };
  if (!card || card.issuanceStatus === 'DRAFT') return { active: false, label: 'En préparation', hint: 'L’administration prépare votre carte. Elle sera disponible ici après activation.' };
  if (card.issuanceStatus === 'REVOKED' || !card.valid || !card.accountActive || !card.cardId) return { active: false, label: 'Carte non active', hint: 'Contactez l’administration pour vérifier votre carte.' };
  return { active: true, label: 'Carte active', hint: 'Présentez votre carte sur le terrain. Le QR confirme sa validité auprès de Zwanga.' };
}
export function professionalCardLink(apiBase: string, cardId: string | null) {
  if (!cardId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cardId)) return null;
  try {
    const url = new URL(apiBase);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
    return `${apiBase.replace(/\/+$/, '')}/public/professional-cards/${cardId}`;
  } catch { return null; }
}
