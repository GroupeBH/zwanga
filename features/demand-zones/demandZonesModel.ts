export type DemandZoneLevel = 'low' | 'medium' | 'high';
export type ZoneCoordinate = { latitude: number; longitude: number };

export interface DemandZone extends ZoneCoordinate {
  id: string;
  radiusMeters: number;
  level: DemandZoneLevel;
  recentRequests: number;
  waitingRequests: number;
  nearbyDrivers: number;
  distanceMeters: number;
  withinReceptionRadius: boolean;
  approachMeters: number;
}

export interface DemandZones {
  generatedAt: string;
  windowMinutes: number;
  receptionRadiusMeters: number;
  searchRadiusMeters: number;
  receivingOrders: boolean;
  zones: DemandZone[];
}

/** Server limit: 12 reads per minute. One automatic read per minute leaves room for manual refreshes. */
export const DEMAND_ZONES_POLL_MS = 60_000;
export const DEMAND_ZONES_MANUAL_REFRESH_MS = 8_000;
/** The first read waits this long for the device position, then uses the last position known by the server. */
export const DEMAND_ZONES_POSITION_WAIT_MS = 4_000;
export const DRIVER_POSITION_REQUIRED_CODE = 'DRIVER_POSITION_REQUIRED';
/** Positions are transmitted every three minutes outside a ride: never promise instant reception. */
const TRANSMISSION_DELAY = 'ce qui peut prendre jusqu’à environ 3 minutes';

const LEVELS: Record<DemandZoneLevel, { rank: number; label: string; color: string }> = {
  high: { rank: 0, label: 'Forte demande', color: '#DC2626' },
  medium: { rank: 1, label: 'Demande moyenne', color: '#E6A600' },
  low: { rank: 2, label: 'Demande faible', color: '#2980B9' },
};
export const demandLevel = (level: DemandZoneLevel) => LEVELS[level];

const count = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
const coordinate = (latitude: unknown, longitude: unknown): ZoneCoordinate | null =>
  typeof latitude === 'number' && typeof longitude === 'number' && Number.isFinite(latitude) && Number.isFinite(longitude) &&
  Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? { latitude, longitude } : null;

function normalizeZone(raw: unknown): DemandZone | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const point = coordinate(value.latitude, value.longitude);
  const level = value.level === 'high' || value.level === 'medium' || value.level === 'low' ? value.level : null;
  const [radiusMeters, recentRequests, waitingRequests, nearbyDrivers, distanceMeters, approachMeters] =
    [value.radiusMeters, value.recentRequests, value.waitingRequests, value.nearbyDrivers, value.distanceMeters, value.approachMeters].map(count);
  if (typeof value.id !== 'string' || !value.id || !point || !level || !radiusMeters || recentRequests === null || waitingRequests === null ||
    nearbyDrivers === null || distanceMeters === null || approachMeters === null || typeof value.withinReceptionRadius !== 'boolean') return null;
  return { id: value.id, ...point, radiusMeters, level, recentRequests, waitingRequests, nearbyDrivers, distanceMeters, approachMeters,
    withinReceptionRadius: value.withinReceptionRadius };
}

/** Strongest demand first, then the busiest zone, then the closest one: same order as the server. */
export function sortDemandZones(zones: DemandZone[]): DemandZone[] {
  return [...zones].sort((a, b) => LEVELS[a.level].rank - LEVELS[b.level].rank ||
    b.recentRequests + b.waitingRequests - (a.recentRequests + a.waitingRequests) || a.distanceMeters - b.distanceMeters);
}

export function normalizeDemandZones(raw: unknown): DemandZones | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  if (!Array.isArray(value.zones) || typeof value.generatedAt !== 'string' || !Number.isFinite(Date.parse(value.generatedAt))) return null;
  return {
    generatedAt: value.generatedAt, windowMinutes: count(value.windowMinutes) ?? 60,
    receptionRadiusMeters: count(value.receptionRadiusMeters) ?? 5000, searchRadiusMeters: count(value.searchRadiusMeters) ?? 30_000,
    receivingOrders: value.receivingOrders === true,
    zones: sortDemandZones(value.zones.map(normalizeZone).filter((zone): zone is DemandZone => zone !== null)),
  };
}

/** ~11 m precision: enough for a 5 km radius, and GPS jitter does not create a new request. */
export function demandZonesQueryPosition(coords: { latitude?: unknown; longitude?: unknown } | null | undefined): ZoneCoordinate | null {
  const point = coordinate(coords?.latitude, coords?.longitude);
  return point ? { latitude: Number(point.latitude.toFixed(4)), longitude: Number(point.longitude.toFixed(4)) } : null;
}
export const sameZonePosition = (a: ZoneCoordinate | null, b: ZoneCoordinate | null) =>
  a === b || Boolean(a && b && a.latitude === b.latitude && a.longitude === b.longitude);

const kilometers = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
export const formatZoneDistance = (meters: number) => meters < 1000 ? `${Math.max(0, Math.round(meters / 10) * 10)} m` : `${kilometers.format(meters / 1000)} km`;
const plural = (value: number, one: string, many: string) => `${value} ${value > 1 ? many : one}`;

export function zoneDemandSummary(zone: DemandZone, windowMinutes: number) {
  const period = windowMinutes === 60 ? 'dans l’heure' : `en ${windowMinutes} min`;
  return {
    waiting: zone.waitingRequests > 0 ? plural(zone.waitingRequests, 'commande en attente', 'commandes en attente') : 'Aucune commande en attente pour le moment',
    recent: `${plural(zone.recentRequests, 'passager a commandé', 'passagers ont commandé')} ${period}`,
    drivers: zone.nearbyDrivers > 0 ? plural(zone.nearbyDrivers, 'conducteur déjà sur place', 'conducteurs déjà sur place') : 'Aucun conducteur sur place',
  };
}

/**
 * One short line per zone. `positionTransmitted`: the distances come from the position the server already uses for
 * dispatch (none supplied by the device, or the device position was acknowledged by the server just before).
 */
export function zoneReceptionStatus(zone: Pick<DemandZone, 'withinReceptionRadius' | 'approachMeters'>,
  context: { receivingOrders: boolean; positionTransmitted: boolean }): { reachable: boolean; text: string } {
  if (!zone.withinReceptionRadius) {
    return { reachable: false, text: `Rapprochez-vous de ${formatZoneDistance(zone.approachMeters)} pour recevoir ses commandes` };
  }
  if (!context.receivingOrders) return { reachable: false, text: 'À portée : mettez-vous en ligne' };
  return context.positionTransmitted ? { reachable: true, text: 'Vous recevez ses commandes' }
    : { reachable: false, text: 'À portée : position en cours d’envoi' };
}

/** Said once under the list. */
export const zoneReceptionNote = (receptionRadiusMeters: number) =>
  `Vous recevez les commandes à moins de ${formatZoneDistance(receptionRadiusMeters)}. Après un déplacement, ${TRANSMISSION_DELAY.replace('ce qui', 'cela')}.`;

/** The big line of a zone: waiting orders when there are some, otherwise the recent demand. */
export function zoneHeadline(zone: DemandZone, windowMinutes: number) {
  const summary = zoneDemandSummary(zone, windowMinutes);
  return zone.waitingRequests > 0 ? summary.waiting : summary.recent;
}

/** Outline drawn with the map line primitive already used by the application. */
export function demandZoneRing(zone: Pick<DemandZone, 'latitude' | 'longitude' | 'radiusMeters'>, points = 36): ZoneCoordinate[] {
  const latitudeRadius = zone.radiusMeters / 111_320;
  const longitudeRadius = latitudeRadius / Math.max(0.01, Math.cos(zone.latitude * Math.PI / 180));
  return Array.from({ length: points + 1 }, (_, index) => {
    const angle = 2 * Math.PI * (index % points) / points;
    return { latitude: zone.latitude + latitudeRadius * Math.sin(angle), longitude: zone.longitude + longitudeRadius * Math.cos(angle) };
  });
}

/** Frames the driver (when known) and the first zones of the list; the rest stays reachable by panning. */
export function demandZonesRegion(zones: ZoneCoordinate[], position: ZoneCoordinate | null, limit = 6) {
  const points = [...zones.slice(0, limit), ...(position ? [position] : [])];
  if (!points.length) return null;
  const latitudes = points.map(point => point.latitude), longitudes = points.map(point => point.longitude);
  const south = Math.min(...latitudes), north = Math.max(...latitudes), west = Math.min(...longitudes), east = Math.max(...longitudes);
  return { latitude: (south + north) / 2, longitude: (west + east) / 2,
    latitudeDelta: Math.max(0.03, (north - south) * 1.5 + 0.02), longitudeDelta: Math.max(0.03, (east - west) * 1.5 + 0.02) };
}
export const demandZoneFocusRegion = (zone: ZoneCoordinate) => ({ ...zone, latitudeDelta: 0.03, longitudeDelta: 0.03 });

export function isDriverPositionRequired(error: unknown) {
  const data = (error as { data?: { code?: unknown } } | null | undefined)?.data;
  return data?.code === DRIVER_POSITION_REQUIRED_CODE;
}

export type PositionDelivery = 'sent' | 'permission' | 'disabled' | 'gps' | 'retry' | 'cancelled';
/** Why the device could not provide a position, when the server has none either. `settings` opens the driver location settings. */
export function demandZonesPositionHint(delivery: PositionDelivery | null | undefined): { message: string; settings: boolean } {
  if (delivery === 'permission') return { message: 'La localisation n’est pas autorisée pour Zwanga.', settings: true };
  if (delivery === 'disabled') return { message: 'Le partage de votre position est désactivé.', settings: true };
  if (delivery === 'gps') return { message: 'Position introuvable. Vérifiez que le GPS est activé, puis actualisez.', settings: false };
  return { message: 'Votre position n’a pas encore été transmise. Actualisez dans un instant.', settings: true };
}

export const canRefreshDemandZones = (lastRefreshAt: number, now: number) => now - lastRefreshAt >= DEMAND_ZONES_MANUAL_REFRESH_MS;

export function demandZonesUpdatedLabel(generatedAt: string) {
  const date = new Date(generatedAt);
  return Number.isFinite(date.getTime())
    ? `Mis à jour à ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}` : '';
}
