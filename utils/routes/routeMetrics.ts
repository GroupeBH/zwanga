// Runtime checks also cover legacy responses and cached values from older builds.
export function positiveMetric(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= Number.MAX_SAFE_INTEGER;
}

export function arrivalAfter(startMs: number, seconds: unknown, fraction = 1): Date | null {
  if (!positiveMetric(seconds) || !Number.isFinite(startMs) ||
      !Number.isFinite(fraction) || fraction < 0 || fraction > 1) return null;
  const end = new Date(startMs + seconds * 1000 * fraction);
  return Number.isFinite(end.getTime()) ? end : null;
}
