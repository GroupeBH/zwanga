import { useCallback, useRef, useState } from 'react';
import type { ProOffering } from '@/types/proServices';

export const DOCUMENT_PAGE_SIZE = 4;
/** Shared with the sticky footer so its primary action cannot skip hidden choices. */
export function useDocumentPages(options: ProOffering['documentOptions'], context: string, enabled: boolean) {
  const key = JSON.stringify([context, options.map(doc => doc.code)]);
  const count = Math.max(1, Math.ceil(options.length / DOCUMENT_PAGE_SIZE));
  const [state, setState] = useState({ key, page: 0, furthest: 0 });
  const page = state.key === key ? Math.min(state.page, count - 1) : 0;
  const reviewed = state.key === key ? state.furthest >= count - 1 : count === 1;
  const latest = useRef({ key, page, enabled });
  latest.current = { key, page, enabled };
  const change = useCallback((next: number) => {
    if (!latest.current.enabled || latest.current.key !== key || latest.current.page !== page ||
      !Number.isInteger(next) || next < 0 || next >= count || Math.abs(next - page) !== 1) return;
    // A double tap from the previous render cannot jump over an unseen page.
    latest.current.page = next;
    setState(previous => ({ key, page: next, furthest: Math.max(previous.key === key ? previous.furthest : 0, next) }));
  }, [key, page, count]);
  return { page, count, reviewed, last: page === count - 1, change };
}
