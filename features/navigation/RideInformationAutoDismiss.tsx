import { useContext, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { useAppIsActive } from '@/hooks/useAppIsActive';
import { getTokenSessionVersion } from '@/services/tokenSession';
import { RIDE_INFORMATION_DURATION_MS } from '@/features/dialogs/informationalDialog';
import { RideOverlayVisibilityContext } from './rideOverlayContext';

/** Mount inside an explicitly informational panel, never around a decision or payment form. */
export function RideInformationAutoDismiss({ noticeKey, onDismiss, enabled = true }: {
  noticeKey: unknown; onDismiss: () => void; enabled?: boolean;
}) {
  const foreground = useAppIsActive();
  const shown = useContext(RideOverlayVisibilityContext);
  const [screenReader, setScreenReader] = useState<boolean | null>(null);
  const current = useRef({ noticeKey, onDismiss, enabled, foreground, shown });
  current.current = { noticeKey, onDismiss, enabled, foreground, shown };
  const eligible = enabled && noticeKey != null;
  useEffect(() => {
    if (!eligible) return;
    let live = true, receivedEvent = false;
    const subscription = AccessibilityInfo.addEventListener('screenReaderChanged', value => {
      receivedEvent = true;
      if (live) setScreenReader(value);
    });
    void AccessibilityInfo.isScreenReaderEnabled().then(value => {
      if (live && !receivedEvent) setScreenReader(value);
    }).catch(() => { if (live && !receivedEvent) setScreenReader(true); });
    return () => { live = false; subscription.remove(); };
  }, [eligible]);
  useEffect(() => {
    // VoiceOver/TalkBack users retain manual dismissal. Hidden panels get their full reading time on resumption.
    if (!eligible || !shown || !foreground || screenReader !== false) return;
    const version = getTokenSessionVersion();
    let live = true;
    const timer = setTimeout(() => {
      const latest = current.current;
      if (live && latest.noticeKey === noticeKey && latest.enabled && latest.foreground && latest.shown &&
        version === getTokenSessionVersion()) latest.onDismiss();
    }, RIDE_INFORMATION_DURATION_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [eligible, noticeKey, shown, foreground, screenReader]);
  return null;
}
