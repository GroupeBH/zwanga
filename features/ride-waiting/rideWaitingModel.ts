import { formatCountdown, formatFare, isOnboardBooking } from '@/features/destination-change/destinationChangeModel';
import type { Booking, Trip } from '@/types';

export type BookingStopStatus = 'requested' | 'active' | 'ended' | 'declined' | 'cancelled' | 'expired';
export type WaitFeeStatus = 'none' | 'charged' | 'not_charged';
export const STOP_NOTE_MAX_LENGTH = 160;
/** An outcome older than this is history, not a notice to replay on each screen opening. */
export const STOP_RESULT_VISIBLE_MS = 10 * 60_000;
export const STOP_PASSENGER_AWAY_CODE = 'BOOKING_STOP_PASSENGER_AWAY';
export const DRIVER_STOP_DECLINE_REASONS = ['Arrêt impossible ici', 'Je dois terminer ce trajet à l’heure', 'Autres passagers à bord'] as const;

/** Conditions recorded by the server with each waiting period: never recomputed from application constants. */
export interface WaitTerms { freeMinutes: number; ratePerMinute: number; maxBillableMinutes: number }

export interface BookingStop {
  id: string;
  status: BookingStopStatus;
  note: string | null;
  requestedAt: string | null;
  expiresAt: string | null;
  respondedAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  endReason: string | null;
  declineReason: string | null;
  terms: WaitTerms;
  billableMinutes: number;
  feeAmount: number;
  feeStatus: WaitFeeStatus;
  feeNotChargedReason: string | null;
}

export interface PickupWait {
  /** `waiting`: the driver is at the pickup point and boarding is not validated; `settled`: closed by the server. */
  status: 'waiting' | 'settled';
  startedAt: string;
  terms: WaitTerms;
  billableMinutes: number;
  feeAmount: number;
  feeStatus: WaitFeeStatus;
  feeNotChargedReason: string | null;
}

export interface BookingWaiting {
  /** Server clock minus device clock when the answer was read: timers never depend on the phone's clock. */
  clockOffsetMs: number;
  terms: WaitTerms;
  totalFeeAmount: number;
  pickup: PickupWait | null;
  /** Stop requested or in progress, if any. */
  stop: BookingStop | null;
  /** Most recent stop, open or not: carries the outcome to show once. */
  lastStop: BookingStop | null;
  canRequestStop: boolean;
  requestBlockedReason: string | null;
}

const STATUSES: readonly BookingStopStatus[] = ['requested', 'active', 'ended', 'declined', 'cancelled', 'expired'];
const FEE_STATUSES: readonly WaitFeeStatus[] = ['none', 'charged', 'not_charged'];
const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : null;
/** PostgreSQL numeric columns arrive as strings ("700.00"); blank or missing values are not zero. */
const amount = (value: unknown) => {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};
const instant = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null;

function normalizeTerms(raw: unknown): WaitTerms | null {
  const value = record(raw);
  const freeMinutes = amount(value?.freeMinutes), ratePerMinute = amount(value?.ratePerMinute), maxBillableMinutes = amount(value?.maxBillableMinutes);
  if (freeMinutes === null || ratePerMinute === null || maxBillableMinutes === null) return null;
  return { freeMinutes, ratePerMinute, maxBillableMinutes };
}

export function normalizeBookingStop(raw: unknown): BookingStop | null {
  const value = record(raw);
  const id = text(value?.id), status = STATUSES.find(item => item === value?.status), terms = normalizeTerms(value);
  if (!value || !id || !status || !terms) return null;
  const startedAt = instant(value.startedAt), expiresAt = instant(value.expiresAt);
  // A running stop without its start, or a request without its deadline, cannot be timed: refused, never guessed.
  if ((status === 'active' && !startedAt) || (status === 'requested' && !expiresAt)) return null;
  return { id, status, terms, startedAt, expiresAt, note: text(value.note), requestedAt: instant(value.requestedAt),
    respondedAt: instant(value.respondedAt), endedAt: instant(value.endedAt), endReason: text(value.endReason),
    declineReason: text(value.declineReason), billableMinutes: amount(value.billableMinutes) ?? 0, feeAmount: amount(value.feeAmount) ?? 0,
    feeStatus: FEE_STATUSES.find(item => item === value.feeStatus) ?? 'none', feeNotChargedReason: text(value.feeNotChargedReason) };
}

function normalizePickup(raw: unknown, defaults: WaitTerms): PickupWait | null {
  const value = record(raw);
  const startedAt = instant(value?.startedAt);
  if (!value || !startedAt || (value.status !== 'waiting' && value.status !== 'settled')) return null;
  return { status: value.status, startedAt, terms: normalizeTerms(value) ?? defaults,
    billableMinutes: amount(value.billableMinutes) ?? 0, feeAmount: amount(value.feeAmount) ?? 0,
    feeStatus: FEE_STATUSES.find(item => item === value.feeStatus) ?? 'none', feeNotChargedReason: text(value.feeNotChargedReason) };
}

/** `receivedAt` is the device time when the answer arrived (injectable for tests). */
export function normalizeBookingWaiting(raw: unknown, receivedAt = Date.now()): BookingWaiting | null {
  const value = record(raw);
  const terms = normalizeTerms(value?.terms), serverTime = instant(value?.serverTime);
  if (!value || !terms || !serverTime) return null;
  const stops = Array.isArray(value.stops) ? value.stops.map(normalizeBookingStop) : [];
  const stop = normalizeBookingStop(value.stop);
  // An open stop that cannot be read must not be offered again as "no stop": the request stays hidden.
  const unreadableOpenStop = Boolean(value.stop) && !stop;
  return { clockOffsetMs: Date.parse(serverTime) - receivedAt, terms, totalFeeAmount: amount(value.totalFeeAmount) ?? 0,
    pickup: normalizePickup(value.pickup, terms), stop: stop && (stop.status === 'requested' || stop.status === 'active') ? stop : null,
    lastStop: stop ?? stops[0] ?? null, canRequestStop: value.canRequestStop === true && !unreadableOpenStop,
    requestBlockedReason: text(value.requestBlockedReason) };
}

/** Same rule as the server: free minutes, then each complete minute, up to the ceiling. */
export function waitProgress(startedAt: string, serverNow: number, terms: WaitTerms) {
  const elapsedSeconds = Math.max(0, Math.floor((serverNow - Date.parse(startedAt)) / 1000));
  const freeSeconds = terms.freeMinutes * 60;
  const billableMinutes = Math.min(terms.maxBillableMinutes, Math.max(0, Math.floor((elapsedSeconds - freeSeconds) / 60)));
  return { elapsedSeconds: Math.min(elapsedSeconds, freeSeconds + terms.maxBillableMinutes * 60),
    freeSecondsLeft: Math.max(0, freeSeconds - elapsedSeconds), billableMinutes,
    feeAmount: billableMinutes * terms.ratePerMinute, capped: billableMinutes >= terms.maxBillableMinutes };
}

export const serverNow = (waiting: Pick<BookingWaiting, 'clockOffsetMs'> | null | undefined, deviceNow: number) =>
  deviceNow + (waiting?.clockOffsetMs ?? 0);
export const termsSentence = (terms: WaitTerms) =>
  `${terms.freeMinutes} minutes gratuites, puis ${formatFare(terms.ratePerMinute)} par minute`;
export const minutesLabel = (minutes: number) => `${minutes} minute${minutes > 1 ? 's' : ''}`;

/** Running timer shared by the pickup wait and a stop: free time left, then the fee reached so far. */
export function runningWaitText(startedAt: string, now: number, terms: WaitTerms, payer: 'passenger' | 'driver') {
  const progress = waitProgress(startedAt, now, terms);
  const elapsed = formatCountdown(progress.elapsedSeconds);
  if (progress.freeSecondsLeft > 0) return { elapsed, paid: false, fee: 0,
    text: `Gratuit encore ${formatCountdown(progress.freeSecondsLeft)}, puis ${formatFare(terms.ratePerMinute)} par minute.` };
  const owner = payer === 'passenger' ? 'ajoutés à votre prix' : 'à la charge du passager';
  return { elapsed, paid: true, fee: progress.feeAmount, text: progress.capped
    ? `Plafond atteint : ${formatFare(progress.feeAmount)} ${owner}.`
    : `Attente payante : ${formatFare(terms.ratePerMinute)} par minute · ${formatFare(progress.feeAmount)} ${owner} à ce stade.` };
}

const NOT_CHARGED: Record<string, string> = {
  payment_started: 'le règlement du trajet avait déjà commencé',
  ride_finished: 'le trajet était terminé',
  free_ride: 'ce trajet est gratuit',
  amount_limit: 'le montant maximal du trajet est atteint',
  departure_unknown: 'le départ du point de rendez-vous n’a pas pu être établi',
};
const END_REASONS: Record<string, string> = {
  passenger_returned: 'Passager de retour',
  driver_resumed: 'Trajet repris par le conducteur',
  vehicle_moved: 'Le véhicule est reparti',
  max_duration: 'Durée maximale atteinte',
  ride_finished: 'Trajet terminé',
};

/** What a closed waiting period added to the price, for the passenger (`payer`) or the driver. */
export function waitFeeOutcome(wait: Pick<BookingStop, 'billableMinutes' | 'feeAmount' | 'feeStatus' | 'feeNotChargedReason'>, payer: 'passenger' | 'driver') {
  if (wait.feeStatus === 'charged' && wait.feeAmount > 0) return payer === 'passenger'
    ? `${minutesLabel(wait.billableMinutes)} payante${wait.billableMinutes > 1 ? 's' : ''} : ${formatFare(wait.feeAmount)} ajoutés au prix du trajet.`
    : `${minutesLabel(wait.billableMinutes)} payante${wait.billableMinutes > 1 ? 's' : ''} : ${formatFare(wait.feeAmount)} ajoutés au prix du passager.`;
  if (wait.feeStatus === 'not_charged') return `Frais d’attente de ${formatFare(wait.feeAmount)} non ajoutés : ${NOT_CHARGED[wait.feeNotChargedReason ?? ''] ?? 'ils ne pouvaient plus être ajoutés au prix'}.`;
  return 'Aucun frais : l’attente est restée dans le temps gratuit.';
}

export type StopResult = { stop: BookingStop; tone: 'success' | 'warning'; title: string; message: string };

/** Outcome of the latest stop, shown once to the passenger or the driver for a few minutes. */
export function stopResult(waiting: BookingWaiting | null | undefined, now: number, payer: 'passenger' | 'driver',
  dismissedId?: string | null): StopResult | null {
  const stop = waiting?.lastStop;
  if (!stop || stop.id === dismissedId || stop.status === 'requested' || stop.status === 'active' || stop.status === 'cancelled') return null;
  const decidedAt = Date.parse(stop.endedAt ?? stop.respondedAt ?? stop.expiresAt ?? '');
  if (!(now - decidedAt <= STOP_RESULT_VISIBLE_MS)) return null;
  if (stop.status === 'ended') return { stop, tone: 'success', title: `Arrêt terminé${stop.endReason && END_REASONS[stop.endReason] ? ` · ${END_REASONS[stop.endReason]}` : ''}`,
    message: waitFeeOutcome(stop, payer) };
  // The driver made or saw the refusal: only the passenger needs these two notices.
  if (payer === 'driver') return null;
  if (stop.status === 'declined') return { stop, tone: 'warning', title: 'Arrêt refusé',
    message: `${stop.declineReason ? `Motif : ${stop.declineReason}. ` : 'Le conducteur a refusé l’arrêt. '}Le trajet continue, sans frais.` };
  return { stop, tone: 'warning', title: 'Demande d’arrêt expirée', message: 'Le conducteur n’a pas répondu à temps. Aucun frais. Vous pouvez refaire une demande.' };
}

type RideBooking = Parameters<typeof isOnboardBooking>[0];
/** Bookings of an ongoing trip whose waiting state matters: the driver may be waiting for them, or they are onboard. */
export function isWaitingWatchedBooking(booking: (RideBooking & Pick<Booking, 'status'>) | null | undefined, trip: Pick<Trip, 'status'> | null | undefined) {
  if (!booking || trip?.status !== 'ongoing' || booking.status !== 'accepted') return false;
  return !(booking.droppedOff || booking.droppedOffConfirmedByPassenger || booking.droppedOffAt || booking.droppedOffConfirmedAt);
}

/** GET is limited to 60 calls per minute per account: stay at or below 30 whatever the number of bookings. */
export function driverWaitingPollMs(bookings: number, open: boolean) {
  if (bookings <= 0) return 0;
  const floor = Math.ceil(bookings * 2_000 / 5_000) * 5_000;
  return Math.max(open ? 15_000 : 30_000, floor);
}
export const PASSENGER_OPEN_POLL_MS = 15_000;
export const PASSENGER_PICKUP_POLL_MS = 30_000;

export function waitingErrorCode(error: unknown): string | null {
  const data = record(record(error)?.data);
  return typeof data?.code === 'string' ? data.code : null;
}

export { formatCountdown, formatFare, isOnboardBooking };
