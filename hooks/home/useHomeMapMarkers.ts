import { useCallback, useEffect, useMemo } from 'react';
import { recordHomeMapDiagnostic } from '@/services/diagnostics';
import type { Trip, TripRequest } from '@/types';
import { buildHomeMapMarkers, homeMapMarkerSummary, type HomeMapMarker } from '@/features/home/homeMapMarkers';

const NO_MARKERS: HomeMapMarker[] = [];

/** Map pins reuse lists Home already loaded: no extra query, socket or location read.
 * Hidden during an ongoing trip so the map keeps its single purpose. */
export function useHomeMapMarkers({ enabled = true, shouldRenderHomeMap, isDriver, latestTrips, availableDriverRequests, hiddenHomePriorities,
  openTripDetail, openTripRequestDetail, openMapDriverProfile }: {
  enabled?: boolean;
  shouldRenderHomeMap: boolean;
  isDriver: boolean;
  latestTrips?: Trip[];
  availableDriverRequests?: TripRequest[];
  hiddenHomePriorities?: Record<string, boolean>;
  openTripDetail?: (tripId: string) => void;
  openTripRequestDetail?: (requestId: string) => void;
  openMapDriverProfile?: (driverId: string, tripId: string) => void;
}) {
  const homeMapMarkers = useMemo(() => enabled ? buildHomeMapMarkers({
    isDriver, latestTrips: latestTrips ?? [], availableDriverRequests: availableDriverRequests ?? [], hiddenHomePriorities,
  }) : NO_MARKERS, [availableDriverRequests, enabled, hiddenHomePriorities, isDriver, latestTrips]);
  const pinCount = homeMapMarkers.length;
  useEffect(() => {
    if (shouldRenderHomeMap && enabled) recordHomeMapDiagnostic(isDriver, pinCount);
  }, [shouldRenderHomeMap, enabled, isDriver, pinCount]);
  const openHomeMapMarker = useCallback((marker: HomeMapMarker) => {
    if (marker.kind === 'trip' && marker.driverId && openMapDriverProfile) openMapDriverProfile(marker.driverId, marker.id);
    else if (marker.kind === 'trip') openTripDetail?.(marker.id); else openTripRequestDetail?.(marker.id);
  }, [openTripDetail, openTripRequestDetail, openMapDriverProfile]);
  return { homeMapMarkers, homeMapMarkerSummary: homeMapMarkerSummary(isDriver, homeMapMarkers.length), openHomeMapMarker };
}
