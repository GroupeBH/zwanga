import { RideOverlayContext } from '@/features/navigation/rideOverlayContext';
import type { DialogOptions } from '@/features/dialogs/dialogTypes';
import { useCallback, useContext, useRef } from 'react';
import { RIDE_INFORMATION_DURATION_MS } from '@/features/dialogs/informationalDialog';

export function useRideNotice(scope: string, active: boolean) {
  const store = useContext(RideOverlayContext);
  const current = useRef({ scope, active });
  current.current = { scope, active };
  return useCallback((notice: DialogOptions) => {
    if (!current.current.active) return;
    store?.showNotice(current.current.scope, { title: notice.title, message: notice.message,
      dedupeKey: notice.dedupeKey, expiresAt: Date.now() + RIDE_INFORMATION_DURATION_MS });
  }, [store]);
}
