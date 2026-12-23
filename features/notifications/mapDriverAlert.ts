import { isInvitationId } from './driverInvitation';

export type MapDriverAlertGeneration = {
  offerId: string;
  expiresAt: string;
  field: 'mapDriverPriority' | 'requestReissued';
};

/** Only explicit server invitations may replace the alert for this request. */
export function mapDriverAlertGeneration(data: Record<string, unknown> | undefined): MapDriverAlertGeneration | undefined {
  if (data?.type !== 'trip_request_nearby' ||
      !isInvitationId(data.offerId) || typeof data.alertExpiresAt !== 'string' ||
      !Number.isFinite(Date.parse(data.alertExpiresAt))) return;
  const field = data.requestReissued === true || data.requestReissued === 'true'
    ? 'requestReissued' : 'mapDriverPriority';
  if (data[field] !== true && data[field] !== 'true') return;
  return { offerId: data.offerId, expiresAt: data.alertExpiresAt, field };
}

export function nearbyRideAlertKey(id: string, priority?: MapDriverAlertGeneration) {
  return `driver-nearby-${id}${priority ? `:${priority.offerId}` : ''}`;
}

/** A late copy of the earlier alert cannot reclaim a more recent card. */
export function isNewerMapDriverAlert(next: MapDriverAlertGeneration | undefined, previous: MapDriverAlertGeneration | undefined) {
  return !!next && (!previous || Date.parse(next.expiresAt) > Date.parse(previous.expiresAt));
}
