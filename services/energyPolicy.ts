export type ThermalState = 'unknown' | 'nominal' | 'fair' | 'serious' | 'critical';
export type EnergyState = Readonly<{ thermal: ThermalState; lowPower: boolean; monitorUnavailable?: boolean }>;
export const DEFAULT_ENERGY_STATE: EnergyState = Object.freeze({ thermal: 'unknown', lowPower: false });

export function parseEnergyState(value: unknown): EnergyState | null {
  if (!value || typeof value !== 'object') return null;
  const state = value as Record<string, unknown>;
  if (typeof state.thermal !== 'string' || !['unknown', 'nominal', 'fair', 'serious', 'critical'].includes(state.thermal) ||
      typeof state.lowPower !== 'boolean') return null;
  return { thermal: state.thermal as ThermalState, lowPower: state.lowPower };
}

/** Optional presentation/discovery only. Never apply to ride safety or payment reads. */
export function energyPolicy(state: EnergyState) {
  const warm = state.lowPower || ['fair', 'serious', 'critical'].includes(state.thermal);
  const hot = state.thermal === 'serious' || state.thermal === 'critical';
  // Missing telemetry is not evidence of heat. Preserve map responsiveness,
  // but skip optional animations and space out discovery requests on iOS.
  const conserve = warm || state.monitorUnavailable === true;
  return {
    reduceMotion: conserve,
    discoveryPollMultiplier: state.thermal === 'critical' ? 0 : hot ? 4 : conserve ? 2 : 1,
    homeCameraIntervalMs: hot ? 15_000 : warm ? 8_000 : 0,
    rideMapIntervalMs: hot ? 4_000 : warm ? 3_000 : 2_000,
  };
}
