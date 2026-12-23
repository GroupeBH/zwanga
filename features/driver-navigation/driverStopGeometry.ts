import type { LocationObject } from 'expo-location';
import { buildSegmentIndex, intersects, searchBounds, type SegmentNode } from '@/utils/navigation/routeSegmentIndex';
import {
  calculateBearingDegrees, calculateDistanceMeters, isValidCoordinate, normalizeHeadingDelta,
  projectPointToSegment, type NavigationCoordinate,
} from '@/utils/navigation/routeProgress';

const CORRIDOR = 100;
type Match = { distanceFromStartMeters: number; gap: number; segment: number };
export type RoadCursor = { distanceFromStartMeters: number; timestamp: number };

/** Distinct passes on the same road have different distances from departure. */
export function indexStopRoad(road: NavigationCoordinate[]) {
  if (road.length < 2 || !road.every(isValidCoordinate)) return null;
  const tree = buildSegmentIndex(road);
  const prefix = [0];
  for (let i = 1; i < road.length; i++) {
    prefix.push(prefix[i - 1] + calculateDistanceMeters(road[i - 1], road[i]));
  }
  const length = prefix[prefix.length - 1];
  if (!tree || !length) return null;
  function matches(point: NavigationCoordinate, margin: number) {
    if (!isValidCoordinate(point)) return [];
    const hits: Match[] = [];
    let best = CORRIDOR;
    let bounds = searchBounds(point, best);
    function visit(node: SegmentNode) {
      if (!intersects(node, bounds)) return;
      if (node.left && node.right) { visit(node.left); visit(node.right); return; }
      for (let i = node.start; i < node.end; i++) {
        if (prefix[i + 1] === prefix[i]) continue;
        const { coordinate, distanceMeters: gap } = projectPointToSegment(point, road[i], road[i + 1]);
        if (gap > CORRIDOR || gap > best + margin) continue;
        if (gap < best) {
          best = gap;
          bounds = searchBounds(point, Math.min(CORRIDOR, best + margin));
        }
        hits.push({ segment: i, gap, distanceFromStartMeters: prefix[i] + calculateDistanceMeters(road[i], coordinate) });
      }
    }
    visit(tree!);
    // Keep only the nearest projection on each contiguous stretch, including at a bend.
    const passes: Match[] = [];
    for (const hit of hits) {
      if (hit.gap > best + margin) continue;
      const last = passes[passes.length - 1];
      if (!last || hit.distanceFromStartMeters - last.distanceFromStartMeters > 25) passes.push(hit);
      else if (hit.gap < last.gap) passes[passes.length - 1] = hit;
    }
    return passes;
  }

  function locate(point: NavigationCoordinate, last?: RoadCursor, fix?: LocationObject) {
    const margin = Math.min(20, Math.max(4, fix?.coords.accuracy ?? 6));
    const hits = matches(point, margin);
    const heading = fix?.coords.heading;
    const moving = heading != null && heading >= 0 && heading < 360 && (fix?.coords.speed ?? 0) >= 2;
    let selected: Match | undefined;
    let best = Infinity;
    for (const hit of hits) {
      const delta = last ? hit.distanceFromStartMeters - last.distanceFromStartMeters : 0;
      // GPS jitter on parallel lanes must not jump several kilometres past a stop.
      const elapsed = last && fix ? Math.max(0, fix.timestamp - last.timestamp) / 1000 : 0;
      const jump = last && elapsed < 60 && Math.abs(delta) > 80 + elapsed * 60;
      const backwards = delta < -margin;
      const bearing = moving && hits.length > 1
        ? normalizeHeadingDelta(heading, calculateBearingDegrees(road[hit.segment], road[hit.segment + 1])) : 0;
      const score = hit.gap + (jump ? 80 : 0) + (backwards ? 35 : 0)
        + Math.min(Math.abs(delta) / 20, 15) + bearing / 6;
      if (score < best) { best = score; selected = hit; }
    }
    return selected ? { ...selected, routeDistanceMeters: length,
      distanceToEndMeters: Math.max(0, length - selected.distanceFromStartMeters) } : null;
  }
  // Booking refreshes often change only a status. Reuse unchanged stop projections.
  const stops = new Map<string, number[]>();
  function passesAt(point: NavigationCoordinate) {
    const key = `${point.latitude}:${point.longitude}`;
    const cached = stops.get(key);
    if (cached) return cached;
    const passes = matches(point, 2).map(match => match.distanceFromStartMeters);
    if (stops.size >= 256) stops.delete(stops.keys().next().value!);
    stops.set(key, passes);
    return passes;
  }
  return { length, passesAt, locate };
}
