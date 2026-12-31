import { EMPTY_HOME_TRIP_REQUESTS, HOME_ACTIVE_TRIP_POLL_MS, HOME_ACTIVITY_POLL_MS, isTripRequestWithinAcceptanceWindow, RECENT_TRIPS_LIMIT } from '@/features/home/homeModel';
import { useGetMyActivityBookingsQuery as useGetMyBookingsQuery } from '@/store/api/bookingApi';
import { useGetNotificationsQuery } from '@/store/api/notificationApi';
import {
  useGetTripByIdQuery
} from '@/store/api/tripApi';
import {
  useGetHomeTripRequestsQuery,
  useGetMyActivityRequestsQuery,
} from '@/store/api/tripRequestApi';
import { useEffect, useMemo } from 'react';
import { passengerOfferAlerts } from '@/features/request-detail/passengerOfferAlert';
import { rememberRideAlert } from '@/services/rideAlertSession';
import { displayReadOptions, useDisplayReadsEnabled, useDisplayRefetch } from '@/hooks/useDisplayReads';
import { sharedBookingsOptions, sharedRequestsOptions } from '@/features/activity/activityQueryOptions';
import { findOngoingPassengerBooking, hasPassengerFinishedRide, isActivePassengerBooking } from '@/features/activity/tripParticipation';
import { isRequestUnassigned, rankRequestsByProximity } from '@/features/trip-request/requestPriority';
import type { MapCoordinate } from '@/utils/tripCoordinates';
import { EMPTY_HIDDEN_HOME_PRIORITIES, homePriorityKeys, type HiddenHomePriorities } from '@/features/home/homePriorityDismissal';

import type { useHomeContext } from '@/hooks/home/useHomeContext';
type Props = Pick<ReturnType<typeof useHomeContext>, 'isFocused' | 'currentUser' | 'isDriver' | 'trackedTripInfo'> & { driverCoordinate?: MapCoordinate | null; hiddenHomePriorities?: HiddenHomePriorities };
export function useHomePassengerActivity({ isFocused, currentUser, isDriver, trackedTripInfo, driverCoordinate = null, hiddenHomePriorities = EMPTY_HIDDEN_HOME_PRIORITIES }: Props) {
  const enabled = useDisplayReadsEnabled(isFocused);
  const { data: notificationsData } = useGetNotificationsQuery({ limit: 1 }, {
    ...displayReadOptions(enabled),
  });

  const { data: myBookings, refetch: rawRefetchMyBookings, isSuccess: bookingsReady, isError: bookingsFailed } = useGetMyBookingsQuery(undefined, {
    ...sharedBookingsOptions,
    skip: !enabled,
  });
  const refetchMyBookings = useDisplayRefetch(enabled, 'activity', rawRefetchMyBookings);

  const { data: myTripRequests = EMPTY_HOME_TRIP_REQUESTS, isSuccess: requestsReady, isError: requestsFailed, offerReadAt } = useGetMyActivityRequestsQuery(undefined, {
    ...sharedRequestsOptions,
    skip: !enabled || !currentUser?.id,
    selectFromResult: result => ({
      ...sharedRequestsOptions.selectFromResult(result),
      offerReadAt: result.isSuccess && !result.isFetching && !result.isError && result.data?.some(row => row.offers?.length)
        ? result.startedTimeStamp : undefined,
    }),
  });

  // Reuse the activity response after reconnect. The same offer key and deadlines
  // are used by the socket, push and request detail, even for a driver ordering a ride.
  useEffect(() => {
    if (!enabled || !currentUser?.id || offerReadAt === undefined) return;
    for (const request of myTripRequests) {
      if (request.passengerId !== currentUser.id || !request.offers?.length) continue;
      for (const alert of passengerOfferAlerts(request, currentUser.id, offerReadAt)) rememberRideAlert(alert);
    }
  }, [currentUser?.id, enabled, myTripRequests, offerReadAt]);

  const {
    data: availableTripRequests = EMPTY_HOME_TRIP_REQUESTS,
    isLoading: availableLoading,
    isUninitialized: availableUninitialized,
    isSuccess: availableReady,
    isFetching: availableFetching,
    isError: availableTripRequestsError,
    refetch: rawRefetchAvailableTripRequests,
  } = useGetHomeTripRequestsQuery(undefined, {
    ...displayReadOptions(enabled && isDriver, HOME_ACTIVITY_POLL_MS),
  });
  const refetchAvailableTripRequests = useDisplayRefetch(enabled && isDriver, 'available', rawRefetchAvailableTripRequests);

  const activeBookings = useMemo(() => {
    if (!myBookings || !currentUser?.id) {
      return [];
    }

    return myBookings.filter(
      (booking) =>
        booking.passengerId === currentUser.id &&
        (booking.status === 'pending' || isActivePassengerBooking(booking, currentUser.id)) &&
        !hasPassengerFinishedRide(booking) && booking.tripId,
    );
  }, [myBookings, currentUser?.id]);

  const activePassengerBooking = useMemo(
    () =>
      findOngoingPassengerBooking(activeBookings, currentUser?.id) ??
      activeBookings.find(booking => isActivePassengerBooking(booking, currentUser?.id)) ??
      null,
    [activeBookings, currentUser?.id],
  );

  const passengerTripLookupId =
    activePassengerBooking?.tripId ??
    '';

  const { data: refreshedPassengerTrip } = useGetTripByIdQuery(passengerTripLookupId, {
    ...displayReadOptions(enabled && Boolean(currentUser?.id && passengerTripLookupId), HOME_ACTIVE_TRIP_POLL_MS),
  });

  const bookedTripIds = useMemo(
    () => new Set(activeBookings.map((booking) => booking.tripId)),
    [activeBookings],
  );

  const completedBookingTripIds = useMemo(() => {
    if (!myBookings || !currentUser?.id) {
      return new Set<string>();
    }

    return new Set(
      myBookings
        .filter(
          (booking) =>
            booking.passengerId === currentUser.id &&
            hasPassengerFinishedRide(booking) &&
            !bookedTripIds.has(booking.tripId) &&
            booking.tripId,
        )
        .map((booking) => booking.tripId),
    );
  }, [myBookings, currentUser?.id, bookedTripIds]);

  const activeTripRequest = useMemo(() => {
    if (!currentUser?.id) return null;
    const statusPriority = {
      driver_selected: 0,
      offers_received: 1,
      pending: 2,
    } as const;

    const getDepartureTime = (departureDate?: string | null) => {
      if (!departureDate) {
        return null;
      }

      const timestamp = new Date(departureDate).getTime();
      return Number.isFinite(timestamp) ? timestamp : null;
    };

    return (
      [...myTripRequests]
        .filter(
          (request) =>
            request.passengerId === currentUser.id &&
            (request.status === 'pending' ||
              request.status === 'offers_received' ||
              request.status === 'driver_selected') &&
            !request.tripId &&
            !hiddenHomePriorities[homePriorityKeys.ownRequest(request)] &&
            isTripRequestWithinAcceptanceWindow(request),
        )
        .sort((a, b) => {
          const departureA = getDepartureTime(a.departureDateMin);
          const departureB = getDepartureTime(b.departureDateMin);

          if (departureA !== null && departureB === null) return -1;
          if (departureA === null && departureB !== null) return 1;
          if (departureA !== null && departureB !== null && departureA !== departureB) {
            return departureA - departureB;
          }

          const priorityA = statusPriority[a.status as keyof typeof statusPriority] ?? 99;
          const priorityB = statusPriority[b.status as keyof typeof statusPriority] ?? 99;

          if (priorityA !== priorityB) {
            return priorityA - priorityB;
          }

          const updatedA = new Date(a.updatedAt || a.createdAt).getTime();
          const updatedB = new Date(b.updatedAt || b.createdAt).getTime();
          return updatedB - updatedA;
        })[0] ?? null
    );
  }, [myTripRequests, hiddenHomePriorities, currentUser?.id]);

  const activeTripRequestPendingOffers = useMemo(
    () => activeTripRequest?.offers?.filter((offer) => offer.status === 'pending').length ?? 0,
    [activeTripRequest],
  );

  const activeRequestStatus = useMemo(() => {
    if (!activeTripRequest) {
      return null;
    }

    if (activeTripRequest.status === 'driver_selected') {
      return { label: 'Conducteur confirmé', icon: 'checkmark-circle-outline' as const };
    }

    if (activeTripRequest.status === 'offers_received' || activeTripRequestPendingOffers > 0) {
      return {
        label: `${activeTripRequestPendingOffers || 1} offre${(activeTripRequestPendingOffers || 1) > 1 ? 's' : ''}`,
        icon: 'sparkles-outline' as const,
      };
    }

    return { label: 'Recherche en cours', icon: 'radio-outline' as const };
  }, [activeTripRequest, activeTripRequestPendingOffers]);

  const availableDriverRequests = useMemo(() => {
    if (!isDriver || !currentUser?.id) {
      return [];
    }

    const eligible = availableTripRequests.filter(request =>
      request.passengerId !== currentUser.id &&
      isRequestUnassigned(request) &&
      isTripRequestWithinAcceptanceWindow(request),
    );
    return rankRequestsByProximity(eligible, driverCoordinate).slice(0, RECENT_TRIPS_LIMIT);
  }, [availableTripRequests, currentUser?.id, driverCoordinate, isDriver]);
  // Reuse personal activity already loaded; no extra history request or persistence.
  const recentDestinations = useMemo(() => {
    const visits = [
      ...(myBookings ?? []).filter(booking => booking.passengerId === currentUser?.id && booking.trip)
        .map(booking => ({ date: booking.createdAt, place: booking.trip!.arrival })),
      ...myTripRequests.filter(request => request.passengerId === currentUser?.id)
        .map(request => ({ date: request.createdAt, place: request.arrival })),
    ].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
    const unique = new Map<string, typeof visits[number]['place']>();
    for (const { place } of visits) {
      if (!place || !(place.name || place.address)) continue;
      const key = `${place.name || place.address}:${place.lat}:${place.lng}`;
      if (!unique.has(key)) unique.set(key, place);
      if (unique.size === 3) break;
    }
    return [...unique.values()];
  }, [myBookings, myTripRequests, currentUser?.id]);
  return {
    passengerDataPrepared: (bookingsReady || bookingsFailed) && (requestsReady || requestsFailed),
    passengerAnnouncementReady: bookingsReady && requestsReady,
    driverRequestsAnnouncementReady: !isDriver || (availableReady && !availableFetching),
    recentDestinations,
    myTripRequests,
    myBookings,
    activeBookings,
    completedBookingTripIds,
    bookedTripIds,
    refreshedPassengerTrip,
    activePassengerBooking,
    refetchMyBookings,
    availableDriverRequests,
    notificationsData,
    availableTripRequestsLoading: enabled && isDriver && (availableLoading || availableUninitialized),
    availableTripRequestsError,
    refetchAvailableTripRequests,
    activeTripRequest,
    activeRequestStatus,
  };
}
