import { useEffect, useState } from 'react';
import { getDeviceEnergy, subscribeDeviceEnergy } from '@/services/deviceEnergy';
import { energyPolicy } from '@/services/energyPolicy';

export function useEnergyPolicy(active = true) {
  const [state, setState] = useState(getDeviceEnergy);
  useEffect(() => {
    if (!active) return;
    const unsubscribe = subscribeDeviceEnergy(() => setState(getDeviceEnergy()));
    setState(getDeviceEnergy());
    return unsubscribe;
  }, [active]);
  return energyPolicy(state);
}
