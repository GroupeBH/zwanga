import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { displayReadOptions, useDisplayReadsEnabled } from '@/hooks/useDisplayReads';
import { getTokenSessionVersion } from '@/services/tokenSession';
import {
  useCancelBookingStopMutation, useEndBookingStopMutation, useGetBookingWaitingQuery, useRequestBookingStopMutation,
} from '@/store/api/rideWaitingApi';
import {
  isOnboardBooking, isWaitingWatchedBooking, PASSENGER_OPEN_POLL_MS, PASSENGER_PICKUP_POLL_MS, serverNow, stopResult,
  STOP_PASSENGER_AWAY_CODE, waitingErrorCode,
} from '@/features/ride-waiting/rideWaitingModel';
import type { Booking, Trip } from '@/types';
import { getApiErrorMessage } from '@/utils/errorHelpers';

type Busy = 'request' | 'cancel' | 'end' | null;

interface Params {
  booking: Booking | undefined;
  trip: Trip | undefined;
  /** Screen focused, application in foreground and live (not offline-cached) ride data. */
  active: boolean;
  refetchBooking: () => unknown;
}

/** Pickup waiting and stops for the passenger. Fees come from the server; the booking is only re-read, never patched locally. */
export function usePassengerRideWaiting({ booking, trip, active, refetchBooking }: Params) {
  const bookingId = booking?.id ?? '';
  const watched = isWaitingWatchedBooking(booking, trip);
  const onboard = watched && isOnboardBooking(booking);
  const enabled = useDisplayReadsEnabled(active && Boolean(bookingId) && watched);
  const [pollMs, setPollMs] = useState(0);
  const status = useGetBookingWaitingQuery(bookingId, displayReadOptions(enabled, pollMs));
  const waiting = enabled && !status.isError ? status.currentData ?? null : null;
  const [request] = useRequestBookingStopMutation();
  const [cancel] = useCancelBookingStopMutation();
  const [end] = useEndBookingStopMutation();

  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [dismissedId, setDismissedId] = useState<string | null>(null);
  const [deviceNow, setDeviceNow] = useState(() => Date.now());

  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const lifecycle = useMemo(() => ({ bookingId, active, version: getTokenSessionVersion() }), [bookingId, active]);
  const live = useRef(lifecycle);
  live.current = lifecycle;
  const working = useRef(false);
  /** A late answer never updates another booking, another account or a screen that was left. */
  const isCurrent = useCallback(() => mounted.current && live.current === lifecycle && lifecycle.active &&
    lifecycle.version === getTokenSessionVersion(), [lifecycle]);

  const stop = waiting?.stop ?? null;
  const pickup = !onboard && waiting?.pickup?.status === 'waiting' ? waiting.pickup : null;
  useEffect(() => { if (!active) { setConfirming(false); setBusy(null); working.current = false; } }, [active, bookingId]);
  // Before boarding the driver's arrival is only known by reading; onboard, only an open stop changes by itself.
  useEffect(() => { setPollMs(stop ? PASSENGER_OPEN_POLL_MS : onboard ? 0 : PASSENGER_PICKUP_POLL_MS); }, [stop, onboard]);

  const ticking = active && Boolean(stop || pickup);
  useEffect(() => {
    if (!ticking) return;
    setDeviceNow(Date.now());
    const timer = setInterval(() => setDeviceNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [ticking]);
  const now = serverNow(waiting, deviceNow);

  const { refetch: refetchStatus } = status;
  const reads = useRef({ refetchBooking, refetchStatus });
  reads.current = { refetchBooking, refetchStatus };
  // Boarding settles the pickup wait on the server: its fee, if any, is read as soon as the passenger is onboard.
  const wasOnboard = useRef(onboard);
  useEffect(() => {
    if (onboard && !wasOnboard.current && enabled) { void reads.current.refetchStatus(); void reads.current.refetchBooking(); }
    wasOnboard.current = onboard;
  }, [onboard, enabled]);
  // A stop closed by the server (vehicle gone, ceiling, driver) may have changed the price shown by the ride screen.
  const openStop = useRef<string | null>(null);
  useEffect(() => {
    if (!waiting) return;
    const previous = openStop.current;
    openStop.current = stop?.status === 'active' ? stop.id : null;
    if (previous && !stop && waiting.lastStop?.id === previous && waiting.lastStop.status === 'ended') void reads.current.refetchBooking();
  }, [waiting, stop]);
  // The server expires an unanswered request when it is read again.
  const expiryRead = useRef<string | null>(null);
  const requestExpired = stop?.status === 'requested' && stop.expiresAt !== null && Date.parse(stop.expiresAt) <= now;
  useEffect(() => {
    if (!requestExpired || !stop || !enabled || expiryRead.current === stop.id) return;
    expiryRead.current = stop.id;
    void reads.current.refetchStatus();
  }, [requestExpired, stop, enabled]);

  const run = useCallback(async (kind: Exclude<Busy, null>, fallback: string, action: () => Promise<unknown>) => {
    if (working.current || !isCurrent()) return false;
    working.current = true; setBusy(kind); setError(null);
    try {
      await action();
      return true;
    } catch (failure) {
      if (isCurrent()) setError(waitingErrorCode(failure) === STOP_PASSENGER_AWAY_CODE
        ? getApiErrorMessage(failure, 'Vous êtes encore loin du véhicule. Rejoignez-le, puis confirmez votre retour.')
        : getApiErrorMessage(failure, fallback));
      return false;
    } finally { working.current = false; if (isCurrent()) setBusy(null); }
  }, [isCurrent]);

  const canRequest = onboard && enabled && !status.isError && Boolean(waiting?.canRequestStop) && !stop;
  const openRequest = useCallback(() => { if (canRequest && !working.current) { setError(null); setConfirming(true); } }, [canRequest]);
  const closeRequest = useCallback(() => { if (busy !== 'request') setConfirming(false); }, [busy]);
  const confirmRequest = useCallback(async (note?: string) => {
    if (!canRequest) return;
    const sent = await run('request', 'La demande d’arrêt n’a pas pu être envoyée. Rien n’a été modifié.',
      () => request({ bookingId, ...(note?.trim() ? { note } : {}) }).unwrap());
    if (sent && isCurrent()) { setConfirming(false); setDismissedId(null); }
  }, [bookingId, canRequest, isCurrent, request, run]);
  const cancelRequest = useCallback(async () => {
    if (stop?.status !== 'requested') return;
    await run('cancel', 'La demande n’a pas pu être annulée. Vérifiez son état puis réessayez.',
      () => cancel({ bookingId, stopId: stop.id }).unwrap());
  }, [bookingId, cancel, run, stop]);
  const endStop = useCallback(async () => {
    if (stop?.status !== 'active') return;
    const ended = await run('end', 'La fin de l’arrêt n’a pas pu être enregistrée. Vérifiez votre connexion puis réessayez.',
      () => end({ bookingId, stopId: stop.id, tripId: trip?.id }).unwrap());
    // The fee was added by the server: the price is read again, never computed here.
    if (ended) void reads.current.refetchBooking();
  }, [bookingId, end, run, stop, trip?.id]);

  const result = stopResult(waiting, now, 'passenger', dismissedId);
  const dismissResult = useCallback(() => { if (result) setDismissedId(result.stop.id); }, [result]);

  return {
    waiting, now, busy, error, pickup, stop, result, requestExpired,
    // A pickup wait already settled and charged: reminded while the passenger is onboard.
    settledPickup: onboard && waiting?.pickup?.status === 'settled' && waiting.pickup.feeStatus !== 'none' ? waiting.pickup : null,
    canRequest, confirming, openRequest, closeRequest, confirmRequest,
    cancelRequest, endStop, dismissResult,
    statusUnavailable: watched && enabled && status.isError,
    retryStatus: refetchStatus,
  };
}
