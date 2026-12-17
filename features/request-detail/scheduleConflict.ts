import type { Href } from 'expo-router';
import type { DialogOptions } from '@/features/dialogs/dialogTypes';
import { formatDateWithRelativeLabel } from '@/utils/dateHelpers';
import { isInvitationId } from '@/features/notifications/driverInvitation';
import { getTokenSessionVersion } from '@/services/tokenSession';

const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const label = (value: unknown) => {
  const text = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  return text.length > 96 ? `${text.slice(0, 95)}…` : text;
};

/** Use the rejected operation's server result, never guess a conflict from stale lists. */
export function driverScheduleConflictDialog(
  error: unknown, userId: string | undefined, open: (href: Href) => void,
  response?: { requestId: string; refuse?: () => unknown },
): DialogOptions | null {
  const root = record(error), data = record(root?.data);
  const body = [data, record(data?.error), record(root?.error), root].find(value =>
    value?.code === 'DRIVER_SCHEDULE_CONFLICT' || value?.code === 'SHARED_TRIP_OFFER_REQUIRED');
  if (!body) return null;
  const conflict = record(body.conflict);
  const own = Boolean(userId && conflict?.driverId === userId);
  const valid = own && isInvitationId(conflict?.id) &&
    (conflict?.kind === 'trip' || conflict?.kind === 'request') &&
    typeof conflict.departureDate === 'string' && Number.isFinite(Date.parse(conflict.departureDate));
  const ongoing = valid && conflict?.status === 'ongoing';
  const description = valid
    ? `${ongoing ? 'En cours' : conflict?.status === 'preparing' ? 'Prise en charge en préparation' : 'Déjà prévu'} · ${formatDateWithRelativeLabel(conflict!.departureDate as string, true)}\n\nDépart : ${label(conflict!.departure) || 'Lieu non renseigné'}\nArrivée : ${label(conflict!.arrival) || 'Lieu non renseigné'}`
    : 'Une autre course vous empêche d’accepter cette commande. Retrouvez-la dans « Mes trajets ».';
  const explanation = body.code === 'SHARED_TRIP_OFFER_REQUIRED'
    ? 'Un partage nécessite l’accord du passager. Sinon, gérez d’abord la course en cours.'
    : ongoing ? 'Gérez d’abord la course en cours, sans abandonner les passagers à bord.'
      : 'Horaires incompatibles, temps d’approche compris. Modifiez ou annulez la course existante avant de réessayer.';
  const reply = response && isInvitationId(response.requestId) && response.requestId !== conflict?.id && userId
    ? { replyToRequestId: response.requestId, replyAsDriverId: userId } : {};
  const target: Href = !valid ? '/(tabs)/trips' : conflict?.kind === 'request'
    ? { pathname: '/request-details/[id]', params: { id: conflict.id as string, ...reply } }
    : { pathname: '/trip/manage/[id]', params: { id: conflict!.id as string, ...reply } };
  const session = getTokenSessionVersion();
  let acted = false;
  const once = (action: () => unknown) => () => {
    if (acted || session !== getTokenSessionVersion()) return;
    acted = true;
    return action();
  };
  return { title: ongoing ? 'Un trajet est déjà en cours' : 'Vous avez déjà une course prévue',
    message: `${description}\n\n${explanation}`,
    variant: 'warning', icon: 'calendar-outline',
    actions: [
      { label: !valid ? 'Mes trajets' : ongoing ? 'Gérer le trajet en cours'
        : conflict?.kind === 'request' ? 'Gérer ma prise en charge' : 'Modifier / annuler ce trajet',
        variant: 'primary', onPress: once(() => open(target)) },
      ...(response?.refuse ? [{ label: 'Refuser la nouvelle demande', variant: 'danger' as const,
        onPress: once(response.refuse) }] : []),
      { label: 'Rester ici', variant: 'ghost' },
    ],
  };
}
