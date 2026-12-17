/** Bound a caller's wait, never release/cancel the underlying serialized native writes. */
export const SESSION_WAIT_TIMEOUT_MS = 8_000;

export class SessionWaitError extends Error {
  constructor(readonly reason: 'aborted' | 'timeout') {
    super(reason === 'aborted' ? 'Lecture de session annulée.'
      : 'Le stockage de session ne répond pas. Réessayez.');
  }
}

export function waitForSession<T>(operation: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) return Promise.reject(new SessionWaitError('aborted'));
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error: unknown, value?: T) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      if (error) reject(error); else resolve(value as T);
    };
    const abort = () => finish(new SessionWaitError('aborted'));
    const timer = setTimeout(() => finish(new SessionWaitError('timeout')), SESSION_WAIT_TIMEOUT_MS);
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) { abort(); return; }
    // Attach both handlers even after timeout: a late native rejection must be consumed.
    Promise.resolve().then(operation).then(value => finish(null, value), error => finish(error));
  });
}
