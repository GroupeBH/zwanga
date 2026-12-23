import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { displayReadOptions, useDisplayReadsEnabled } from '@/hooks/useDisplayReads';
import { getTokenSessionVersion } from '@/services/tokenSession';
import {
  useCancelBookingDestinationChangeMutation, useGetBookingDestinationChangeQuery,
  usePreviewBookingDestinationChangeMutation, useRequestBookingDestinationChangeMutation,
} from '@/store/api/destinationChangeApi';
import {
  canRequestDestinationChange, destinationChangeInput, isDestinationFareChanged, isOnboardBooking,
  passengerDestinationChangeView, quoteFromFareChangedError, remainingSeconds,
  type DestinationChangeInput, type DestinationChangeQuote,
} from '@/features/destination-change/destinationChangeModel';
import type { Booking, Trip } from '@/types';
import { getApiErrorMessage } from '@/utils/errorHelpers';
import { UNKNOWN_LOCATION_ADDRESS } from '@/utils/readableLocation';

const PENDING_POLL_MS = 15_000;
const FARE_CHANGED_NOTICE = 'Le prix estimé a changé. Vérifiez le nouveau montant puis confirmez à nouveau.';
const QUOTE_UNAVAILABLE = 'L’estimation n’a pas pu être calculée. La destination et le prix n’ont pas été modifiés.';
type Draft = { input: DestinationChangeInput; quote: DestinationChangeQuote | null; notice: string | null; error: string | null };
type Selection = { title: string; address: string; latitude: number; longitude: number };

interface Params {
  booking: Booking | undefined;
  trip: Trip | undefined;
  /** Screen focused, application in foreground and live (not offline-cached) ride data. */
  active: boolean;
  refetchBooking: () => unknown;
  refetchTrip: () => unknown;
}

/** Estimate, explicit confirmation, wait for the driver. The booking itself is only re-read, never patched locally. */
export function usePassengerDestinationChange({ booking, trip, active, refetchBooking, refetchTrip }: Params) {
  const bookingId = booking?.id ?? '';
  const eligible = canRequestDestinationChange(booking, trip);
  const watching = (trip?.status === 'ongoing' && isOnboardBooking(booking)) || booking?.status === 'completed';
  const enabled = useDisplayReadsEnabled(active && Boolean(bookingId) && watching);
  const [pollMs, setPollMs] = useState(0);
  const status = useGetBookingDestinationChangeQuery(bookingId, displayReadOptions(enabled, pollMs));
  const change = enabled && !status.isError ? status.currentData ?? null : null;
  const [preview] = usePreviewBookingDestinationChangeMutation();
  const [request] = useRequestBookingDestinationChangeMutation();
  const [cancel] = useCancelBookingDestinationChangeMutation();

  const [pickerVisible, setPickerVisible] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState<'quote' | 'submit' | 'cancel' | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [dismissedId, setDismissedId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const lifecycle = useMemo(() => ({ bookingId, active, version: getTokenSessionVersion() }), [bookingId, active]);
  const live = useRef(lifecycle);
  live.current = lifecycle;
  const working = useRef(false);
  const mutating = useRef(false);
  const quoteAttempt = useRef(0);
  /** A late answer never updates another booking, another account or a screen that was left. */
  const isCurrent = useCallback(() => mounted.current && live.current === lifecycle && lifecycle.active &&
    lifecycle.version === getTokenSessionVersion(), [lifecycle]);

  // Leaving the ride (or losing the connection) drops an unconfirmed estimate: its price would be stale on return.
  useEffect(() => {
    setPickerVisible(false); setDraft(null); setBusy(null); working.current = false; mutating.current = false;
    ++quoteAttempt.current;
    return () => { ++quoteAttempt.current; };
  }, [active, bookingId]);
  useEffect(() => { setPollMs(change?.status === 'pending_driver' ? PENDING_POLL_MS : 0); }, [change?.status]);

  const view = passengerDestinationChangeView(change, now, dismissedId);
  const ticking = active && (view.kind === 'pending' || Boolean(draft?.quote));
  useEffect(() => {
    if (!ticking) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [ticking]);

  // The server expires an unanswered request when it is read again.
  const expiryRead = useRef<string | null>(null);
  const { refetch: refetchStatus } = status;
  useEffect(() => {
    if (view.kind !== 'pending' || view.seconds > 0 || !enabled || expiryRead.current === view.change.id) return;
    expiryRead.current = view.change.id;
    void refetchStatus();
  }, [view, enabled, refetchStatus]);

  // An acceptance observed here (polling) must refresh the destination and fare shown by the ride screen.
  const observed = useRef<{ id: string; status: string } | null>(null);
  const reads = useRef({ refetchBooking, refetchTrip });
  reads.current = { refetchBooking, refetchTrip };
  useEffect(() => {
    if (!change) return;
    const previous = observed.current;
    observed.current = { id: change.id, status: change.status };
    if (change.status === 'accepted' && previous?.id === change.id && previous.status === 'pending_driver') {
      void reads.current.refetchBooking();
      void reads.current.refetchTrip();
    }
  }, [change]);

  const loadQuote = useCallback(async (input: DestinationChangeInput, notice: string | null = null) => {
    if (working.current || !isCurrent()) return;
    const attempt = ++quoteAttempt.current;
    const current = () => attempt === quoteAttempt.current && isCurrent();
    working.current = true; setBusy('quote');
    setDraft({ input, quote: null, notice, error: null });
    try {
      const quote = await preview(input).unwrap();
      if (current()) setDraft({ input, quote, notice, error: quote ? null : QUOTE_UNAVAILABLE });
    } catch (error) {
      if (current()) setDraft({ input, quote: null, notice: null, error: getApiErrorMessage(error, QUOTE_UNAVAILABLE) });
    } finally { if (current()) { working.current = false; setBusy(null); } }
  }, [isCurrent, preview]);

  const openPicker = useCallback(() => {
    if (!eligible || view.kind === 'pending' || working.current || !isCurrent()) return;
    setCancelError(null); setDraft(null); setPickerVisible(true);
  }, [eligible, isCurrent, view.kind]);
  const closePicker = useCallback(() => setPickerVisible(false), []);
  const selectDestination = useCallback((selection: Selection) => {
    const input = destinationChangeInput(bookingId, selection, UNKNOWN_LOCATION_ADDRESS);
    if (!input || !isCurrent()) return false;
    void loadQuote(input);
    return true;
  }, [bookingId, isCurrent, loadQuote]);

  const requote = useCallback(() => { if (draft) void loadQuote(draft.input); }, [draft, loadQuote]);
  const closeDraft = useCallback(() => {
    if (mutating.current) return;
    ++quoteAttempt.current;
    working.current = false; setBusy(null); setDraft(null);
  }, []);

  const confirm = useCallback(async () => {
    const quote = draft?.quote;
    if (!draft || draft.input.bookingId !== bookingId || !quote || working.current || !isCurrent() || remainingSeconds(quote.expiresAt, Date.now()) === 0) return;
    working.current = true; mutating.current = true; setBusy('submit');
    setDraft({ ...draft, notice: null, error: null });
    let refresh = false;
    try {
      // The amount the passenger saw: the server refuses the request if its own price differs.
      await request({ ...draft.input, confirmedPassengerAmount: quote.passengerAmount }).unwrap();
      if (isCurrent()) { setDraft(null); setDismissedId(null); }
    } catch (error) {
      if (!isCurrent()) return;
      const refreshed = quoteFromFareChangedError(error, bookingId);
      if (refreshed) setDraft({ input: draft.input, quote: refreshed, notice: FARE_CHANGED_NOTICE, error: null });
      else if (isDestinationFareChanged(error)) refresh = true;
      // Any other refusal invalidates the displayed estimate: a new one is required before confirming again.
      else setDraft({ input: draft.input, quote: null, notice: null,
        error: getApiErrorMessage(error, 'La demande n’a pas pu être envoyée. La destination et le prix n’ont pas été modifiés.') });
    } finally { if (isCurrent()) { working.current = false; mutating.current = false; setBusy(null); } }
    // The new price was not delivered with the refusal: ask for it, then require a new confirmation.
    if (refresh && isCurrent()) void loadQuote(draft.input, FARE_CHANGED_NOTICE);
  }, [bookingId, draft, isCurrent, loadQuote, request]);

  const cancelRequest = useCallback(async () => {
    if (view.kind !== 'pending' || working.current || !isCurrent()) return;
    working.current = true; mutating.current = true; setBusy('cancel'); setCancelError(null);
    try {
      await cancel(bookingId).unwrap();
    } catch (error) {
      if (isCurrent()) setCancelError(getApiErrorMessage(error, 'La demande n’a pas pu être annulée. Vérifiez son état puis réessayez.'));
    } finally { if (isCurrent()) { working.current = false; mutating.current = false; setBusy(null); } }
  }, [bookingId, cancel, isCurrent, view.kind]);

  const dismissResult = useCallback(() => { if (view.kind === 'result') setDismissedId(view.change.id); }, [view]);

  return {
    // Hidden while the latest request is unknown: a second request would be refused by the server.
    canRequest: eligible && enabled && !status.isError && status.currentData !== undefined && view.kind !== 'pending',
    statusUnavailable: eligible && enabled && status.isError,
    retryStatus: refetchStatus,
    view, now, busy,
    rejectedChange: change?.status === 'rejected' ? change : null,
    pickerVisible, openPicker, closePicker, selectDestination,
    draft, requote, closeDraft, confirm,
    cancelRequest, cancelError, dismissResult,
  };
}
