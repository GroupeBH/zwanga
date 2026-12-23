import { isRequestUnassigned, isTripRequestWithinAcceptanceWindow } from '@/features/trip-request/requestExpiration';
import { getRequestDepartureDistance } from '@/features/trip-request/requestPriority';
import type { TripRequest } from '@/types';
import { normalizeTripMapCoordinate, type MapCoordinate } from '@/utils/tripCoordinates';

export type DemandPassenger = { request: TripRequest; coordinate: MapCoordinate; distanceMeters: number | null };

/**
 * Orders this driver may answer, ready for the map. The server already limits them to the 5 km reception radius;
 * a cached order that expired, was taken or has no pickup point is not shown.
 */
export function demandPassengers(requests: readonly TripRequest[], userId: string | undefined,
  position: MapCoordinate | null): DemandPassenger[] {
  const passengers: DemandPassenger[] = [];
  for (const request of requests) {
    if (!request?.id || request.passengerId === userId || request.departure?.hasCoordinates === false ||
      !isRequestUnassigned(request) || !isTripRequestWithinAcceptanceWindow(request)) continue;
    const coordinate = normalizeTripMapCoordinate(request.departure?.lat, request.departure?.lng);
    if (coordinate) passengers.push({ request, coordinate, distanceMeters: getRequestDepartureDistance(request, position) });
  }
  return passengers.sort((a, b) => (a.distanceMeters ?? Infinity) - (b.distanceMeters ?? Infinity));
}
