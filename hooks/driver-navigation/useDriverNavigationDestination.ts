import { useDriverNavigationBookings } from './useDriverNavigationBookings';
import { useDriverNavigationRefs } from './useDriverNavigationRefs';
import { useDriverNavigationData } from './useDriverNavigationData';
import { useDriverNavigationMapState } from './useDriverNavigationMapState';
import {
  hasBookingPickupCompleted,
  hasBookingDropoffCompleted,
  possibleSharedMovement,
} from '../../features/driver-navigation/navigationBooking';
import { isCoordinateAllowedForNavigationRoute } from '../../features/driver-navigation/navigationMap';
import {
  RouteCoordinate,
  PickupBypassConfirmation,
  PICKUP_BYPASS_OBSERVED_DISTANCE_METERS,
  PICKUP_BYPASS_MIN_AHEAD_METERS,
  PICKUP_BYPASS_MIN_DISTANCE_METERS,
  PICKUP_BYPASS_BEHIND_HEADING_DEGREES,
} from '../../features/driver-navigation/navigationModel';
import { normalizeTripMapCoordinate } from '@/utils/tripCoordinates';
import { signedStopDistance, type DriverStopRoute } from '@/features/driver-navigation/driverStopPlan';
import {
  ROUTE_DEVIATION_THRESHOLD_METERS,
  calculateBearingDegrees,
  calculateDistanceMeters,
  normalizeHeadingDelta,
  resolveActiveDestination,
} from '@/utils/navigation/routeProgress';
import { useMemo } from 'react';

interface Params {
  stopRoute?: DriverStopRoute;
  refs: ReturnType<typeof useDriverNavigationRefs>;
  mapState: ReturnType<typeof useDriverNavigationMapState>;
  passengers: ReturnType<typeof useDriverNavigationBookings>;
  data: ReturnType<typeof useDriverNavigationData>;
}

export function useDriverNavigationDestination({
  stopRoute,
  refs,
  mapState,
  passengers,
  data,
}: Params) {
  refs.stepsRef.current = mapState.steps;
  refs.currentStepIndexRef.current = mapState.currentStepIndex;
  refs.waypointsRef.current = mapState.waypoints;
  refs.currentWaypointIndexRef.current = mapState.currentWaypointIndex;
  refs.waypointModalVisibleRef.current = mapState.waypointModalVisible;
  refs.routeCoordinatesRef.current = mapState.routeCoordinates;
  mapState.pickupNoticeRef.current = mapState.pickupNotice;
  mapState.pickupBypassConfirmationRef.current = mapState.pickupBypassConfirmation;
  mapState.tripEndNoticeRef.current = mapState.tripEndNotice;
  refs.bookingsRef.current = passengers.visibleBookings;
  refs.skippedPickupBookingIdsRef.current = mapState.skippedPickupBookingIds;

  // Route, voice and manual controls must agree on the same passenger.
  const waypoint = mapState.waypoints[mapState.currentWaypointIndex];
  const activeNavigationDestination = useMemo(() => {
    if (!waypoint || (!waypoint.driverStep && mapState.skippedPickupBookingIds.has(waypoint.booking.id) &&
      !hasBookingPickupCompleted(waypoint.booking))) {
      return resolveActiveDestination([], data.tripArrivalCoordinate);
    }
    const coordinate = normalizeTripMapCoordinate(waypoint.location.lat, waypoint.location.lng);
    if (!isCoordinateAllowedForNavigationRoute(coordinate, data.isKinshasaNavigationTrip)) {
      if (data.isKinshasaNavigationTrip && coordinate) {
        console.warn('[DriverNavigation] Waypoint hors Kinshasa ignoré pour le tracé:', {
          waypointId: waypoint.id, type: waypoint.type,
        });
      }
      return resolveActiveDestination([], data.tripArrivalCoordinate);
    }
    return resolveActiveDestination([{
      id: waypoint.id, kind: waypoint.type, completed: waypoint.completed, coordinate,
    }], data.tripArrivalCoordinate);
  }, [
    data.isKinshasaNavigationTrip,
    mapState.skippedPickupBookingIds,
    data.tripArrivalCoordinate,
    waypoint,
  ]);
  const activeRouteDestination = activeNavigationDestination?.coordinate ?? null;
  refs.routeAnalysisScopeRef.current = `${data.tripId}:${activeNavigationDestination?.id ?? ''}`;

  refs.evaluatePickupBypassRef.current = (
    driverCoordinate: RouteCoordinate,
    gpsHeadingDegrees: number | null,
  ) => {
    if (mapState.pickupBypassConfirmationRef.current) {
      return;
    }

    const route = refs.routeCoordinatesRef.current;
    const activeDestinationId = activeNavigationDestination?.id ?? null;

    for (const waypoint of refs.waypointsRef.current) {
      const booking = waypoint.booking;
      if (
        waypoint.type !== 'pickup' ||
        waypoint.id !== activeDestinationId ||
        waypoint.completed ||
        waypoint.driverRecorded ||
        hasBookingPickupCompleted(booking) ||
        hasBookingDropoffCompleted(booking) ||
        refs.skippedPickupBookingIdsRef.current.has(booking.id) ||
        refs.presentedPickupBypassBookingIdsRef.current.has(booking.id)
      ) {
        continue;
      }

      const pickupCoordinate = normalizeTripMapCoordinate(
        waypoint.location.lat,
        waypoint.location.lng,
      );
      if (!pickupCoordinate) {
        continue;
      }

      // On a bend the pickup may appear behind the vehicle while still ahead by road.
      const shared = stopRoute !== undefined || Boolean(waypoint.driverStep);
      const remaining = shared ? signedStopDistance(stopRoute, waypoint.id, driverCoordinate) : null;
      if (shared && remaining === null) continue;
      const distanceToPickupMeters = remaining !== null
        ? Math.abs(remaining) : calculateDistanceMeters(driverCoordinate, pickupCoordinate);
      const previousClosestDistance =
        refs.pickupClosestDistanceMetersRef.current.get(booking.id) ??
        Number.POSITIVE_INFINITY;
      const closestDistance = Math.min(
        previousClosestDistance,
        distanceToPickupMeters,
      );
      refs.pickupClosestDistanceMetersRef.current.set(booking.id, closestDistance);

      if (
        closestDistance > PICKUP_BYPASS_OBSERVED_DISTANCE_METERS ||
        distanceToPickupMeters < PICKUP_BYPASS_MIN_DISTANCE_METERS
      ) {
        continue;
      }

      let hasPassedPickupOnRoute = false;
      let isPickupBehindDriver = false;
      if (remaining !== null) {
        hasPassedPickupOnRoute = remaining <= -PICKUP_BYPASS_MIN_AHEAD_METERS;
      } else {
        const context = refs.routeAnalysisScopeRef.current;
        const driverProgress = refs.routeAnalysis.analyze(route, driverCoordinate, context)?.progress;
        const pickupProgress = refs.routeAnalysis.analyze(route, pickupCoordinate, context)?.progress;
        hasPassedPickupOnRoute = Boolean(driverProgress && pickupProgress &&
          pickupProgress.closestPoint.distanceMeters <= ROUTE_DEVIATION_THRESHOLD_METERS * 2 &&
          driverProgress.distanceFromStartMeters - pickupProgress.distanceFromStartMeters >= PICKUP_BYPASS_MIN_AHEAD_METERS);
        const pickupBearing = calculateBearingDegrees(driverCoordinate, pickupCoordinate);
        isPickupBehindDriver = typeof gpsHeadingDegrees === 'number' && Number.isFinite(gpsHeadingDegrees) &&
          normalizeHeadingDelta(gpsHeadingDegrees, pickupBearing) >= PICKUP_BYPASS_BEHIND_HEADING_DEGREES;
      }

      if (!hasPassedPickupOnRoute && !isPickupBehindDriver) {
        continue;
      }
      if (possibleSharedMovement(booking, mapState.livePassengerLocations?.[booking.id], driverCoordinate)) continue;

      const nextConfirmation: PickupBypassConfirmation = {
        waypoint,
        distanceMeters: Math.round(distanceToPickupMeters),
        closestDistanceMeters: Math.round(closestDistance),
        hasPassedPickupOnRoute,
        isPickupBehindDriver,
        detectedAt: new Date().toISOString(),
      };

      refs.presentedPickupBypassBookingIdsRef.current.add(booking.id);
      mapState.pickupBypassConfirmationRef.current = nextConfirmation;
      mapState.setPickupBypassConfirmation(nextConfirmation);

      console.warn('[DriverNavigation] Pickup depasse sans embarquement, arbitrage conducteur requis:', {
        bookingId: booking.id,
        passengerName: waypoint.passenger.name,
        distanceToPickupMeters: nextConfirmation.distanceMeters,
        closestDistanceMeters: nextConfirmation.closestDistanceMeters,
        hasPassedPickupOnRoute,
        isPickupBehindDriver,
      });

      passengers.setPickupSkipped(booking.id, true);

      const currentNotice = mapState.pickupNoticeRef.current;
      if (currentNotice?.waypoint.booking.id === booking.id) {
        mapState.pickupNoticeRef.current = null;
        mapState.setPickupNotice(null);
        mapState.setPickupNoticeCountdown(null);
      }

      refs.routeFetchedRef.current = false;
      refs.routeSignatureRef.current = '';
      refs.offRouteSampleCountRef.current = 0;
      refs.lastOffRouteRerouteAtRef.current = 0;
      break;
    }
  };

  return {
    activeNavigationDestination,
    activeRouteDestination,
  };
}
