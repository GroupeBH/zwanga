import type { Booking, Trip } from '@/types';

export type DestinationChangeStatus = 'pending_driver' | 'accepted' | 'rejected' | 'cancelled' | 'expired';
export const DESTINATION_FARE_CHANGED_CODE = 'BOOKING_DESTINATION_FARE_CHANGED';
/** A decision older than this is history, not a notice to replay on each screen opening. */
export const DESTINATION_CHANGE_RESULT_VISIBLE_MS = 10 * 60_000;
export const DESTINATION_LABEL_MAX_LENGTH = 180;
export const DRIVER_REJECTION_REASONS = ['Trop loin de mon itinéraire', 'Zone que je ne dessers pas', 'Je dois terminer ce trajet à l’heure'] as const;

export interface DestinationChangeInput {
  bookingId: string;
  destination: string;
  destinationReference?: string;
  coordinates: { latitude: number; longitude: number };
}

export interface DestinationChangeQuote {
  bookingId: string;
  currency: 'CDF';
  currentPassengerAmount: number;
  passengerAmount: number;
  passengerAdjustmentAmount: number;
  grossAmount: number;
  travelledRouteMeters: number;
  newRemainingRouteMeters: number;
  newRouteMeters: number;
  pricePerKilometer: number;
  proposedDestination: string;
  expiresAt: string;
}

export interface BookingDestinationChange {
  id: string;
  bookingId: string;
  tripId: string;
  status: DestinationChangeStatus;
  proposedDestination: string;
  proposedDestinationReference: string | null;
  previousDestination: string | null;
  proposedPassengerAmount: number;
  previousPassengerAmount: number;
  currency: string;
  expiresAt: string;
  respondedAt: string | null;
  rejectionReason: string | null;
}

const STATUSES: readonly DestinationChangeStatus[] = ['pending_driver', 'accepted', 'rejected', 'cancelled', 'expired'];
const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : null;
/** PostgreSQL numeric columns arrive as strings ("12500.00"); blank or missing values are not zero. */
const amount = (value: unknown) => {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};
const instant = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null;

/** The estimate is shown to the passenger before a commitment: an incomplete one is refused, never guessed. */
export function normalizeDestinationQuote(raw: unknown, bookingId: string): DestinationChangeQuote | null {
  const value = record(raw);
  if (!value || value.bookingId !== bookingId || value.currency !== 'CDF') return null;
  const [currentPassengerAmount, passengerAmount, grossAmount, travelledRouteMeters, newRemainingRouteMeters, newRouteMeters, pricePerKilometer] =
    [value.currentPassengerAmount, value.passengerAmount, value.grossAmount, value.travelledRouteMeters,
      value.newRemainingRouteMeters, value.newRouteMeters, value.pricePerKilometer].map(amount);
  const proposedDestination = text(value.proposedDestination), expiresAt = instant(value.expiresAt);
  if (currentPassengerAmount === null || passengerAmount === null || grossAmount === null || travelledRouteMeters === null ||
    newRemainingRouteMeters === null || newRouteMeters === null || pricePerKilometer === null || !proposedDestination || !expiresAt) return null;
  return { bookingId, currency: 'CDF', currentPassengerAmount, passengerAmount, grossAmount, travelledRouteMeters,
    newRemainingRouteMeters, newRouteMeters, pricePerKilometer, proposedDestination, expiresAt,
    // Derived locally so the displayed difference always matches the two displayed prices.
    passengerAdjustmentAmount: passengerAmount - currentPassengerAmount };
}

export function normalizeDestinationChange(raw: unknown): BookingDestinationChange | null {
  const value = record(raw);
  if (!value) return null;
  const id = text(value.id), bookingId = text(value.bookingId), tripId = text(value.tripId);
  const status = STATUSES.find(item => item === value.status);
  const proposedDestination = text(value.proposedDestination), expiresAt = instant(value.expiresAt);
  const proposedPassengerAmount = amount(value.proposedPassengerAmount), previousPassengerAmount = amount(value.previousPassengerAmount);
  if (!id || !bookingId || !tripId || !status || !proposedDestination || !expiresAt ||
    proposedPassengerAmount === null || previousPassengerAmount === null) return null;
  return { id, bookingId, tripId, status, proposedDestination, expiresAt, proposedPassengerAmount, previousPassengerAmount,
    proposedDestinationReference: text(value.proposedDestinationReference), previousDestination: text(value.previousDestination),
    currency: text(value.currency) ?? 'CDF', respondedAt: instant(value.respondedAt), rejectionReason: text(value.rejectionReason) };
}

type RideBooking = Pick<Booking, 'status' | 'pickedUp' | 'pickedUpAt' | 'pickedUpConfirmedByPassenger' | 'pickedUpConfirmedAt' |
  'droppedOff' | 'droppedOffAt' | 'droppedOffConfirmedByPassenger' | 'droppedOffConfirmedAt' | 'interruptionFareLocked' |
  'mixedPaymentAt' | 'tokenCashFallbackAt' | 'cashReceivedAt' | 'paymentStatus' | 'paymentTransactionId' | 'paymentReference' | 'paidAt'>;

/** Accepted, onboard and not arrived: the only bookings whose destination can still move. */
export function isOnboardBooking(booking: RideBooking | null | undefined): boolean {
  return Boolean(booking && booking.status === 'accepted' &&
    (booking.pickedUp || booking.pickedUpConfirmedByPassenger || booking.pickedUpAt || booking.pickedUpConfirmedAt) &&
    !(booking.droppedOff || booking.droppedOffConfirmedByPassenger || booking.droppedOffAt || booking.droppedOffConfirmedAt));
}

/** Mirrors the server rule so the action is hidden instead of failing; the server remains the authority. */
export function canRequestDestinationChange(booking: RideBooking | null | undefined, trip: Pick<Trip, 'status'> | null | undefined): boolean {
  if (!booking || trip?.status !== 'ongoing' || !isOnboardBooking(booking)) return false;
  return !(booking.interruptionFareLocked || booking.mixedPaymentAt || booking.tokenCashFallbackAt || booking.cashReceivedAt ||
    booking.paymentStatus === 'succeeded' || booking.paymentStatus === 'initiated' ||
    booking.paymentTransactionId || booking.paymentReference || booking.paidAt);
}

/** Readable label sent to the server from the address picker: at most 180 characters, never empty. */
export function destinationChangeInput(bookingId: string,
  selection: { title?: string | null; address?: string | null; latitude: number; longitude: number } | null | undefined,
  unknownAddress?: string): DestinationChangeInput | null {
  if (!selection || !bookingId || !Number.isFinite(selection.latitude) || !Number.isFinite(selection.longitude) ||
    Math.abs(selection.latitude) > 90 || Math.abs(selection.longitude) > 180) return null;
  const title = text(selection.title), address = text(selection.address);
  const detail = address && address !== unknownAddress ? address : null;
  const label = !title ? detail : !detail || detail.toLocaleLowerCase('fr').startsWith(title.toLocaleLowerCase('fr')) ? detail ?? title : `${title}, ${detail}`;
  if (!label) return null;
  return { bookingId, destination: label.slice(0, DESTINATION_LABEL_MAX_LENGTH).trim(),
    coordinates: { latitude: selection.latitude, longitude: selection.longitude } };
}

const fares = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
const distances = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
export const formatFare = (value: number) => `${fares.format(value)} FC`;
export const formatRouteDistance = (meters: number) => meters < 1000 ? `${Math.round(meters)} m` : `${distances.format(meters / 1000)} km`;
export function formatCountdown(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}
export const remainingSeconds = (expiresAt: string, now: number) => Math.max(0, Math.ceil((Date.parse(expiresAt) - now) / 1000));

export function fareDifference(adjustment: number): { tone: 'increase' | 'decrease' | 'same'; label: string } {
  if (adjustment > 0) return { tone: 'increase', label: `Supplément de ${formatFare(adjustment)}` };
  if (adjustment < 0) return { tone: 'decrease', label: `Réduction de ${formatFare(-adjustment)}` };
  return { tone: 'same', label: 'Prix inchangé' };
}

export function quotePresentation(quote: DestinationChangeQuote, now: number) {
  const seconds = remainingSeconds(quote.expiresAt, now);
  return {
    currentFare: formatFare(quote.currentPassengerAmount), newFare: formatFare(quote.passengerAmount),
    difference: fareDifference(quote.passengerAdjustmentAmount),
    travelled: formatRouteDistance(quote.travelledRouteMeters), remaining: formatRouteDistance(quote.newRemainingRouteMeters),
    total: formatRouteDistance(quote.newRouteMeters),
    rate: quote.pricePerKilometer > 0 ? `${formatFare(quote.pricePerKilometer)} par km` : null,
    expired: seconds === 0, validity: seconds === 0 ? 'Estimation expirée' : `Estimation valable encore ${formatCountdown(seconds)}`,
  };
}

export type PassengerDestinationChangeView =
  | { kind: 'none' }
  | { kind: 'pending'; change: BookingDestinationChange; seconds: number }
  | { kind: 'result'; change: BookingDestinationChange; tone: 'success' | 'warning'; title: string; message: string };

export function passengerDestinationChangeView(change: BookingDestinationChange | null | undefined, now: number,
  dismissedId?: string | null): PassengerDestinationChangeView {
  if (!change || change.status === 'cancelled') return { kind: 'none' };
  if (change.status === 'pending_driver') return { kind: 'pending', change, seconds: remainingSeconds(change.expiresAt, now) };
  const decidedAt = Date.parse(change.respondedAt ?? change.expiresAt);
  if (change.id === dismissedId || !(now - decidedAt <= DESTINATION_CHANGE_RESULT_VISIBLE_MS)) return { kind: 'none' };
  if (change.status === 'accepted') return { kind: 'result', change, tone: 'success', title: 'Nouvelle destination confirmée',
    message: `Le conducteur a accepté : ${change.proposedDestination}. Nouveau prix : ${formatFare(change.proposedPassengerAmount)}, à régler à l’arrivée.` };
  if (change.status === 'rejected') return { kind: 'result', change, tone: 'warning', title: 'Changement de destination refusé',
    message: `${change.rejectionReason ? `Motif : ${change.rejectionReason}. ` : 'Le conducteur a refusé le changement. '}La destination et le prix initiaux restent inchangés.` };
  return { kind: 'result', change, tone: 'warning', title: 'Demande expirée',
    message: 'Le conducteur n’a pas répondu à temps ou le véhicule a trop avancé. La destination et le prix restent inchangés. Vous pouvez refaire une demande.' };
}

/** A pending request the driver can still answer; an elapsed one waits for the server to expire it. */
export function driverPendingDestinationChange(change: BookingDestinationChange | null | undefined, bookingId: string, now: number) {
  return change && change.bookingId === bookingId && change.status === 'pending_driver' && remainingSeconds(change.expiresAt, now) > 0 ? change : null;
}

/** GET is limited to 30 calls per minute: stay at or below 20 whatever the number of onboard bookings. */
export function driverDestinationChangePollMs(onboardBookings: number) {
  if (onboardBookings <= 0) return 0;
  return Math.max(30_000, Math.ceil(onboardBookings * 3_000 / 5_000) * 5_000);
}

export function destinationChangeErrorCode(error: unknown): string | null {
  const data = record(record(error)?.data);
  return typeof data?.code === 'string' ? data.code : null;
}
export const isDestinationFareChanged = (error: unknown) => destinationChangeErrorCode(error) === DESTINATION_FARE_CHANGED_CODE;
/** Optional: the server error filter may not forward the refreshed quote with the 409. */
export const quoteFromFareChangedError = (error: unknown, bookingId: string) =>
  isDestinationFareChanged(error) ? normalizeDestinationQuote(record(record(error)?.data)?.quote, bookingId) : null;
