import type { DriverOffer, TripRequest } from '@/types';
import { parseRideAlert, type RideAlert } from '@/features/notifications/rideAlert';
import { requestTotalPrice } from '@/features/trip-request/requestPriceDisplay';
import { pendingPriceOffers } from './counterOfferPolicy';

/** Reconstruct only server-confirmed pending prices, with the push identity.
 * Reading again never extends either the sound or the decision deadline. */
export function passengerOfferAlerts(request: TripRequest, userId: string, readStartedAt: number, now = Date.now()) {
  if (!Number.isFinite(readStartedAt) || readStartedAt > now) return [];
  const window = request.responseWindow;
  if (window && window.phase !== 'passenger') return [];
  const serverNow = window ? Date.parse(window.serverNow) : now;
  if (!Number.isFinite(serverNow)) return [];
  const offset = window ? readStartedAt - serverNow : 0;
  return pendingPriceOffers(request).flatMap(offer => {
    if (!Number.isFinite(Number(offer.pricePerSeat)) || Number(offer.pricePerSeat) <= 0 || Number(offer.pricePerSeat) > 1000000 ||
        !offer.driverId || offer.driverId === request.passengerId || (offer.tripRequestId && offer.tripRequestId !== request.id)) return [];
    // A REST refresh must not turn the quiet identity invitation back into a ride call.
    // Explicit subsequent price negotiations retain their normal response alerts.
    if (offer.requiresPassengerKyc && !['passenger_counter', 'driver_final'].includes(offer.negotiationStage ?? '')) return [];
    const toDriver = offer.negotiationStage === 'passenger_counter';
    if (userId !== (toDriver ? offer.driverId : request.passengerId)) return [];
    const created = Date.parse(offer.createdAt);
    const expires = Math.min(Date.parse(request.departureDateMax),
      window ? Date.parse(window.expiresAt) : created + 120_000) + offset;
    const ringUntil = Math.min(created + offset + 60_000, expires);
    if (!Number.isFinite(created) || created > serverNow + 5000 || !Number.isFinite(expires) || expires <= now) return [];
    const alert = parseRideAlert({ type: 'driver_offer', ringAlert: 'counter-offer-v1', role: toDriver ? 'driver' : 'passenger',
      negotiationStage: offer.negotiationStage,
      passengerId: request.passengerId, driverId: offer.driverId, tripRequestId: request.id, offerId: offer.id,
      pricePerSeat: offer.pricePerSeat, numberOfSeats: request.numberOfSeats, ringUntil: new Date(ringUntil).toISOString(),
      alertExpiresAt: new Date(expires).toISOString() });
    return alert ? [alert] : [];
  });
}

export type VerifiedPrice = { notice: RideAlert; request: TripRequest; offer: DriverOffer; started: number; until: number };

/** A push can announce a price, but only a matching server read enables the buttons. */
export function verifyPriceNotice(notice: RideAlert, request: TripRequest, started: number): VerifiedPrice | undefined {
  if (notice.id !== request.id) return;
  const fresh = passengerOfferAlerts(request, notice.recipientId, started).find(item => item.key === notice.key);
  const offer = request.offers?.find(item => item.id === notice.data.offerId);
  const total = requestTotalPrice(offer?.pricePerSeat, request.numberOfSeats);
  if (!fresh || !offer || !total || !Number.isSafeInteger(total) || (notice.data.driverId && offer.driverId !== notice.data.driverId) ||
      (notice.data.passengerId && request.passengerId !== notice.data.passengerId) ||
      (notice.data.negotiationStage && offer.negotiationStage !== notice.data.negotiationStage) ||
      (notice.data.pricePerSeat != null && Number(notice.data.pricePerSeat) !== Number(offer.pricePerSeat)) ||
      (notice.data.numberOfSeats != null && Number(notice.data.numberOfSeats) !== request.numberOfSeats)) return;
  const until = Math.min(Date.parse(String(fresh.data.alertExpiresAt)),
    Date.parse(String(notice.data.alertExpiresAt ?? notice.expiresAt)));
  if (until > Date.now()) return { notice, request, offer, started, until };
}
