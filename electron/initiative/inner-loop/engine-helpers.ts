/**
 * The inner loop's small parts with no state of their own (./inner-loop): its time limits, the bounded id set, the usage numbers of a
 * call, the frozen copy of a line that is shown, and waiting on a promise until a cancellation.
 */
import type { InnerLoopMessage, InnerLoopUsage } from './ports';

export const REQUEST_MS = 60_000;
export const DECIDE_MS = 25_000;
export const ACK_MS = 20_000;
export const MAX_IDS = 256;
export const NO_USAGE: InnerLoopUsage = { inputTokens: null, outputTokens: null, costUsd: null };

export function remember(set: Set<string>, id: string): void {
  set.add(id);
  while (set.size > MAX_IDS) set.delete(set.values().next().value!);
}

export function usage(value: unknown): InnerLoopUsage | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const count = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null;
  return { inputTokens: count(v.inputTokens), outputTokens: count(v.outputTokens), costUsd: count(v.costUsd) };
}

export function frozen(message: InnerLoopMessage): Readonly<InnerLoopMessage> {
  const copy = structuredClone(message);
  Object.freeze(copy.origin.sources);
  Object.freeze(copy.origin.labels);
  Object.freeze(copy.origin);
  return Object.freeze(copy);
}

export function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => { signal.removeEventListener('abort', abort); reject(new DOMException('Inner loop cancelled', 'AbortError')); };
    if (signal.aborted) { void promise.catch(() => {}); abort(); return; }
    signal.addEventListener('abort', abort, { once: true });
    void promise.then(value => { signal.removeEventListener('abort', abort); resolve(value); }, error => {
      signal.removeEventListener('abort', abort); reject(error);
    });
  });
}
