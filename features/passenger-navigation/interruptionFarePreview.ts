import type { Booking } from '@/types';
import type { PassengerInterruptionFarePreview } from '@/types/interruptions';

export const MINIMUM_INTERRUPTION_FARE_CDF = 1500;

type StopQuote = PassengerInterruptionFarePreview & {
  estimateSource?: 'driver' | 'passenger';
  waitingFeeAmount?: number;
};
type StopRange = Pick<PassengerInterruptionFarePreview,
  'bookingId' | 'currency' | 'isEstimate' | 'minimumAmount' | 'originalPassengerAmount' | 'prepaidAmount'> & {
  estimateSource: 'range';
  waitingFeeAmount: number;
};
export type PassengerStopEstimate = StopQuote | StopRange;

export function getInterruptionFareBase(booking: Pick<Booking, 'paymentAmount'>) {
  const raw = booking.paymentAmount;
  const value = raw === null || raw === undefined || (typeof raw === 'string' && !raw.trim()) ? NaN : Number(raw);
  const initialAmount = Number.isFinite(value) && value >= 0 ? value : null;
  return {
    initialAmount,
    minimumAmount: initialAmount === null ? null : Math.min(MINIMUM_INTERRUPTION_FARE_CDF, initialAmount),
  };
}

function hasValidBounds(quote: PassengerStopEstimate | undefined, bookingId: string): quote is PassengerStopEstimate {
  if (!quote || quote.bookingId !== bookingId || quote.currency !== 'CDF' || quote.isEstimate !== true) return false;
  // Legacy driver quotes have no fixed-fee field.
  const fee = quote.estimateSource === undefined && quote.waitingFeeAmount === undefined ? 0 : quote.waitingFeeAmount;
  const { originalPassengerAmount: total, minimumAmount, prepaidAmount } = quote;
  return typeof fee === 'number' && [fee, total, minimumAmount, prepaidAmount].every(Number.isFinite) &&
    fee >= 0 && fee <= total && prepaidAmount >= 0 && prepaidAmount <= total &&
    minimumAmount === Math.min(MINIMUM_INTERRUPTION_FARE_CDF + fee, total);
}

export function isPassengerStopRange(quote: PassengerStopEstimate | undefined, bookingId: string): quote is StopRange {
  return hasValidBounds(quote, bookingId) && quote.estimateSource === 'range' && !('passengerAmount' in quote);
}

export function isValidPassengerFarePreview(
  quote: PassengerStopEstimate | undefined, bookingId: string,
): quote is StopQuote {
  return hasValidBounds(quote, bookingId) &&
    (quote.estimateSource === undefined || quote.estimateSource === 'driver' || quote.estimateSource === 'passenger') &&
    [quote.passengerAmount, quote.plannedDistanceMeters, quote.travelledDistanceMeters, quote.travelledPercentage].every(Number.isFinite) &&
    quote.passengerAmount >= quote.minimumAmount && quote.passengerAmount <= quote.originalPassengerAmount &&
    quote.plannedDistanceMeters > 0 && quote.travelledDistanceMeters >= 0 &&
    quote.travelledDistanceMeters <= quote.plannedDistanceMeters &&
    quote.travelledPercentage >= 0 && quote.travelledPercentage <= 100;
}
