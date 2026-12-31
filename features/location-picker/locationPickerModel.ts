import { readableLocation, UNKNOWN_LOCATION_ADDRESS } from '@/utils/readableLocation';
import { findClosestPointOnRoute } from '@/utils/routes/routeGeometry';
import { MAX_DECODED_ROUTE_POINTS } from '@/utils/routes/safePolyline';

export type PickerCoordinate = { latitude: number; longitude: number };
export type MapLocationSelection = PickerCoordinate & {
  title: string; address: string;
  placeTypes?: string[];
  addressComponents?: { longName: string; types: string[] }[];
};
export const DEFAULT_PICKER_LOCATION: MapLocationSelection = {
  title: 'Kinshasa', address: 'Kinshasa, RDC', latitude: -4.441931, longitude: 15.266293,
};

export function getPickerCoordinate(latitude: number, longitude: number): PickerCoordinate | null {
  const inBounds = (lat: number, lng: number) => Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= -13.5 && lat <= 5.4 && lng >= 12 && lng <= 31.3;
  if (inBounds(latitude, longitude)) return { latitude, longitude };
  // Preserve support for historical places whose lat/lng were stored in reverse order.
  if (inBounds(longitude, latitude)) return { latitude: longitude, longitude: latitude };
  return null;
}

export const samePickerPoint = (a: PickerCoordinate, b: PickerCoordinate) =>
  Math.abs(a.latitude - b.latitude) < 0.0001 && Math.abs(a.longitude - b.longitude) < 0.0001;

// A deliberate drag can be just a few metres. Only discard sub-metre camera noise.
export const sameMapCenter = (a: PickerCoordinate, b: PickerCoordinate) =>
  Math.abs(a.latitude - b.latitude) < 0.000001 && Math.abs(a.longitude - b.longitude) < 0.000001;

export function pointSelection(point: PickerCoordinate, title = 'Point sélectionné'): MapLocationSelection {
  return { ...point, title, address: UNKNOWN_LOCATION_ADDRESS };
}

export function readableSelection(value: MapLocationSelection): MapLocationSelection {
  return { ...value, ...readableLocation({ name: value.title, formattedAddress: value.address }) };
}

export function pickerRoute(points: PickerCoordinate[] = [], pickup = false): PickerCoordinate[] {
  if (pickup && points.length > MAX_DECODED_ROUTE_POINTS) return [];
  const valid = points.map(p => p && getPickerCoordinate(p.latitude, p.longitude))
    .filter((point): point is PickerCoordinate => !!point);
  // Removing a bad vertex could invent a shortcut between two unrelated streets.
  return pickup && valid.length !== points.length ? [] : valid;
}

/** Suggest a meeting point only on opening. Explicit taps, GPS and searches keep their own coordinates. */
export function suggestPickup(initial: MapLocationSelection | null | undefined, route: PickerCoordinate[]) {
  if (route.length < 2) return null;
  const origin = initial && getPickerCoordinate(initial.latitude, initial.longitude);
  if (!origin) return pointSelection(route[0], 'Départ du trajet');
  const nearest = findClosestPointOnRoute(origin, route);
  if (!nearest) return null;
  // A saved place already on the road retains its address and landmark metadata.
  if (nearest.distance < 0.00001 && initial.address && initial.address !== UNKNOWN_LOCATION_ADDRESS &&
      !/^-?\d+\.\d+,\s*-?\d+\.\d+$/.test(initial.address)) return null;
  return pointSelection(nearest.closestPoint);
}

export function initialPickerSelection(initial: MapLocationSelection | null | undefined,
  normalize: (point: PickerCoordinate) => PickerCoordinate | null) {
  const source = initial ?? DEFAULT_PICKER_LOCATION;
  const point = normalize(source) ?? normalize(DEFAULT_PICKER_LOCATION)!;
  const sourcePoint = getPickerCoordinate(source.latitude, source.longitude);
  return sourcePoint && samePickerPoint(point, sourcePoint) ? readableSelection({ ...source, ...point }) : pointSelection(point);
}

/** Only the rendered line is sampled. Snapping always uses the complete validated route. */
export function pickerDisplayRoute(route: PickerCoordinate[], limit = 400, preserveGeometry = false): PickerCoordinate[] {
  // Booking uses detailed, already bounded geometry: sampling could cut across bends by >100 m.
  if (preserveGeometry) return route.length <= MAX_DECODED_ROUTE_POINTS ? route : [];
  if (route.length <= limit) return route;
  return Array.from({ length: limit }, (_, index) => route[Math.round(index * (route.length - 1) / (limit - 1))]);
}
