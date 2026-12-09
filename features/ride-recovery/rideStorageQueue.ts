/** Bound the caller's wait without releasing an unfinished native disk write. */
export function createRideStorageQueue(timeoutError: () => Error, timeoutMs = 15_000) {
  let lock = Promise.resolve();
  const stalled = new Set<object>();
  return <T>(work: () => Promise<T>): Promise<T> => {
    if (stalled.size) return Promise.reject(timeoutError());
    const owner = {};
    let expired = false;
    let timer: ReturnType<typeof setTimeout>;
    const actual = lock.then(() => {
      // A timed-out operation still waiting in line must not start later.
      if (expired) throw timeoutError();
      return work();
    });
    lock = actual.then(() => undefined, () => undefined);
    return new Promise<T>((resolve, reject) => {
      timer = setTimeout(() => {
        expired = true;
        stalled.add(owner);
        reject(timeoutError());
      }, timeoutMs);
      const finish = () => { clearTimeout(timer); stalled.delete(owner); };
      actual.then(value => { finish(); resolve(value); }, error => { finish(); reject(error); });
    });
  };
}
