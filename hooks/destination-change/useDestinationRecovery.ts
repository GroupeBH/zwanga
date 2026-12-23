import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { useScreenIsActive } from '@/hooks/useAppIsActive';
import { useUserLocation } from '@/hooks/useUserLocation';
import { displayReadOptions } from '@/hooks/useDisplayReads';
import { useChooseDestinationRecoveryMutation, useGetDestinationRecoveryQuery } from '@/store/api/destinationRecoveryApi';
import { useLazyGetPassengerInterruptionFarePreviewQuery } from '@/store/api/bookingApi';
import { getTokenSessionVersion } from '@/services/tokenSession';
import { freshRecoveryPosition, recoveryRequestHref, type RecoveryMode } from '@/features/destination-change/destinationRecoveryModel';
import { getTripRequestDetailHref } from '@/utils/requestNavigation';
import { getApiErrorMessage } from '@/utils/errorHelpers';

type ExitQuote = { position: ReturnType<typeof freshRecoveryPosition>; amount: number; changeId: string; expiresAt: number };
export function useDestinationRecovery(bookingId: string) {
  const active = useScreenIsActive();
  const router = useRouter();
  const read = useGetDestinationRecoveryQuery(bookingId, displayReadOptions(active && !!bookingId, 10_000));
  const [choose] = useChooseDestinationRecoveryMutation();
  const [preview] = useLazyGetPassengerInterruptionFarePreviewQuery();
  const { getCurrentLocation } = useUserLocation({ autoRequest: false, continuous: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quote, setQuote] = useState<ExitQuote | null>(null);
  const [safe, setSafe] = useState(false);
  const gate = useRef(false), mounted = useRef(true);
  const context = useMemo(() => ({ bookingId, active, session: getTokenSessionVersion() }), [bookingId, active]);
  const live = useRef(context); live.current = context;
  const current = () => mounted.current && active && live.current === context && context.session === getTokenSessionVersion();
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { setQuote(null); setSafe(false); }, [active, bookingId]);
  const run = async (action: () => Promise<void>) => {
    if (!current() || gate.current) return;
    gate.current = true; setBusy(true); setError(null);
    try { await action(); } catch (e) { if (current()) setError(getApiErrorMessage(e, 'Action impossible. Actualisez la course puis réessayez.')); }
    finally { gate.current = false; if (mounted.current) setBusy(false); }
  };
  const chooseMode = (mode: RecoveryMode) => run(async () => {
    const data = read.currentData;
    if (!data || read.isError) return;
    const position = freshRecoveryPosition(await getCurrentLocation());
    if (!current()) return;
    if (mode === 'passenger_exit') {
      const request = preview({ bookingId, coordinates: position.coordinates }, false);
      try {
        const fare = await request.unwrap();
        if (!current()) return;
        if (fare.bookingId !== bookingId || !Number.isFinite(fare.passengerAmount) || fare.passengerAmount < 0)
          throw new Error('Montant indisponible. Réessayez dans un instant.');
        const expiresAt = fare.quoteExpiresAt === undefined
          ? Date.parse(position.observedAt) + 60_000 : Date.parse(fare.quoteExpiresAt);
        if (!Number.isFinite(expiresAt) || Date.now() >= expiresAt)
          throw new Error('Estimation expirée. Actualisez votre position et le montant.');
        setQuote({ position, amount: fare.passengerAmount, changeId: data.changeId, expiresAt }); setSafe(false);
      } finally { request.unsubscribe(); }
    } else {
      const result = await choose({ bookingId, changeId: data.changeId, mode, ...position }).unwrap();
      if (current()) {
        void read.refetch();
        if (data.exited && result.replacementRequestId) router.replace(getTripRequestDetailHref(result.replacementRequestId));
        else if (data.exited && result.canSearch) router.push(recoveryRequestHref(result, position));
      }
    }
  });
  const confirmExit = () => run(async () => {
    if (read.isError || read.isFetching || !quote || !safe || quote.changeId !== read.currentData?.changeId) return;
    // No silent location substitution: the amount the user accepted belongs to this exact stop.
    if (Date.now() >= quote.expiresAt || Date.now() - Date.parse(quote.position.observedAt) >= 60_000) {
      setQuote(null); setSafe(false); throw new Error('Estimation expirée. Actualisez votre position et le montant.');
    }
    try {
      await choose({ bookingId, changeId: quote.changeId, mode: 'passenger_exit', ...quote.position,
        safelyExited: true, confirmedPassengerAmount: quote.amount }).unwrap();
    } catch (e) {
      const failure = e as { status?: number; data?: { code?: string } } | null;
      if (current() && (failure?.status === 409 || failure?.data?.code === 'DESTINATION_EXIT_QUOTE_REFRESH_REQUIRED')) {
        setQuote(null); setSafe(false);
        if (failure?.data?.code === 'DESTINATION_EXIT_QUOTE_REFRESH_REQUIRED')
          throw new Error('Demandez une nouvelle estimation puis confirmez le prix affiché.');
      }
      throw e;
    }
    if (current()) { setQuote(null); setSafe(false); void read.refetch(); }
  });
  const search = () => run(async () => {
    const response = await read.refetch().unwrap();
    if (!current()) return;
    if (response.replacementRequestId) { router.replace(getTripRequestDetailHref(response.replacementRequestId)); return; }
    const position = freshRecoveryPosition(await getCurrentLocation());
    if (current()) router.push(recoveryRequestHref(response, position));
  });
  return { read, data: read.isError ? undefined : read.currentData, busy, error, quote, safe, setSafe,
    chooseMode, confirmExit, search, closeQuote: () => { if (!gate.current) { setQuote(null); setSafe(false); } } };
}
