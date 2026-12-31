import { createBookingCardPaymentRedirectUrls } from '../../features/arrival-payment/paymentModel';
import { finishPassengerRide } from '@/features/arrival-payment/passengerRideExit';
import {
  PaymentChannel,
  StoredBookingPaymentState,
  PaymentCompletionSummary,
} from '../../features/arrival-payment/paymentTypes';
import React, { useCallback, useEffect, useRef } from 'react';
import { getApiErrorMessage } from '@/utils/errorHelpers';
import type { Booking } from '@/types';
import type { Router } from 'expo-router';

interface Params {
  continuationBookingId?: string;
  declareCashPayment: (bookingId: string, amount: number, currency: string) => Promise<Booking>;
  completionSummary: PaymentCompletionSummary | null;
  acknowledgeBooking: (bookingId: string, beforeArrival?: boolean, cashReceivedAt?: string) => void;
  setCompletionSummary: React.Dispatch<React.SetStateAction<PaymentCompletionSummary | null>>;
  router: Router;
  setIsClosingForNavigation: React.Dispatch<React.SetStateAction<boolean>>;
  isSessionCurrent: () => boolean;
  arrivalBooking: Booking | null;
  activeStoredState: StoredBookingPaymentState | undefined;
  isBusy: boolean;
  setPaymentError: React.Dispatch<React.SetStateAction<string>>;
  openCardPaymentUrl: (paymentUrl: string, orderNumber: string | null, returnUrl: string, channel: PaymentChannel) => Promise<boolean>;
}

export function useArrivalPaymentNavigation({
  continuationBookingId,
  declareCashPayment,
  completionSummary,
  acknowledgeBooking,
  setCompletionSummary,
  router,
  setIsClosingForNavigation,
  isSessionCurrent,
  arrivalBooking,
  activeStoredState,
  isBusy,
  setPaymentError,
  openCardPaymentUrl,
}: Params) {
  const pendingNavigation = useRef<{ kind: 'invoice'; id: string | null } | { kind: 'rating' | 'destination_recovery' | 'home'; id: string } | null>(null);
  const declaring = useRef(false);
  useEffect(() => () => { pendingNavigation.current = null; }, []);
  const handleDismissSummary = useCallback(async () => {
    if (!completionSummary || pendingNavigation.current || declaring.current || isBusy || !isSessionCurrent()) return;
    declaring.current = true;
    try {
      if (completionSummary.cashInstructions && !completionSummary.beforeArrival) {
        setPaymentError('');
        await declareCashPayment(completionSummary.bookingId, completionSummary.cashRemainder ?? completionSummary.amount, completionSummary.currency);
        if (!isSessionCurrent()) return;
      }
      acknowledgeBooking(completionSummary.bookingId, completionSummary.beforeArrival, completionSummary.cashReceivedAt);
      setCompletionSummary(null);
    } catch (error) {
      if (isSessionCurrent()) setPaymentError(getApiErrorMessage(error, 'Impossible de prévenir le conducteur. Vérifiez votre connexion puis réessayez.'));
    } finally { declaring.current = false; }
  }, [acknowledgeBooking, completionSummary, declareCashPayment, isBusy, isSessionCurrent, setCompletionSummary, setPaymentError]);

  const navigateToInvoice = useCallback(
    (paymentHistoryId?: string | null) => {
      router.push(
        paymentHistoryId
          ? ({
              pathname: '/payment-history',
              params: { paymentId: paymentHistoryId },
            } as any)
          : ('/payment-history' as any),
      );
    },
    [router],
  );

  const handleModalDismiss = useCallback(() => {
    const target = pendingNavigation.current;
    if (!target) return;
    pendingNavigation.current = null;
    // The in-app sheet is already removed; no native presentation or animation to await.
    try {
      if (!isSessionCurrent()) return;
      if (target.kind === 'home') finishPassengerRide(target.id, () => router.replace('/(tabs)'));
      else if (target.kind === 'rating') router.push({ pathname: '/rate/[id]', params: { id: target.id } });
      else if (target.kind === 'destination_recovery') router.push({ pathname: '/booking/change-driver/[id]', params: { id: target.id } });
      else navigateToInvoice(target.id);
    } finally { setIsClosingForNavigation(false); }
  }, [isSessionCurrent, navigateToInvoice, router, setIsClosingForNavigation]);

  const handleOpenInvoice = useCallback(() => {
    if (!completionSummary || pendingNavigation.current || !isSessionCurrent()) return;
    const paymentHistoryId = completionSummary.paymentHistoryId;

    pendingNavigation.current = { kind: 'invoice', id: paymentHistoryId ?? null };
    setIsClosingForNavigation(true);

    acknowledgeBooking(completionSummary.bookingId, completionSummary.beforeArrival, completionSummary.cashReceivedAt);
    setCompletionSummary(null);

  }, [acknowledgeBooking, completionSummary, isSessionCurrent, setCompletionSummary, setIsClosingForNavigation]);

  const leaveRating = useCallback((kind: 'home' | 'rating') => {
    if (!completionSummary?.ratingTripId || completionSummary.beforeArrival || completionSummary.cashInstructions ||
      (kind === 'home' && completionSummary.bookingId === continuationBookingId) ||
      pendingNavigation.current || declaring.current || !isSessionCurrent()) return;
    pendingNavigation.current = { kind, id: kind === 'home' ? completionSummary.bookingId : completionSummary.ratingTripId };
    setIsClosingForNavigation(true);
    acknowledgeBooking(completionSummary.bookingId, false, completionSummary.cashReceivedAt);
    setCompletionSummary(null);
  }, [acknowledgeBooking, completionSummary, continuationBookingId, isSessionCurrent, setCompletionSummary, setIsClosingForNavigation]);
  const handleRateDriver = useCallback(() => leaveRating('rating'), [leaveRating]);
  const handleFinishRating = useCallback(() => leaveRating('home'), [leaveRating]);

  const handleContinueJourney = useCallback(() => {
    if (!completionSummary || continuationBookingId !== completionSummary.bookingId || completionSummary.beforeArrival ||
        completionSummary.cashInstructions || isBusy || declaring.current || pendingNavigation.current || !isSessionCurrent()) return;
    pendingNavigation.current = { kind: 'destination_recovery', id: completionSummary.bookingId };
    setIsClosingForNavigation(true);
    acknowledgeBooking(completionSummary.bookingId, false, completionSummary.cashReceivedAt);
    setCompletionSummary(null);
  }, [acknowledgeBooking, completionSummary, continuationBookingId, isBusy, isSessionCurrent, setCompletionSummary, setIsClosingForNavigation]);

  const handleResumeCardPayment = useCallback(async () => {
    if (
      !arrivalBooking ||
      !activeStoredState?.bookingPaymentUrl ||
      !activeStoredState.bookingPaymentOrderNumber ||
      isBusy
    ) {
      return;
    }

    setPaymentError('');
    const redirectUrls = createBookingCardPaymentRedirectUrls(arrivalBooking.id);
    try {
      await openCardPaymentUrl(activeStoredState.bookingPaymentUrl, activeStoredState.bookingPaymentOrderNumber,
        redirectUrls.returnUrl, activeStoredState.bookingPaymentChannel ?? 'card');
    } catch (error) {
      setPaymentError(getApiErrorMessage(error, 'La page de paiement ne peut pas être ouverte. Réessayez dans un instant.'));
    }
  }, [
    activeStoredState?.bookingPaymentChannel,
    activeStoredState?.bookingPaymentOrderNumber,
    activeStoredState?.bookingPaymentUrl,
    arrivalBooking,
    isBusy,
    setPaymentError,
    openCardPaymentUrl,
  ]);

  return {
    handleModalDismiss,
    handleDismissSummary,
    handleOpenInvoice,
    handleRateDriver,
    handleFinishRating,
    handleContinueJourney,
    handleResumeCardPayment,
  };
}
