import type { LocationObject } from 'expo-location';
import type { Booking } from '@/types';
import type { RideOutboxEntry, RideSnapshot } from '@/features/ride-recovery/rideRecoveryModel';
import { rideBookingStages } from '@/features/ride-recovery/rideRecoveryPresentation';
import { calculateDistanceMeters, isValidCoordinate, LOCATION_FRESHNESS_MS, type NavigationCoordinate } from '@/utils/navigation/routeProgress';
import { indexStopRoad, type RoadCursor } from './driverStopGeometry';
import type { Waypoint } from './navigationModel';

interface PlanInput {
  tripId: string;
  driverId: string;
  bookings: Booking[];
  waypoints: Waypoint[];
  skipped: ReadonlySet<string>;
  snapshots?: RideSnapshot[];
  entries: RideOutboxEntry[];
}

/** One manually actionable stop per reservation. Never mark a waypoint complete
 * from a local declaration: the server still owns boarding, payment and seats. */
export function driverStopPlan({ tripId, driverId, bookings, waypoints, skipped, snapshots, entries }: PlanInput) {
  const active = bookings.filter(b => b.tripId === tripId && (b.status === 'accepted' || b.status === 'completed'));
  if (active.length < 2) return null;
  const local = entries.filter(e => e.tripId === tripId && e.actorUserId === driverId);
  const server = new Map(snapshots?.filter(s => s.tripId === tripId && s.actor === 'driver').map(s => [s.bookingId, s]));
  const actions = new Map<string, 'pickup' | 'dropoff'>();
  const recorded = new Set<string>();
  const awaitingDriver = new Set<string>();
  let done = 0;
  for (const booking of active) {
    if (booking.status === 'completed' || booking.droppedOff || booking.droppedOffAt) {
      done += 2;
      continue;
    }
    const stages = rideBookingStages(booking, server.get(booking.id), local, 'driver');
    for (const stage of stages) {
      const localConfirmation = stage.entry?.decision === 'confirm' && !['blocked', 'disputed'].includes(stage.entry.state);
      if (stage.status === 'confirmed' || (stage.status !== 'disputed' && (stage.own === 'confirm' || localConfirmation))) {
        done++;
        recorded.add(`${stage.stage}-${booking.id}`);
      }
    }
    if (stages.some(stage => stage.status === 'disputed' || stage.entry?.state === 'disputed')) continue;
    const available = stages.find(stage => !stage.unavailable);
    if (!available || (available.stage === 'pickup' && skipped.has(booking.id))) continue;
    actions.set(booking.id, available.stage);
    if (available.status === 'awaiting_other' && available.other === 'confirm') {
      awaitingDriver.add(`${available.stage}-${booking.id}`);
    }
  }
  const step = { number: done + 1, total: active.length * 2 };
  const candidates: number[] = [];
  const points = waypoints.map((original, index) => {
    // A passenger-side flag alone is not the driver's answer when the API still requests it.
    const point = original.completed && awaitingDriver.has(original.id) ? { ...original, completed: false } : original;
    if (!point.completed && actions.get(point.booking.id) === point.type) candidates.push(index);
    return !point.completed && recorded.has(point.id) ? { ...point, driverRecorded: true } : point;
  });
  return { points, candidates, step };
}

export function buildDriverStopRoute(road: NavigationCoordinate[], points: Waypoint[], arrival: NavigationCoordinate,
  index = indexStopRoad(road)) {
  if (!index) return null;
  const positions = new Map<string, number>();
  const repeated = new Map<string, number[]>();
  for (const point of points) {
    const { lat: latitude, lng: longitude } = point.location;
    const terminus = point.type === 'dropoff' && latitude === arrival.latitude && longitude === arrival.longitude;
    const passes = index.passesAt({ latitude, longitude });
    if (!passes.length) continue;
    const pickup = point.type === 'dropoff' && point.booking ? positions.get(`pickup-${point.booking.id}`) : undefined;
    const allowed = pickup == null ? passes : passes.filter(at => at >= pickup - 2);
    if (!allowed.length && !terminus) continue;
    positions.set(point.id, terminus ? index.length : allowed[0]);
    if (!terminus && allowed.length > 1) repeated.set(point.id, allowed);
  }
  const target = (id: string, from: number) => {
    const passes = repeated.get(id);
    return passes ? passes.find(at => at >= from - 20) ?? passes[passes.length - 1] : positions.get(id);
  };
  function at(fix?: LocationObject | null, previous?: RoadCursor) {
    const gps = usableFix(fix ?? null, Date.now());
    const match = gps && fix && (!previous || fix.timestamp >= previous.timestamp)
      ? index!.locate(gps, previous, fix) : null;
    const cursor = match && fix ? { distanceFromStartMeters: match.distanceFromStartMeters, timestamp: fix.timestamp } : previous;
    const project = (point: NavigationCoordinate) =>
      gps && point.latitude === gps.latitude && point.longitude === gps.longitude ? match : index!.locate(point, cursor);
    return { positions, target, project, cursor, at };
  }
  return at();
}

export type DriverStopRoute = ReturnType<typeof buildDriverStopRoute>;

/** Negative only after passing the stop in the direction of the shared road. */
export function signedStopDistance(route: DriverStopRoute | undefined, stopId: string, position: NavigationCoordinate) {
  if (!route) return null;
  const origin = route.project(position);
  if (!origin) return null;
  const target = route.target?.(stopId, origin.distanceFromStartMeters) ?? route.positions.get(stopId);
  return target === undefined ? null : target - origin.distanceFromStartMeters;
}

function usableFix(fix: LocationObject | null, now: number) {
  return fix && isValidCoordinate(fix.coords) && Number.isFinite(fix.timestamp) &&
    now >= fix.timestamp && now - fix.timestamp < LOCATION_FRESHNESS_MS &&
    typeof fix.coords.accuracy === 'number' && fix.coords.accuracy >= 0 && fix.coords.accuracy <= 100
    ? fix.coords : null;
}

export function driverStopDistance(point: Waypoint, fix: LocationObject | null, route?: DriverStopRoute, now = Date.now()) {
  if (point.driverRecorded || point.driverStep?.ranked === false) return null;
  const gps = usableFix(fix, now);
  if (!gps) return null;
  const remaining = signedStopDistance(route, point.id, gps);
  if (remaining === null) return null;
  return remaining >= -Math.max(20, gps.accuracy ?? 0) ? Math.max(0, remaining) : null;
}

/** The guidance leg ends at one passenger. Rank all eligible stops on the
 * independent, detailed departure-to-arrival geometry used for reservations. */
export function nearestDriverStop(plan: NonNullable<ReturnType<typeof driverStopPlan>>, fix: LocationObject | null,
  previous: Waypoint | undefined, route: DriverStopRoute, now = Date.now()):
  { index: number; ranked: boolean; missed?: number[]; together?: number[] } {
  const { points, candidates } = plan;
  if (!candidates.length) return { index: points.length, ranked: false };
  const current = candidates.find(i => points[i].id === previous?.id);
  const manual = { index: current ?? candidates[0], ranked: false };
  if (!route) return manual;
  const gps = usableFix(fix, now);
  const origin = gps && route.project(gps);
  if (gps && !origin) return manual;
  if (!origin && current !== undefined && previous?.driverStep?.ranked) return { index: current, ranked: true };
  const previousPosition = !origin && previous?.driverStep?.ranked && previous.booking.tripId === points[candidates[0]].booking.tripId
    ? route.positions.get(previous.id) : undefined;
  const from = origin?.distanceFromStartMeters ?? previousPosition ?? route.cursor?.distanceFromStartMeters ?? 0;
  const tolerance = Math.max(20, gps?.accuracy ?? 0);
  let nearest: number | undefined, min = Infinity, currentDistance = Infinity;
  const missed: number[] = [];
  const ahead: { index: number; distance: number }[] = [];
  for (const index of candidates) {
    const stop = points[index];
    const position = route.target(stop.id, from);
    if (position === undefined) continue;
    if (position < from - tolerance) {
      if (origin) missed.push(index);
      continue;
    }
    const distance = Math.max(0, position - from);
    ahead.push({ index, distance });
    if (index === current) currentDistance = distance;
    if (nearest === undefined || distance < min || (distance === min && stop.type === 'dropoff' && points[nearest].type === 'pickup')) {
      nearest = index;
      min = distance;
    }
  }
  if (nearest === undefined) return { ...manual, missed };
  const anchor = points[nearest].location;
  const group = ahead.filter(item => {
    if (item.distance > min + 15) return false;
    const location = points[item.index].location;
    return calculateDistanceMeters({ latitude: anchor.lat, longitude: anchor.lng },
      { latitude: location.lat, longitude: location.lng }) <= 15;
  });
  const exit = group.find(item => points[item.index].type === 'dropoff');
  if (exit) nearest = exit.index;
  // Avoid swapping passenger names under a finger as the GPS drifts at a stop.
  if (previous?.driverStep?.ranked && current !== undefined && currentDistance <= min + Math.min(tolerance, 25) &&
      (!exit || points[current].type === 'dropoff')) {
    nearest = current;
  }
  const together = group.some(item => item.index === nearest) ? group.map(item => item.index) : [];
  return { index: nearest, ranked: true, missed, together };
}
