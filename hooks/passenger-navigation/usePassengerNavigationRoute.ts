import {
  PassengerRouteInfo,
  decodePolyline,
  formatDistanceMeters,
  formatDurationSeconds,
} from '../../features/passenger-navigation/navigationModel';
import { TravelMode, useGetDirectionsMutation } from '@/store/api/googleMapsApi';
import { calculatePolylineDistanceMeters, trimPolylineFromCurrentPosition } from '@/utils/navigation/routeProgress';
import React, { useCallback, useEffect, useRef } from 'react';
import type { MapCoordinate } from '@/utils/tripCoordinates';

interface Params {
  isOnline: boolean;
  isScreenActive: boolean;
  routeOriginCoordinate: { latitude: number; longitude: number; } | null;
  activePassengerDestination: MapCoordinate | null;
  isMountedRef: React.RefObject<boolean>;
  isTripOngoing: boolean;
  driverLocation: { latitude: number; longitude: number; } | null;
  hasPassengerPickedUp: boolean;
  setRouteCoordinates: React.Dispatch<React.SetStateAction<{ latitude: number; longitude: number; }[]>>;
  setRouteInfo: React.Dispatch<React.SetStateAction<PassengerRouteInfo | null>>;
  routeFetchedRef: React.RefObject<boolean>;
  lastRouteFetchRef: React.RefObject<number>;
  beginRouteRequest: (key: string) => { attach: (request: { abort: () => void; }) => void; isCurrent: () => boolean; finish: () => void; } | null;
  passengerRouteSignature: string;
  setIsLoadingRoute: React.Dispatch<React.SetStateAction<boolean>>;
  getDirections: ReturnType<typeof useGetDirectionsMutation>[0];
  routeCoordinates: { latitude: number; longitude: number; }[];
}

export function usePassengerNavigationRoute({
  isOnline,
  isScreenActive,
  routeOriginCoordinate,
  activePassengerDestination,
  isMountedRef,
  isTripOngoing,
  driverLocation,
  hasPassengerPickedUp,
  setRouteCoordinates,
  setRouteInfo,
  routeFetchedRef,
  lastRouteFetchRef,
  beginRouteRequest,
  passengerRouteSignature,
  setIsLoadingRoute,
  getDirections,
  routeCoordinates,
}: Params) {
  const currentScope = useRef({ passengerRouteSignature, isOnline, isScreenActive });
  const displayedSignature = useRef<string | null>(null);
  const lastAttempt = useRef<{ signature: string; at: number } | null>(null);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestFetch = useRef<(() => Promise<void>) | null>(null);
  currentScope.current = { passengerRouteSignature, isOnline, isScreenActive };
  useEffect(() => () => {
    if (retryTimer.current !== null) clearTimeout(retryTimer.current);
    retryTimer.current = null;
  }, [passengerRouteSignature, isOnline, isScreenActive]);
  const fetchRoute = useCallback(async () => {
    if (!isOnline || !isScreenActive) return;
    if (currentScope.current.passengerRouteSignature !== passengerRouteSignature ||
        !currentScope.current.isOnline || !currentScope.current.isScreenActive) return;
    if (!routeOriginCoordinate || !activePassengerDestination || !isMountedRef.current) return;
    if (!hasPassengerPickedUp && (!isTripOngoing || !driverLocation)) return;

    const applyFallbackRoute = () => {
      displayedSignature.current = passengerRouteSignature;
      const fallbackRoute = [routeOriginCoordinate, activePassengerDestination];
      const fallbackDistanceMeters = calculatePolylineDistanceMeters(fallbackRoute);
      setRouteCoordinates(fallbackRoute);
      setRouteInfo({
        routeSignature: passengerRouteSignature,
        fetchedAt: Date.now(),
        distance: formatDistanceMeters(fallbackDistanceMeters) ?? '-',
        distanceMeters: fallbackDistanceMeters,
        duration: '-',
        durationSeconds: 0,
      });
      routeFetchedRef.current = true;
    };
    
    // Éviter les appels trop fréquents (minimum 30 s entre les appels)
    const now = Date.now();
    if (lastAttempt.current?.signature === passengerRouteSignature && now - lastAttempt.current.at < 30000) {
      // A stationary driver may emit no new coordinate after resume. Coalesce a
      // single deferred read rather than waiting forever or polling on each fix.
      if (retryTimer.current === null) retryTimer.current = setTimeout(() => {
        retryTimer.current = null;
        void latestFetch.current?.();
      }, Math.max(1, 30000 - (now - lastAttempt.current.at)));
      return;
    }
    if (retryTimer.current !== null) clearTimeout(retryTimer.current);
    retryTimer.current = null;
    const requestGuard = beginRouteRequest(passengerRouteSignature);
    if (!requestGuard) return;
    const isCurrent = () => isMountedRef.current && requestGuard.isCurrent() &&
      currentScope.current.passengerRouteSignature === passengerRouteSignature &&
      currentScope.current.isOnline && currentScope.current.isScreenActive;
    lastRouteFetchRef.current = now;
    lastAttempt.current = { signature: passengerRouteSignature, at: now };
    // A previous leg is never a valid fallback for a newly selected destination.
    if (routeCoordinates.length >= 2 && displayedSignature.current !== passengerRouteSignature) applyFallbackRoute();
    
    setIsLoadingRoute(true);
    
    try {
      const origin = { lat: routeOriginCoordinate.latitude, lng: routeOriginCoordinate.longitude };
      const destination = {
        lat: activePassengerDestination.latitude,
        lng: activePassengerDestination.longitude,
      };
      
      const request = getDirections({
        origin,
        destination,
        mode: TravelMode.DRIVING,
      });
      requestGuard.attach(request);
      const response = await request.unwrap();
      if (!isCurrent()) return;
      
      if (response.routes && response.routes.length > 0) {
        const route = response.routes[0];
        
        // Decoder la polyline
        if (route.overviewPolyline) {
          const decoded = decodePolyline(route.overviewPolyline);
          const routeCheck =
            decoded.length > 1
              ? trimPolylineFromCurrentPosition(
                  routeOriginCoordinate,
                  decoded,
                  activePassengerDestination,
                )
              : null;
          if (routeCheck?.isRouteUsable && decoded.length > 1) {
            setRouteCoordinates(decoded);
          } else {
            applyFallbackRoute();
            return;
          }
        } else {
          applyFallbackRoute();
          return;
        }
        
        // Calculer les infos de route
        if (route.legs && route.legs.length > 0) {
          const totalDistance = route.legs.reduce((acc, leg) => acc + leg.distance, 0);
          const totalDuration = route.legs.reduce((acc, leg) => acc + leg.duration, 0);
          if (!Number.isFinite(totalDistance) || totalDistance <= 0 ||
              !Number.isFinite(totalDuration) || totalDuration <= 0) {
            applyFallbackRoute();
            return;
          }
          
          setRouteInfo({
            routeSignature: passengerRouteSignature,
            fetchedAt: Date.now(),
            distance: formatDistanceMeters(totalDistance) ?? '-',
            distanceMeters: totalDistance,
            duration: formatDurationSeconds(totalDuration),
            durationSeconds: totalDuration,
          });
        } else {
          applyFallbackRoute();
          return;
        }
        
        displayedSignature.current = passengerRouteSignature;
        routeFetchedRef.current = true;
      } else {
        applyFallbackRoute();
      }
    } catch (error: any) {
      if (!isCurrent()) return;
      console.warn(
        '[PassengerNavigation] Route detaillee indisponible, utilisation du trace direct:',
        error?.data?.message || error?.message || 'Erreur inconnue',
      );
      if (routeCoordinates.length < 2 || displayedSignature.current !== passengerRouteSignature) {
        applyFallbackRoute();
      }
    } finally {
      if (isMountedRef.current && requestGuard.isCurrent()) {
        setIsLoadingRoute(false);
      }
      requestGuard.finish();
    }
  }, [
    activePassengerDestination,
    beginRouteRequest,
    driverLocation,
    getDirections,
    hasPassengerPickedUp,
    isTripOngoing,
    isOnline,
    isScreenActive,
    isMountedRef,
    lastRouteFetchRef,
    passengerRouteSignature,
    routeFetchedRef,
    routeCoordinates.length,
    routeOriginCoordinate,
    setIsLoadingRoute,
    setRouteCoordinates,
    setRouteInfo,
  ]);
  latestFetch.current = fetchRoute;

  return {
    fetchRoute,
  };
}
