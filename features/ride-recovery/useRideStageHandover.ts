import { useEffect, useRef, useState } from 'react';
import type { RideStage } from './rideRecoveryModel';

const HANDOVER_MS = 3_000;
interface Row {
  item: { id: string };
  stages: { stage: RideStage; unavailable: boolean }[];
}
interface SeenStage { pickup: boolean; handedOver: boolean; until: number }

/** Prevent a boarding double tap from becoming an arrival after a fast refresh.
 * This only guards manual UI actions, not GPS or server progression.
 */
export function useRideStageHandover(rows: Row[], scope: string) {
  const history = useRef<{ scope: string; stages: Map<string, SeenStage> }>({ scope, stages: new Map() });
  const [revision, refresh] = useState(0);
  const previous = history.current.scope === scope ? history.current.stages : new Map<string, SeenStage>();
  const next = new Map<string, SeenStage>();
  const now = Date.now();
  for (const row of rows) {
    const seen = previous.get(row.item.id) ?? { pickup: false, handedOver: false, until: 0 };
    const pickup = row.stages.some(stage => stage.stage === 'pickup' && !stage.unavailable);
    const arrival = row.stages.some(stage => stage.stage === 'dropoff' && !stage.unavailable);
    const transition = seen.pickup && !seen.handedOver && arrival;
    next.set(row.item.id, {
      pickup: seen.pickup || pickup,
      handedOver: seen.handedOver || arrival,
      until: transition ? now + HANDOVER_MS : seen.until,
    });
  }
  // The render already disables the new button; keep the deadline through refreshes
  // and the awaiting-other phase. Fresh screens with boarded passengers stay usable.
  useEffect(() => {
    history.current = { scope, stages: next };
    const pending = [...next.values()].map(stage => stage.until - Date.now()).filter(delay => delay > 0);
    if (!pending.length) return;
    const timer = setTimeout(() => refresh(value => value + 1), Math.min(...pending));
    return () => clearTimeout(timer);
    // next is derived from these inputs; a new Map must not restart this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, scope, revision]);
  return (bookingId: string, stage: RideStage) => stage === 'dropoff' && (next.get(bookingId)?.until ?? 0) > Date.now();
}
