import type { MapLocationSelection } from '@/components/LocationPickerModal';
import {
  ELECTRONIC_PAYMENTS_ENABLED,
} from '@/constants/paymentFeatures';
import type { FavoriteLocation, TripPaymentMode } from '@/types';
import { normalizeTripMapCoordinate } from '@/utils/tripCoordinates';
import { sharedLocationLabel } from '@/utils/sharedLocationLabel';
import { boundedRoutePoints, routeBounds } from '@/utils/routes/safePolyline';
import type { Ionicons } from '@expo/vector-icons';
import { type Region } from 'react-native-maps';

/** Use the displayed total for every seat, never reconstruct a price from a vehicle estimate. */
export function requestSubmitLabel(form: {
  hasChosenDepartureTime: boolean;
  canSubmitRequestDetails: boolean;
  totalBudgetLabel: string;
  budgetValue: number;
  targetDriver?: { name: string } | null;
  traveller?: { draft?: { name: string } | null } | null;
}, fallback: string) {
  if (!form.hasChosenDepartureTime || !form.canSubmitRequestDetails || !(form.budgetValue > 0) || !form.totalBudgetLabel) return fallback;
  const action = form.targetDriver ? 'Envoyer à ce conducteur' : form.traveller?.draft ? 'Commander pour l’invité' : 'Commander';
  return action + ' · ' + form.totalBudgetLabel;
}

export type TimePreset = 'now' | 'soon' | 'later' | 'tomorrow' | 'custom';

export type PickerTarget = 'departure' | 'arrival';

export type RequestFormStep = 'route' | 'details';

export type LatLng = { latitude: number; longitude: number };

export const TIME_PRESETS: {
  id: TimePreset;
  label: string;
  caption: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
    { id: 'now', label: 'Maintenant', caption: 'Départ rapide', icon: 'flash' },
    { id: 'soon', label: 'Dans 30 min', caption: 'Encore un peu', icon: 'time' },
  ];

// The backend requires a non-empty departure window; do not offer an invalid "Exact" option.
export const FLEX_OPTIONS = [15, 30, 60, 120];
export const DEFAULT_REQUEST_FLEXIBILITY_MINUTES = 30;

export const MIN_REQUEST_SEATS = 1;

export const MIN_REQUEST_PRICE = 2500;

export const REQUEST_PRICE_STEP = 500;

export const TIME_PRESET_SYNC_INTERVAL_MS = 30000;

export const DEFAULT_REQUEST_REGION: Region = {
  latitude: -4.441931,
  longitude: 15.266293,
  latitudeDelta: 0.08,
  longitudeDelta: 0.08,
};

export const REQUEST_MAP_MARKER_ANCHOR = { x: 0.5, y: 0.86 };

export const POPULAR_PLACES = [
  { name: 'Gare Centrale', commune: 'Gombe' },
  { name: 'Marché Zando', commune: 'Kalamu' },
  { name: 'Rond-point Victoire', commune: 'Lingwala' },
  { name: 'UPN', commune: 'Lemba' },
  { name: 'Kintambo Magasin', commune: 'Kintambo' },
  { name: 'Bandal Tshibangu', commune: 'Bandalungwa' },
  { name: 'Mont-Ngafula', commune: 'Mont-Ngafula' },
  { name: 'Kasa-Vubu', commune: 'Kasa-Vubu' },
];

export const TRIP_PAYMENT_MODE_OPTIONS: {
  id: TripPaymentMode;
  label: string;
  description: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
    ...(ELECTRONIC_PAYMENTS_ENABLED
      ? [
        {
          id: 'electronic' as const,
          label: 'Électronique',
          description: 'Paiement sécurisé sur votre téléphone',
          icon: 'card-outline' as const,
        },
      ]
      : []),
    {
      id: 'cash',
      label: 'Cash',
      description: 'Réglez directement auprès du conducteur',
      icon: 'cash-outline',
    },
  ];

export function roundToStep(date: Date, step: number) {
  const next = new Date(date);
  next.setSeconds(0, 0);
  const remainder = next.getMinutes() % step;
  if (remainder) next.setMinutes(next.getMinutes() + (step - remainder));
  return next;
}

export function buildPresetWindow(preset: Exclude<TimePreset, 'custom'>) {
  const now = new Date();
  if (preset === 'now') return { min: roundToStep(new Date(now.getTime() + 5 * 60000), 5), flex: 40 };
  if (preset === 'soon') return { min: roundToStep(new Date(now.getTime() + 30 * 60000), 10), flex: 60 };
  if (preset === 'later') return { min: roundToStep(new Date(now.getTime() + 2 * 3600000), 15), flex: 90 };
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(7, 0, 0, 0);
  return { min: tomorrow, flex: 180 };
}

export function applyDatePart(date: Date, current: Date) {
  const next = new Date(current);
  next.setFullYear(date.getFullYear(), date.getMonth(), date.getDate());
  return next;
}

export function applyTimePart(date: Date, current: Date) {
  const next = new Date(current);
  next.setHours(date.getHours(), date.getMinutes(), 0, 0);
  return next;
}

export function formatDateLabel(date: Date) {
  return date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
}

export function formatRequestDayLabel(date: Date, now = new Date()) {
  if (date.toDateString() === now.toDateString()) return 'Aujourd’hui';
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (date.toDateString() === tomorrow.toDateString()) return 'Demain';
  return date.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short',
    ...(date.getFullYear() !== now.getFullYear() ? { year: 'numeric' as const } : {}) });
}

export function formatTimeLabel(date: Date) {
  return date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

export function favoriteIcon(type: FavoriteLocation['type']) {
  if (type === 'home') return 'home';
  if (type === 'work') return 'briefcase';
  return 'location';
}

export function getLocationText(selection: MapLocationSelection | null, manualAddress: string) {
  return sharedLocationLabel(selection, manualAddress) || (selection ? 'Point sélectionné' : '');
}

export function getLocationCoordinates(selection: MapLocationSelection | null): [number, number] | undefined {
  const coordinate = selection
    ? normalizeTripMapCoordinate(selection.latitude, selection.longitude)
    : null;
  if (!coordinate) {
    return undefined;
  }
  return [coordinate.longitude, coordinate.latitude];
}

export function parseNumberParam(value: unknown): number | undefined {
  const raw = Array.isArray(value) ? value[0] : value;

  if (typeof raw !== 'string' || raw.length === 0) {
    return undefined;
  }

  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function clampRequestSeats(value: number | undefined, capacity: number | null = null) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return MIN_REQUEST_SEATS;
  }

  return Math.min(capacity ?? Number.MAX_SAFE_INTEGER, Math.max(MIN_REQUEST_SEATS, Math.floor(value)));
}

export function clampRequestPrice(value: number | undefined) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return MIN_REQUEST_PRICE;
  }

  // Buttons already add/subtract REQUEST_PRICE_STEP. Re-quantizing here would
  // turn a 500 FC increment from a 11200 FC quote into only 300 FC.
  return Math.max(MIN_REQUEST_PRICE, Math.round(value));
}

/** A missing estimate must not block a valid user budget. Known seat limits still apply. */
export function getRequestBudgetState(
  maxPricePerSeat: string,
  hasEditedBudget: boolean,
  selectedVehicleOption?: { recommendedPricePerSeat: number | null; availableForRequestedSeats: boolean },
) {
  const recommendedPricePerSeat = selectedVehicleOption?.recommendedPricePerSeat ?? null;
  const parsedManualBudget = maxPricePerSeat.trim() ? Number.parseFloat(maxPricePerSeat) : undefined;
  const hasValidManualBudget = hasEditedBudget && parsedManualBudget !== undefined
    && Number.isFinite(parsedManualBudget) && parsedManualBudget > 0;
  const hasValidRecommendation = recommendedPricePerSeat !== null
    && Number.isFinite(recommendedPricePerSeat) && recommendedPricePerSeat > 0;
  const selectedVehicleOptionUnavailable = selectedVehicleOption?.availableForRequestedSeats === false;
  return {
    recommendedPricePerSeat,
    parsedManualBudget,
    selectedVehicleOptionUnavailable,
    canSubmitRequestDetails: !selectedVehicleOptionUnavailable
      && (hasEditedBudget ? hasValidManualBudget : hasValidRecommendation),
    // The displayed amount is also the price submitted on confirmation. Never
    // reuse a recommendation left in the draft for a different route/vehicle.
    budgetValue: hasEditedBudget
      ? hasValidManualBudget ? clampRequestPrice(parsedManualBudget) : 0
      : hasValidRecommendation ? Math.max(MIN_REQUEST_PRICE, Math.round(recommendedPricePerSeat)) : 0,
  };
}

export function formatCdfPrice(value: number) {
  return `${String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} FC`;
}

export function formatDistanceKm(distanceMeters: number | null) {
  if (typeof distanceMeters !== 'number' || !Number.isFinite(distanceMeters) || distanceMeters <= 0) {
    return null;
  }

  const distanceKm = distanceMeters / 1000;
  const roundedDistance = distanceKm < 10 ? distanceKm.toFixed(1) : String(Math.round(distanceKm));
  return `${roundedDistance.replace('.', ',')} km`;
}

export function getMapCoordinate(selection: MapLocationSelection | null): LatLng | null {
  const coordinate = selection
    ? normalizeTripMapCoordinate(selection.latitude, selection.longitude)
    : null;
  if (!coordinate) {
    return null;
  }

  return {
    latitude: coordinate.latitude,
    longitude: coordinate.longitude,
  };
}

export function areSameCoordinate(left: LatLng, right: LatLng) {
  return (
    Math.abs(left.latitude - right.latitude) < 0.00001 &&
    Math.abs(left.longitude - right.longitude) < 0.00001
  );
}

export function getRenderableRouteCoordinates(
  coordinates: LatLng[],
  origin: LatLng,
  destination: LatLng,
) {
  const safeCoordinates = boundedRoutePoints(coordinates);
  if (safeCoordinates.length < 2) {
    return [];
  }

  const isStraightFallback =
    safeCoordinates.length === 2 &&
    areSameCoordinate(safeCoordinates[0], origin) &&
    areSameCoordinate(safeCoordinates[1], destination);

  return isStraightFallback ? [] : safeCoordinates;
}

export function buildRoutePreviewRegion(points: LatLng[]): Region {
  const bounds = routeBounds(points);
  if (!bounds) {
    return DEFAULT_REQUEST_REGION;
  }

  if (points.length === 1) {
    return {
      latitude: points[0].latitude,
      longitude: points[0].longitude,
      latitudeDelta: 0.035,
      longitudeDelta: 0.035,
    };
  }

  const { minLatitude, maxLatitude, minLongitude, maxLongitude } = bounds;

  return {
    latitude: (minLatitude + maxLatitude) / 2,
    longitude: (minLongitude + maxLongitude) / 2,
    latitudeDelta: Math.max((maxLatitude - minLatitude) * 1.35, 0.035),
    longitudeDelta: Math.max((maxLongitude - minLongitude) * 1.35, 0.035),
  };
}
