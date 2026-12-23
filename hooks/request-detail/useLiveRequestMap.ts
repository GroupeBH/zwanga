import { useEffect, useState } from 'react';
import { getTokenSessionVersion } from '@/services/tokenSession';
import type { RequestSearchSnapshot } from '@/features/request-detail/requestSearchModel';

type Frame = { snapshot: RequestSearchSnapshot; receivedAt: number; version: number };

/** Reuse ride alerts' authenticated socket and release the subscription when the map is hidden. */
export function useLiveRequestMap(requestId: string, enabled: boolean) {
  const [frame, setFrame] = useState<Frame | null>(null);
  const version = getTokenSessionVersion();
  useEffect(() => {
    setFrame(null);
    if (!enabled) return;
    let active = true;
    let stop: (() => void) | undefined;
    let timeout: ReturnType<typeof setTimeout>;
    void import('@/services/chatSocket').then(({ chatSocket }) => {
      if (!active || getTokenSessionVersion() !== version) return;
      stop = chatSocket.watchRequestMap(requestId, snapshot => {
        if (!active || getTokenSessionVersion() !== version) return;
        clearTimeout(timeout);
        setFrame(snapshot ? { snapshot, receivedAt: Date.now(), version } : null);
        if (snapshot) timeout = setTimeout(() => setFrame(null), 40_000);
      });
    }).catch(() => undefined); // HTTP recovery remains active until the first frame.
    return () => { active = false; stop?.(); clearTimeout(timeout); };
  }, [enabled, requestId, version]);
  return enabled && frame?.version === version && frame.snapshot.requestId === requestId ? frame : null;
}
