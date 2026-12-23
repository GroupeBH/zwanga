import { useDriverNavigationBookings } from './useDriverNavigationBookings';
import { useDriverNavigationRefs } from './useDriverNavigationRefs';
import { useDriverNavigationData } from './useDriverNavigationData';
import { useDriverNavigationMapState } from './useDriverNavigationMapState';
import {
  hasBookingPickupCompleted,
  hasBookingDropoffCompleted,
  getBookingPickupLabel,
  getBookingDropoffLabel,
  getBookingDropoffCoordinate,
  possibleSharedMovement,
} from '../../features/driver-navigation/navigationBooking';
import { isCoordinateAllowedForNavigationRoute } from '../../features/driver-navigation/navigationMap';
import { Waypoint } from '../../features/driver-navigation/navigationModel';
import { normalizeTripMapCoordinate } from '@/utils/tripCoordinates';
import { driverStopPlan, nearestDriverStop } from '@/features/driver-navigation/driverStopPlan';
import { useDriverStopRoute } from './useDriverStopRoute';
import { rideRecoveryApi } from '@/store/api/rideRecoveryApi';
import { useAppSelector } from '@/store/hooks';
import { useEffect, useMemo } from 'react';

interface Params {
  passengers: ReturnType<typeof useDriverNavigationBookings>;
  data: ReturnType<typeof useDriverNavigationData>;
  refs: ReturnType<typeof useDriverNavigationRefs>;
  mapState: ReturnType<typeof useDriverNavigationMapState>;
}

export function useDriverBookingProgressSync({
  passengers,
  data,
  refs,
  mapState,
}: Params) {
  const activeWaypoint = mapState.activeWaypoint;
  const entries = useAppSelector(state => state.rideRecovery.userId === data.driverId ? state.rideRecovery.entries : undefined);
  // Read the same data as the confirmation control without adding a network subscription.
  const { currentData: snapshots } = rideRecoveryApi.endpoints.getRideDeclarations.useQueryState(
    { tripId: data.tripId }, { skip: !data.isTripOngoing || !data.driverId || !data.tripId },
  );
  const basePoints = useMemo(() => {
    if (!passengers.visibleBookings || !data.trip || data.trip.id !== data.tripId) return [];

    // Vérifier que les coordonnées du trip sont valides
    const hasDeparture = Boolean(data.tripDepartureCoordinate);
    const hasArrival = Boolean(data.tripArrivalCoordinate);
    
    if (!hasDeparture || !hasArrival) {
      if (__DEV__) {
        console.log('Coordonnées du trajet invalides');
      }
      return [];
    }

    const acceptedBookings = passengers.visibleBookings.filter(b => b.tripId === data.tripId && b.status === 'accepted');
    const waypointsList: Waypoint[] = [];

    acceptedBookings.forEach((booking) => {
      try {
        // Utiliser le point de récupération choisi pendant la réservation.
        const passengerPickupCoordinate = normalizeTripMapCoordinate(
          booking.passengerOriginCoordinates?.latitude,
          booking.passengerOriginCoordinates?.longitude,
        );
        const safePassengerPickupCoordinate = isCoordinateAllowedForNavigationRoute(
          passengerPickupCoordinate,
          data.isKinshasaNavigationTrip,
        )
          ? passengerPickupCoordinate
          : null;
        if (data.isKinshasaNavigationTrip && passengerPickupCoordinate && !safePassengerPickupCoordinate) {
          console.warn('[DriverNavigation] Pickup waypoint passager hors Kinshasa ignore:', {
            bookingId: booking.id,
            coordinate: passengerPickupCoordinate,
            origin: booking.passengerOrigin,
          });
        }
        const pickupLocation = {
          lat: safePassengerPickupCoordinate?.latitude ?? data.tripDepartureCoordinate!.latitude,
          lng: safePassengerPickupCoordinate?.longitude ?? data.tripDepartureCoordinate!.longitude,
        };
        const pickupAddress = getBookingPickupLabel(booking, data.trip);
        waypointsList.push({
          id: `pickup-${booking.id}`,
          type: 'pickup',
          location: pickupLocation,
          address: pickupAddress,
          passenger: {
            id: booking.passengerId,
            name: booking.guestPassenger?.name || booking.passengerName || 'Passager',
            phone: booking.isGuestRide ? booking.guestPassenger?.phone : booking.passengerPhone,
          },
          booking,
          completed: hasBookingPickupCompleted(booking),
        });

        // Point d'arrivée du passager (destination personnalisée ou arrivée du trip)
        const passengerDestinationCoordinate = getBookingDropoffCoordinate(
          booking,
          data.tripArrivalCoordinate,
        );
        let dropoffLocation = {
          lat: passengerDestinationCoordinate?.latitude ?? data.tripArrivalCoordinate!.latitude,
          lng: passengerDestinationCoordinate?.longitude ?? data.tripArrivalCoordinate!.longitude,
        };
        const safePassengerDestinationCoordinate = isCoordinateAllowedForNavigationRoute(
          passengerDestinationCoordinate,
          data.isKinshasaNavigationTrip,
        )
          ? passengerDestinationCoordinate
          : null;
        if (
          data.isKinshasaNavigationTrip &&
          passengerDestinationCoordinate &&
          !safePassengerDestinationCoordinate
        ) {
          console.warn('[DriverNavigation] Dropoff waypoint passager hors Kinshasa ignore:', {
            bookingId: booking.id,
            coordinate: passengerDestinationCoordinate,
            destination: booking.passengerDestination,
          });
        }

        if (safePassengerDestinationCoordinate) {
          dropoffLocation = { 
            lat: safePassengerDestinationCoordinate.latitude,
            lng: safePassengerDestinationCoordinate.longitude,
          };
        } else {
          dropoffLocation = {
            lat: data.tripArrivalCoordinate!.latitude,
            lng: data.tripArrivalCoordinate!.longitude,
          };
        }
        const dropoffAddress = getBookingDropoffLabel(booking, data.trip);
        waypointsList.push({
          id: `dropoff-${booking.id}`,
          type: 'dropoff',
          location: dropoffLocation,
          address: dropoffAddress,
          passenger: {
            id: booking.passengerId,
            name: booking.guestPassenger?.name || booking.passengerName || 'Passager',
            phone: booking.isGuestRide ? booking.guestPassenger?.phone : booking.passengerPhone,
          },
          booking,
          completed: hasBookingDropoffCompleted(booking),
        });
      } catch (error) {
        if (__DEV__) {
          console.log('Erreur création waypoint pour booking:', booking.id, error);
        }
      }
    });

    if (__DEV__) {
      console.log('[DriverNavigation] navigation waypoints', {
        tripId: data.tripId,
        isKinshasaNavigationTrip: data.isKinshasaNavigationTrip,
        count: waypointsList.length,
        waypoints: waypointsList.map((waypoint) => ({
          id: waypoint.id,
          type: waypoint.type,
          completed: waypoint.completed,
          bookingId: waypoint.booking.id,
          coordinate: waypoint.location,
        })),
      });
    }

    return waypointsList;
  }, [
    data.isKinshasaNavigationTrip,
    data.trip,
    data.tripArrivalCoordinate,
    data.tripDepartureCoordinate,
    data.tripId,
    passengers.visibleBookings,
  ]);

  const plan = useMemo(() => data.isTripOngoing && data.driverId && passengers.visibleBookings
    ? driverStopPlan({ tripId: data.tripId, driverId: data.driverId, bookings: passengers.visibleBookings,
      waypoints: basePoints, skipped: mapState.skippedPickupBookingIds, snapshots, entries: entries ?? [] })
    : null, [basePoints, data.driverId, data.isTripOngoing, data.tripId, entries, mapState.skippedPickupBookingIds,
    passengers.visibleBookings, snapshots]);
  const stopRoute = useDriverStopRoute(data, basePoints, Boolean(plan?.candidates.length), mapState.currentLocation);
  const previous = mapState.waypoints[mapState.currentWaypointIndex];
  const choice = plan && nearestDriverStop(plan, mapState.currentLocation, previous, stopRoute);
  const ranked = choice?.ranked ?? false;
  const next = choice?.index ?? basePoints.findIndex(point => !point.completed &&
      (!mapState.skippedPickupBookingIds.has(point.booking.id) || hasBookingPickupCompleted(point.booking)));
  const index = next === -1 ? basePoints.length : next;
  // Keep the waypoint array stable between fixes when only the distance changed.
  const missedKey = choice?.missed?.filter(i => {
    const point = plan!.points[i];
    return point.type !== 'pickup' || !mapState.currentLocation ||
      !possibleSharedMovement(point.booking, mapState.livePassengerLocations?.[point.booking.id], mapState.currentLocation.coords);
  }).join(',') ?? '';
  const groupKey = choice?.together && choice.together.length > 1 ? choice.together.join(',') : '';
  const points = useMemo(() => {
    if (!plan?.points[index]) return plan?.points ?? basePoints;
    const missed = new Set(missedKey ? missedKey.split(',').map(Number) : []);
    const together = new Set(groupKey ? groupKey.split(',').map(Number) : []);
    return plan.points.map((point, i): Waypoint => {
      const stopStatus = missed.has(i) ? 'missed' : together.size > 1 && together.has(i) ? 'together' : undefined;
      if (i === index) return { ...point, stopStatus, driverStep: { ...plan.step, ranked } };
      return stopStatus ? { ...point, stopStatus } : point;
    });
  }, [basePoints, index, plan, ranked, missedKey, groupKey]);
  const { setWaypoints, setCurrentWaypointIndex, setSkippedPickupBookingIds, pickupNoticeRef,
    setPickupNotice, setPickupNoticeCountdown, pickupBypassConfirmationRef, setPickupBypassConfirmation,
    setPickupBypassAction, setWaypointModalVisible, setActiveWaypoint } = mapState;
  const { waypointsRef, currentWaypointIndexRef, skippedPickupBookingIdsRef, pickupClosestDistanceMetersRef,
    presentedPickupBypassBookingIdsRef, waypointModalVisibleRef } = refs;
  useEffect(() => {
    waypointsRef.current = points;
    currentWaypointIndexRef.current = index;
    setWaypoints(points);
    setCurrentWaypointIndex(index);
  }, [points, index, setWaypoints, setCurrentWaypointIndex, waypointsRef, currentWaypointIndexRef]);

  useEffect(() => {
    if (!passengers.visibleBookings) {
      return;
    }

    const activeSkippedIds = new Set(
      passengers.visibleBookings
        .filter(
          (booking) =>
            booking.status === 'accepted' &&
            !hasBookingPickupCompleted(booking) &&
            !hasBookingDropoffCompleted(booking),
        )
        .map((booking) => booking.id),
    );

    setSkippedPickupBookingIds((current) => {
      const next = new Set(
        Array.from(current).filter((bookingId) =>
          activeSkippedIds.has(bookingId),
        ),
      );

      if (
        next.size === current.size &&
        Array.from(current).every((bookingId) => next.has(bookingId))
      ) {
        return current;
      }

      skippedPickupBookingIdsRef.current = next;
      return next;
    });

    const bookingIds = new Set(passengers.visibleBookings.map((booking) => booking.id));
    Array.from(pickupClosestDistanceMetersRef.current.keys()).forEach(
      (bookingId) => {
        if (!bookingIds.has(bookingId)) {
          pickupClosestDistanceMetersRef.current.delete(bookingId);
        }
      },
    );
    Array.from(presentedPickupBypassBookingIdsRef.current).forEach((bookingId) => {
      if (!bookingIds.has(bookingId)) {
        presentedPickupBypassBookingIdsRef.current.delete(bookingId);
      }
    });
  }, [passengers.visibleBookings, pickupClosestDistanceMetersRef, presentedPickupBypassBookingIdsRef,
    setSkippedPickupBookingIds, skippedPickupBookingIdsRef]);

  useEffect(() => {
    const currentNotice = pickupNoticeRef.current;
    if (currentNotice) {
      const latestBooking = passengers.visibleBookings?.find(
        (booking) => booking.id === currentNotice.waypoint.booking.id,
      );

      if (
        !latestBooking ||
        hasBookingPickupCompleted(latestBooking) ||
        hasBookingDropoffCompleted(latestBooking)
      ) {
        pickupNoticeRef.current = null;
        setPickupNotice(null);
        setPickupNoticeCountdown(null);
      }
    }

    const currentBypassConfirmation = pickupBypassConfirmationRef.current;
    if (currentBypassConfirmation) {
      const latestBooking = passengers.visibleBookings?.find(
        (booking) => booking.id === currentBypassConfirmation.waypoint.booking.id,
      );

      if (
        !latestBooking ||
        latestBooking.status !== 'accepted' ||
        hasBookingPickupCompleted(latestBooking) ||
        hasBookingDropoffCompleted(latestBooking)
      ) {
        pickupBypassConfirmationRef.current = null;
        setPickupBypassConfirmation(null);
        setPickupBypassAction(null);
      }
    }

    if (activeWaypoint) {
      const latestBooking = passengers.visibleBookings?.find(
        (booking) => booking.id === activeWaypoint.booking.id,
      );
      const isCompleted =
        activeWaypoint.type === 'pickup'
          ? hasBookingPickupCompleted(latestBooking)
          : hasBookingDropoffCompleted(latestBooking);

      if (!latestBooking || isCompleted) {
        waypointModalVisibleRef.current = false;
        setWaypointModalVisible(false);
        setActiveWaypoint(null);
      }
    }
  }, [activeWaypoint, passengers.visibleBookings, pickupBypassConfirmationRef, pickupNoticeRef,
    setActiveWaypoint, setPickupBypassAction, setPickupBypassConfirmation, setPickupNotice,
    setPickupNoticeCountdown, setWaypointModalVisible, waypointModalVisibleRef]);
  // Undefined means ordinary navigation. Null means the shared road is not available yet.
  return plan?.candidates.length ? stopRoute : undefined;
}
