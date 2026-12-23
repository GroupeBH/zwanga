import { hasBookingDropoffCompleted, hasBookingPickupCompleted } from '@/features/driver-navigation/navigationBooking';
import type { BookingAutoProgressEvent, PickupNotice, Waypoint } from '@/features/driver-navigation/navigationModel';
import { PICKUP_NOTICE_PRIORITY } from '@/features/driver-navigation/pickupNoticePriority';
import { pickupDistanceText } from '@/features/navigation/pickupAwareness';
import { NavigationSpeech as Speech } from '@/utils/navigationSpeech';
import { useCallback, useEffect, useRef } from 'react';
import type { useDriverNavigationNotices } from './useDriverNavigationNotices';

type Params = Pick<Parameters<typeof useDriverNavigationNotices>[0], 'tripId' | 'isScreenActive' | 'pickupNotice' |
  'pickupBypassConfirmation' | 'isMountedRef' | 'pickupBypassConfirmationRef' | 'pickupNoticeRef' |
  'setPickupNotice' | 'setPickupNoticeCountdown' | 'visibleBookings' | 'presentedPickupNoticeKeysRef' | 'highestPickupNoticePriorityRef'>;

/** One entry per booking; a second passenger never replaces the currently read notice. */
export function useDriverPickupNoticeQueue(params: Params) {
  const latest = useRef(params);
  latest.current = params;
  const pending = useRef(new Map<string, PickupNotice>());
  const eligible = useCallback((notice: PickupNotice) => {
    const p = latest.current;
    const booking = p.visibleBookings?.find(item => item.id === notice.waypoint.booking.id);
    return booking?.tripId === p.tripId && booking.status === 'accepted' &&
      !hasBookingPickupCompleted(booking) && !hasBookingDropoffCompleted(booking);
  }, []);
  const publish = useCallback((notice: PickupNotice) => {
    const p = latest.current;
    if (!p.isScreenActive || !p.isMountedRef.current) return;
    // A newer stage must also retire an older queued stage for this passenger.
    pending.current.delete(notice.waypoint.booking.id);
    p.pickupNoticeRef.current = notice;
    p.setPickupNoticeCountdown(null);
    p.setPickupNotice(notice);
    const name = notice.waypoint.passenger.name || 'Le passager';
    const speech = notice.type === 'driver_near_pickup'
      ? `Vous approchez du point de prise en charge de ${name}. ${pickupDistanceText(notice.distanceMeters)}` :
      notice.type === 'passenger_ready_pickup' ? `${name} s'est signalé au point de récupération.` :
      notice.type === 'parties_nearby' ? `${name} est là et prêt à être embarqué.` : `Vous êtes arrivé au point de récupération de ${name}.`;
    void Speech.stop().then(() => {
      const current = latest.current;
      if (current.isScreenActive && current.isMountedRef.current && current.pickupNoticeRef.current === notice)
        Speech.speak(speech, { language: 'fr-FR', rate: 0.95 });
    }).catch(() => { /* Voice is optional; the booking notice stays available. */ });
  }, []);
  const presentPickupNotice = useCallback((event: BookingAutoProgressEvent, waypoint: Waypoint) => {
    const p = latest.current;
    if (!p.isScreenActive || !p.isMountedRef.current || event.bookingId !== waypoint.booking.id ||
      !['driver_near_pickup', 'driver_arrived_pickup', 'parties_nearby', 'passenger_ready_pickup'].includes(event.type)) return;
    const type = event.type as PickupNotice['type'];
    // The active shared-ride step already shows proximity. Preserve passenger
    // readiness signals and any server notice with a waiting deadline.
    if (waypoint.driverStep && !event.expiresAt && event.pickupWaitSeconds == null &&
      (type === 'driver_near_pickup' || type === 'driver_arrived_pickup')) return;
    const notice: PickupNotice = { type, waypoint, distanceMeters: event.distanceMeters, detectedAt: event.detectedAt,
      expiresAt: event.expiresAt, pickupWaitSeconds: event.pickupWaitSeconds };
    if (waypoint.completed || !eligible(notice)) return;
    const key = `${type}:${event.bookingId}`;
    const priority = PICKUP_NOTICE_PRIORITY[type];
    const highest = p.highestPickupNoticePriorityRef.current.get(event.bookingId!) ?? -1;
    if (p.presentedPickupNoticeKeysRef.current.has(key)) return;
    // A passenger may signal readiness before the driver approaches. That must not consume the approach alert.
    if (type === 'driver_near_pickup' ? p.presentedPickupNoticeKeysRef.current.has(`driver_arrived_pickup:${event.bookingId}`) : highest >= priority) return;
    p.presentedPickupNoticeKeysRef.current.add(key);
    p.highestPickupNoticePriorityRef.current.set(event.bookingId!, Math.max(highest, priority));
    const current = p.pickupNoticeRef.current;
    if (!p.pickupBypassConfirmationRef.current && (!current ||
      (current.waypoint.booking.id === event.bookingId && priority > PICKUP_NOTICE_PRIORITY[current.type]))) publish(notice);
    else {
      const queued = pending.current.get(event.bookingId!);
      if (!queued || priority > PICKUP_NOTICE_PRIORITY[queued.type]) pending.current.set(event.bookingId!, notice);
    }
  }, [eligible, publish]);
  useEffect(() => {
    const p = latest.current;
    for (const [id, notice] of pending.current) if (!eligible(notice)) pending.current.delete(id);
    if (p.visibleBookings && p.pickupNotice && !eligible(p.pickupNotice)) {
      p.pickupNoticeRef.current = null;
      p.setPickupNotice(null);
      p.setPickupNoticeCountdown(null);
      return;
    }
    if (!p.isScreenActive || p.pickupNotice || p.pickupBypassConfirmation) return;
    const next = pending.current.entries().next().value;
    if (next) { pending.current.delete(next[0]); publish(next[1]); }
  }, [params.isScreenActive, params.pickupNotice, params.pickupBypassConfirmation, params.visibleBookings, eligible, publish]);
  useEffect(() => () => { pending.current.clear(); }, [params.tripId, params.isScreenActive]);
  return presentPickupNotice;
}
