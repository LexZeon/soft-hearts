// I-098: giving up a wait when its signal aborts. Whoever sets a time limit also stops waiting when it is over, whether or not the call it waits
// for listens to the signal: a call that never settles must not hold the turn it belongs to (docs/claude/2026-12-11-speak-only-judge-probe.md).
// Used by the judge host (its own timeout, a newer message) and by the route (the wait for the reactions' warm process).

/** Rejects when `signal` aborts (a no-op catch is attached, so an abort after the race was won is never an unhandled rejection). */
export const aborted = (signal: AbortSignal): Promise<never> => {
  const promise = new Promise<never>((_, reject) => {
    if (signal.aborted) { reject(new Error('aborted')); return; }
    signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  });
  promise.catch(() => {});
  return promise;
};

/** `call`, given up when `signal` aborts. What an abandoned call answers or throws afterwards is dropped (never an unhandled rejection). */
export function orAborted<T>(call: Promise<T>, signal: AbortSignal): Promise<T> {
  call.catch(() => {});
  return Promise.race([call, aborted(signal)]);
}
