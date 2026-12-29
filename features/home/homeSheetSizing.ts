export type SheetLevel = 0 | 1 | 2;
export type SheetStops = readonly [number, number, number];

export function homeSheetStops(available: number, top: number, driver: boolean, fontScale: number): SheetStops {
  const standard = Math.min(available * (fontScale > 1.3 ? 0.66 : driver ? 0.54 : 0.58), 680);
  // Leave the header and the recenter button reachable, even with a notched screen.
  const mapSpace = top + (fontScale > 1.3 && driver ? 228 : 144);
  const expanded = Math.max(standard, available - mapSpace);
  return [Math.min(78, standard), standard, expanded - standard < 24 ? standard : expanded];
}

export function nextSheetLevel(level: SheetLevel, stops: SheetStops): SheetLevel {
  'worklet';
  if (level === 0) return 1;
  return level === 1 && stops[2] > stops[1] ? 2 : 0;
}

/** A deliberate short pull moves one level. A long pull can cross the middle stop. */
export function sheetLevelAfterDrag(level: SheetLevel, stops: SheetStops, dy: number, velocity: number): SheetLevel {
  'worklet';
  if (!Number.isFinite(dy) || !Number.isFinite(velocity)) return level;
  const distance = Math.abs(dy);
  if (distance < 8 || (distance < 32 && Math.abs(velocity) < 550)) return level;
  const projected = stops[level] - dy - Math.max(-90, Math.min(90, velocity * 0.1));
  if (dy < 0) {
    if (stops[2] === stops[1]) return 1;
    return level > 0 || projected >= (stops[1] + stops[2]) / 2 ? 2 : 1;
  }
  return level === 2 && projected > (stops[0] + stops[1]) / 2 ? 1 : 0;
}
