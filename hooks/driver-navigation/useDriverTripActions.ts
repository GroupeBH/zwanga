import type { Booking, DriverTripInterruptionRequest, Trip, TripInterruptionReason } from '@/types';
import { isPassengerOnBoard } from '../../features/driver-navigation/navigationBooking';
import { useDialog } from '@/components/ui/DialogProvider';
import type { DisplayRefetch } from '@/hooks/useDisplayReads';
import { useCreateTripShareLinkMutation } from '@/store/api/trackingApi';
import { useCancelDriverTripInterruptionMutation } from '@/store/api/tripApi';
import { getApiErrorMessage } from '@/utils/errorHelpers';
import { shareTrip } from '@/utils/shareHelpers';
import React, { useCallback, useEffect } from 'react';
import { BackHandler } from 'react-native';
import type { Router } from 'expo-router';

interface Params {
  tripId: string;
  isPausingTrip: boolean;
  isRequestingDriverInterruption: boolean;
  isCancellingDriverInterruption: boolean;
  activeDriverInterruptionRequest: DriverTripInterruptionRequest | null;
  showDialog: ReturnType<typeof useDialog>['showDialog'];
  activeDriverInterruptionConfirmedCount: number;
  activeDriverInterruptionRequiredCount: number;
  cancelDriverTripInterruption: ReturnType<typeof useCancelDriverTripInterruptionMutation>[0];
  refetchTrip: DisplayRefetch<Trip>;
  refetchBookings: DisplayRefetch<Booking[]>;
  bookingsRef: React.RefObject<Booking[] | undefined>;
  pauseTripWithoutPassengerConfirmation: () => Promise<void>;
  sendDriverInterruptionRequest: (reason: TripInterruptionReason) => Promise<void>;
  createTripShareLink: ReturnType<typeof useCreateTripShareLinkMutation>[0];
  trip: Trip | undefined;
  cleanupNavigationUi: () => void;
  navigateAfterRelease: (navigate: () => void, onRecovered?: () => void) => boolean;
  router: Router;
  isFocused: boolean;
  securityModalVisible: boolean;
  setSecurityModalVisible: React.Dispatch<React.SetStateAction<boolean>>;
  handleExitNavigation: () => void;
}

export function useDriverTripActions({
  tripId,
  isPausingTrip,
  isRequestingDriverInterruption,
  isCancellingDriverInterruption,
  activeDriverInterruptionRequest,
  showDialog,
  activeDriverInterruptionConfirmedCount,
  activeDriverInterruptionRequiredCount,
  cancelDriverTripInterruption,
  refetchTrip,
  refetchBookings,
  bookingsRef,
  pauseTripWithoutPassengerConfirmation,
  sendDriverInterruptionRequest,
  createTripShareLink,
  trip,
  cleanupNavigationUi,
  navigateAfterRelease,
  router,
  isFocused,
  securityModalVisible,
  setSecurityModalVisible,
  handleExitNavigation,
}: Params) {
  const handlePauseTripFromNavigation = useCallback(() => {
    if (
      !tripId ||
      isPausingTrip ||
      isRequestingDriverInterruption ||
      isCancellingDriverInterruption
    ) {
      return;
    }

    if (activeDriverInterruptionRequest) {
      showDialog({
        title: 'Arrêt en attente',
        message: `${activeDriverInterruptionConfirmedCount}/${activeDriverInterruptionRequiredCount} passager(s) ont confirmé.`,
        variant: 'info',
        icon: 'hourglass-outline',
        actions: [
          { label: 'Revenir au trajet', variant: 'primary', onPress: handleExitNavigation },
          { label: 'Fermer', variant: 'ghost' },
          {
            label: 'Annuler la demande',
            variant: 'danger',
            onPress: async () => {
              await cancelDriverTripInterruption(tripId).unwrap();
              await Promise.all([refetchTrip(), refetchBookings()]);
            },
          },
        ],
      });
      return;
    }

    if (!bookingsRef.current?.some(isPassengerOnBoard)) {
      showDialog({
        title: 'Mettre le trajet en pause ?',
        message: "Vous pourrez reprendre ce trajet plus tard.",
        variant: 'warning',
        icon: 'pause-circle-outline',
        actions: [
          { label: 'Annuler', variant: 'ghost' },
          {
            label: 'Mettre en pause',
            variant: 'danger',
            onPress: pauseTripWithoutPassengerConfirmation,
          },
        ],
      });
      return;
    }

    showDialog({
      title: 'Arrêter avant l’arrivée ?',
      message:
        'Les passagers à bord doivent tous accepter. Vous reviendrez à l’écran du trajet.',
      variant: 'warning',
      icon: 'stop-circle-outline',
      actions: [
        { label: 'Annuler', variant: 'ghost' },
        {
          label: 'Urgence',
          variant: 'danger',
          onPress: () => sendDriverInterruptionRequest('emergency'),
        },
        {
          label: 'Autre raison',
          variant: 'secondary',
          onPress: () => sendDriverInterruptionRequest('other'),
        },
      ],
    });
  }, [
    bookingsRef,
    handleExitNavigation,
    activeDriverInterruptionConfirmedCount,
    activeDriverInterruptionRequest,
    activeDriverInterruptionRequiredCount,
    cancelDriverTripInterruption,
    isCancellingDriverInterruption,
    isPausingTrip,
    isRequestingDriverInterruption,
    pauseTripWithoutPassengerConfirmation,
    refetchBookings,
    refetchTrip,
    sendDriverInterruptionRequest,
    showDialog,
    tripId,
  ]);

  const handleShareTrip = useCallback(async () => {
    if (!tripId) return;

    try {
      const response = await createTripShareLink({
        tripId,
        message: 'Voici le lien pour suivre mon trajet Zwanga en temps réel.',
      }).unwrap();
      await shareTrip(
        response.publicUrl,
        trip?.departure?.name ?? trip?.departure?.address,
        trip?.arrival?.name ?? trip?.arrival?.address,
      );
    } catch (error: any) {
      showDialog({
        variant: 'danger',
        title: 'Partage impossible',
        message: getApiErrorMessage(error, 'Impossible de créer le lien web de suivi.'),
      });
    }
  }, [
    createTripShareLink,
    showDialog,
    trip?.arrival?.address,
    trip?.arrival?.name,
    trip?.departure?.address,
    trip?.departure?.name,
    tripId,
  ]);

  const handleEditTripFromNavigation = useCallback(() => {
    if (!tripId) {
      return;
    }

    cleanupNavigationUi();
    navigateAfterRelease(() => router.replace(`/trip/${tripId}?openEdit=1`));
  }, [cleanupNavigationUi, navigateAfterRelease, router, tripId]);

  useEffect(() => {
    if (!isFocused) {
      return;
    }

    const backHandler = BackHandler.addEventListener('hardwareBackPress', () => {
      if (securityModalVisible) {
        setSecurityModalVisible(false);
        return true;
      }
      handleExitNavigation();
      return true;
    });

    return () => {
      backHandler.remove();
    };
  }, [handleExitNavigation, isFocused, securityModalVisible, setSecurityModalVisible]);

  return {
    handleEditTripFromNavigation,
    handlePauseTripFromNavigation,
    handleShareTrip,
  };
}
