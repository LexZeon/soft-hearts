// Judging "it does not wait" and "it comes back" without reading a clock (2026-12-24): a bound in milliseconds measures the machine's
// load as much as the code. How fast something is belongs to scripts/dev/speed.ts (量基线), not to a test.
import assert from 'node:assert/strict';
import vm from 'node:vm';

/**
 * A synchronous piece of work that must come back at all (a pattern that backtracks without end never does). The limit only ends such a
 * hang: a busy machine cannot reach it. A test's own timeout cannot do this, the loop blocks the timer; this one interrupts it.
 */
export function finishes(work: () => unknown, what: string): void {
  try { vm.runInNewContext('work()', { work }, { timeout: 60_000 }); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') assert.fail(`${what}: never came back`);
    throw error;
  }
}

/** Lets everything that does not wait on a clock happen (works with mocked setTimeout: setImmediate stays real). */
export async function turns(count = 20): Promise<void> {
  for (let i = 0; i < count; i++) await new Promise(resolve => setImmediate(resolve));
}

/** Whether a promise has settled by now, to be read after turns(). */
export function watched<T>(promise: Promise<T>): { done: boolean; promise: Promise<T> } {
  const state = { done: false, promise };
  void promise.then(() => { state.done = true; }, () => { state.done = true; });
  return state;
}
