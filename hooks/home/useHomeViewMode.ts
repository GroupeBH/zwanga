import { useCallback, useState } from 'react';

export type HomeViewMode = 'driver' | 'passenger';

/** Presentation only: never updates the server role, dispatch availability or GPS. */
export function useHomeViewMode(userId: string | undefined, accountIsDriver: boolean) {
  const [choice, setChoice] = useState<{ userId: string; mode: HomeViewMode } | null>(null);
  const mode = userId && choice?.userId === userId ? choice.mode : accountIsDriver ? 'driver' : 'passenger';
  const selectMode = useCallback((next: HomeViewMode) => {
    if (userId) setChoice(previous => previous?.userId === userId && previous.mode === next
      ? previous : { userId, mode: next });
  }, [userId]);
  return { isDriverView: mode === 'driver', selectMode };
}
