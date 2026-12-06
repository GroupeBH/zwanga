import type { DevicePushToken } from 'expo-notifications';
import { createPushRegistrationAttempt } from './pushRegistrationAttempt';

/** One conversion at a time; retain only the newest APNs rotation while busy. */
export function createIosPushTokenRefresh(
  resolve: (event: DevicePushToken, current: () => boolean) => Promise<string | null>,
  notify: (token: string) => void | Promise<void>,
) {
  let disposed = false;
  let running: ReturnType<typeof createPushRegistrationAttempt> | null = null;
  let pending: DevicePushToken | null = null;
  let lastObserved: string | null = null;
  let lastDelivered: string | null = null;

  async function drain() {
    while (!disposed && pending) {
      const event = pending;
      pending = null;
      const attempt = createPushRegistrationAttempt();
      running = attempt;
      const current = () => !disposed && attempt.current() && pending === null;
      try {
        const token = await attempt.wait(() => resolve(event, current));
        if (current() && token && token !== lastDelivered) {
          await attempt.wait(() => Promise.resolve(notify(token)));
          if (current()) lastDelivered = token;
        }
        if (!token && lastObserved === event.data) lastObserved = null;
      } catch {
        // A later event or the normal foreground registration can retry. Never
        // spin immediately on a network failure or include a token in logs.
        if (lastObserved === event.data) lastObserved = null;
        if (!disposed) console.warn('[Push] iOS token refresh deferred.');
      } finally {
        attempt.finish();
        running = null;
      }
    }
  }

  return {
    receive(event: DevicePushToken) {
      if (disposed || event?.type !== 'ios' || typeof event.data !== 'string' || !event.data) return;
      if (event.data === lastObserved) return;
      lastObserved = event.data;
      pending = event;
      if (!running) void drain();
    },
    dispose() {
      disposed = true;
      pending = null;
      running?.cancel();
    },
  };
}
