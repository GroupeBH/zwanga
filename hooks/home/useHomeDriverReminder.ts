import { useCallback, useEffect, useRef, useState } from 'react';

export const HOME_DRIVER_REMINDER_DELAY_MS = 10_000;

/** Ten uninterrupted foreground seconds; once per requirement during this Home mount. */
export function useHomeDriverReminder({ enabled, userId, noticeKey, busy }: {
  enabled: boolean; userId?: string; noticeKey?: string; busy: boolean;
}) {
  const key = userId && noticeKey ? `${userId}:${noticeKey}` : null;
  const shown = useRef(new Set<string>());
  const [openKey, setOpenKey] = useState<string | null>(null);
  const visible = Boolean(enabled && key && openKey === key);
  useEffect(() => {
    if (!enabled || !key) { setOpenKey(null); return; }
    if (busy || shown.current.has(key)) return;
    let current = true;
    const timer = setTimeout(() => {
      if (!current) return;
      shown.current.add(key);
      setOpenKey(key);
    }, HOME_DRIVER_REMINDER_DELAY_MS);
    return () => { current = false; clearTimeout(timer); };
  }, [enabled, key, busy]);
  const dismiss = useCallback(() => setOpenKey(null), []);
  return { visible, dismiss };
}
