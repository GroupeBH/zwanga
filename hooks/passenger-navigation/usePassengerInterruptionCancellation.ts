import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Booking, Trip } from '@/types';
import type { useDialog } from '@/components/ui/DialogProvider';
import type { DisplayRefetch } from '@/hooks/useDisplayReads';
import type { useCancelPassengerTripInterruptionMutation } from '@/store/api/bookingApi';
import { passengerRideStage } from '@/features/passenger-navigation/passengerRideProgress';
import { isPassengerInterruptionCancellationResponse } from '@/features/passenger-navigation/passengerInterruptionCancellation';
import { getApiErrorMessage } from '@/utils/errorHelpers';

export interface PassengerInterruptionCancellationOptions {
  passengerId: string | undefined;
  enabled: boolean;
  cancel: ReturnType<typeof useCancelPassengerTripInterruptionMutation>[0];
  commit: (response: Booking, source: Booking) => void;
}
interface Params {
  booking?: Booking;
  trip?: Trip;
  isScreenActive: boolean;
  cancellation?: PassengerInterruptionCancellationOptions;
  refetchBooking: DisplayRefetch<Booking>;
  refetchTrip: DisplayRefetch<Trip>;
  showDialog: ReturnType<typeof useDialog>['showDialog'];
}

export function usePassengerInterruptionCancellation({ booking, trip, isScreenActive, cancellation,
  refetchBooking, refetchTrip, showDialog }: Params) {
  const mounted = useRef(true), sending = useRef(false), acknowledged = useRef<string | null>(null);
  const [busy, setBusy] = useState(false), [cancelledKey, setCancelledKey] = useState<string | null>(null);
  const request = booking?.interruptionRequest;
  const key = `${cancellation?.passengerId}:${booking?.id}:${trip?.id}:${request?.id}`;
  const eligible = Boolean(isScreenActive && cancellation?.enabled && cancellation.passengerId &&
    booking?.passengerId === cancellation.passengerId && booking?.tripId === trip?.id &&
    booking?.status === 'accepted' && trip?.status === 'ongoing' && passengerRideStage(booking) === 'pickup' &&
    !booking?.droppedOff && !booking?.droppedOffConfirmedByPassenger && request?.status === 'pending');
  const scope = useMemo(() => ({ key, eligible }), [key, eligible]);
  const latest = useRef(scope); latest.current = scope;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const current = useCallback(() => mounted.current && latest.current === scope && eligible, [eligible, scope]);
  const refresh = useCallback(() => {
    void Promise.allSettled([Promise.resolve().then(() => refetchBooking()), Promise.resolve().then(() => refetchTrip())]);
  }, [refetchBooking, refetchTrip]);

  const cancel = useCallback(async () => {
    if (!current() || !booking || !request || !cancellation || sending.current || acknowledged.current === key) return;
    sending.current = true; setBusy(true);
    try {
      const response = await cancellation.cancel({ bookingId: booking.id, requestId: request.id }).unwrap();
      if (!current()) return;
      if (!isPassengerInterruptionCancellationResponse(response, booking))
        throw new Error('Actualisez le trajet pour vérifier votre demande d’arrêt.');
      acknowledged.current = key; setCancelledKey(key);
      cancellation.commit(response, booking);
      refresh();
    } catch (error) {
      if (!current()) return;
      refresh();
      showDialog({ variant: 'danger', title: 'Annulation non confirmée',
        message: getApiErrorMessage(error, 'Vérifiez votre connexion puis réessayez. La demande reste en attente de vérification.') });
    } finally {
      sending.current = false;
      if (mounted.current) setBusy(false);
    }
  }, [booking, cancellation, current, key, refresh, request, showDialog]);

  const openCancelPassengerInterruptionDialog = useCallback(() => {
    if (!current() || sending.current || acknowledged.current === key) return;
    showDialog({ variant: 'warning', title: 'Annuler la demande d’arrêt ?', autoDismiss: false,
      message: 'Vous restez à bord et le trajet continue vers votre destination.',
      actions: [
        { label: 'Annuler ma demande', variant: 'danger', onPress: cancel },
        { label: 'Garder la demande', variant: 'ghost' },
      ] });
  }, [cancel, current, key, showDialog]);

  return { openCancelPassengerInterruptionDialog, isCancellingPassengerInterruption: busy,
    canCancelPassengerInterruption: eligible && !busy && cancelledKey !== key,
    passengerInterruptionCancelled: cancelledKey === key };
}
