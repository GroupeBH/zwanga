import { useEffect, useMemo, useRef } from 'react';
import { useAppSelector } from '@/store/hooks';
import { useAppIsActive } from '@/hooks/useAppIsActive';
import { readInstalledApp } from '@/features/app-updates/nativeVersion';
import { retentionEnabled, useRecordMobileContactMutation } from '@/store/api/retentionApi';

// Foreground and account transitions only. No GPS, scheduled background task or polling.
export function useRetentionContact() {
  const active = useAppIsActive();
  const online = useAppSelector(s => s.zwangaApi.config.online);
  const account = useAppSelector(s => s.auth.isAuthenticated ? s.auth.user?.id : null);
  const installed = useMemo(readInstalledApp, []);
  const last = useRef<{ account: string | null; at: number } | null>(null);
  const [record] = useRecordMobileContactMutation();
  useEffect(() => {
    if (!retentionEnabled || !active || !online || !installed || account === undefined) return;
    if (last.current?.account === account && Date.now() - last.current.at < 6 * 3600000) return;
    last.current = null;
    const request = record({ installed, signedIn: !!account });
    let cancelled = false;
    void request.unwrap().then(result => {
      if (!cancelled && result.changed) last.current = { account, at: Date.now() };
    }).catch(() => {}).finally(() => request.reset());
    return () => { cancelled = true; request.abort(); };
  }, [account, active, installed, online, record]);
}
