/** Placeholders are not estimates; never announce "Environ -" to a passenger. */
export function routeMetricLabel(value: string | null | undefined): string | null {
  const label = value?.trim();
  return label && !/^[-–—.\s]+$/.test(label) ? label : null;
}
