import type { LatLng } from './requestFormModel';

type RouteValidation = {
  hasDepartureAddress: boolean;
  hasArrivalAddress: boolean;
  departureLocation: LatLng | null;
  arrivalLocation: LatLng | null;
  hasChosenDepartureTime: boolean;
  departureWindow: { min: Date; max: Date };
  validateReferences: () => boolean;
  focusAddress: (target: 'departure' | 'arrival') => void;
  warn: (title: string, message: string) => void;
};

/** Preflight only: preserve error priority and focus without sending or changing a request. */
export function validateRequestRoute({
  hasDepartureAddress, hasArrivalAddress, departureLocation, arrivalLocation,
  hasChosenDepartureTime, departureWindow, validateReferences, focusAddress, warn,
}: RouteValidation): boolean {
  if (!hasDepartureAddress) {
    focusAddress('departure');
    warn('Départ requis', 'Indiquez une adresse de départ ou choisissez un point sur la carte.');
    return false;
  }
  if (!hasArrivalAddress) {
    focusAddress('arrival');
    warn('Destination requise', 'Indiquez une adresse d’arrivée ou choisissez un point sur la carte.');
    return false;
  }
  if (!validateReferences()) return false;
  if (departureLocation && arrivalLocation && departureLocation.latitude === arrivalLocation.latitude &&
      departureLocation.longitude === arrivalLocation.longitude) {
    warn('Trajet incomplet', 'Choisissez deux lieux différents pour le départ et la destination.');
    return false;
  }
  if (!hasChosenDepartureTime) {
    warn('Départ souhaité', 'Choisissez votre date et votre heure de départ.');
    return false;
  }
  if (!Number.isFinite(departureWindow.min.getTime()) || !Number.isFinite(departureWindow.max.getTime()) ||
      departureWindow.min.getTime() >= departureWindow.max.getTime() || departureWindow.min.getTime() <= Date.now()) {
    warn('Heure invalide', 'Choisissez une heure de départ à venir.');
    return false;
  }
  return true;
}
