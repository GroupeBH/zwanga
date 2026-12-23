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

function ownConflict(value: unknown, userId: string | undefined) {
  const conflict = record(value);
  if (!userId || conflict?.driverId !== userId || !isInvitationId(conflict.id) ||
      (conflict.kind !== 'trip' && conflict.kind !== 'request') ||
      typeof conflict.departureDate !== 'string' || !Number.isFinite(Date.parse(conflict.departureDate))) return;
  return { id: conflict.id, kind: conflict.kind, status: conflict.status, departureDate: conflict.departureDate,
    departure: label(conflict.departure) || 'Départ non renseigné', arrival: label(conflict.arrival) || 'Arrivée non renseignée' };
}

/** A preview may navigate to management. It must never perform a mutation. */
export function schedulePreview(value: unknown, userId: string | undefined, requestId: string | undefined) {
  const conflict = ownConflict(value, userId);
  if (!conflict || !userId || !isInvitationId(requestId) || conflict.id === requestId) return;
  const params = { id: conflict.id, replyToRequestId: requestId, replyAsDriverId: userId };
  const time = formatDateWithRelativeLabel(conflict.departureDate, true);
  const route = `${conflict.departure} → ${conflict.arrival}`;
  if (conflict.kind === 'trip' && conflict.status === 'upcoming') {
    const pathname = '/trip/manage/[id]' as const;
    return { route, time, title: 'Trajet déjà prévu',
      manage: { pathname, params: { ...params, section: 'cancel' } } satisfies Href,
      edit: { pathname, params: { ...params, openEdit: '1' } } satisfies Href };
  }
  if (conflict.kind === 'request' && (conflict.status === 'preparing' || conflict.status === 'driver_selected')) {
    return { route, time, title: conflict.status === 'preparing' ? 'Prise en charge en préparation' : 'Prise en charge prévue',
      manage: { pathname: '/request-details/[id]', params } satisfies Href };
  }
  if (conflict.kind === 'trip' && conflict.status === 'ongoing') {
    return { route, time, title: 'Trajet en cours', ongoing: true,
      manage: { pathname: '/trip/manage/[id]', params } satisfies Href };
  }
}

/** Use the rejected operation's server result, never guess a conflict from stale lists. */
export function driverScheduleConflictDialog(
  error: unknown, userId: string | undefined, open: (href: Href) => void,
  response?: { requestId: string; refuse?: () => unknown },
): DialogOptions | null {
  const root = record(error), data = record(root?.data);
  const body = [data, record(data?.error), record(root?.error), root].find(value =>
    value?.code === 'DRIVER_SCHEDULE_CONFLICT' || value?.code === 'SHARED_TRIP_OFFER_REQUIRED');
  if (!body) return null;
  const conflict = ownConflict(body.conflict, userId);
  const ongoing = conflict?.status === 'ongoing';
  const description = conflict
    ? `${ongoing ? 'En cours' : conflict.status === 'preparing' ? 'Prise en charge en préparation' : 'Déjà prévu'} · ${formatDateWithRelativeLabel(conflict.departureDate, true)}\n\nDépart : ${conflict.departure}\nArrivée : ${conflict.arrival}`
    : 'Une autre course vous empêche d’accepter cette commande. Retrouvez-la dans « Mes trajets ».';
  const explanation = body.code === 'SHARED_TRIP_OFFER_REQUIRED'
    ? 'Un partage nécessite l’accord du passager. Sinon, gérez d’abord la course en cours.'
    : ongoing ? 'Gérez d’abord la course en cours, sans abandonner les passagers à bord.'
      : 'Horaires incompatibles, temps d’approche compris. Modifiez ou annulez la course existante avant de réessayer.';
  const reply = response && isInvitationId(response.requestId) && response.requestId !== conflict?.id && userId
    ? { replyToRequestId: response.requestId, replyAsDriverId: userId } : {};
  const target: Href = !conflict ? '/(tabs)/trips' : conflict.kind === 'request'
    ? { pathname: '/request-details/[id]', params: { id: conflict.id, ...reply } }
    : { pathname: '/trip/manage/[id]', params: { id: conflict.id, ...reply } };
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
      { label: !conflict ? 'Mes trajets' : ongoing ? 'Gérer le trajet en cours'
        : conflict?.kind === 'request' ? 'Gérer ma prise en charge' : 'Modifier / annuler ce trajet',
        variant: 'primary', onPress: once(() => open(target)) },
      ...(response?.refuse ? [{ label: 'Refuser la nouvelle demande', variant: 'danger' as const,
        onPress: once(response.refuse) }] : []),
      { label: 'Rester ici', variant: 'ghost' },
    ],
  };
}
