import assert from 'node:assert/strict';

/** Waits for a real condition. It ends the moment the condition holds, so the limit costs nothing when things work;
 *  a busy machine (the whole suite at once) needs far more than the two or three seconds these waits used to allow,
 *  and a wait that gives up must say what it was waiting for instead of letting a later line fail oddly.
 *  The limit is kept by the clock, never by counting turns (on a busy machine each turn takes longer, so a count is no limit).
 *  The timer and the clock are taken when this file loads: a test that fakes them later does not freeze the wait. */
const later = setTimeout, cancel = clearTimeout, clock = performance.now.bind(performance);

export async function until(check: () => unknown, what = String(check), limitMs = 60_000): Promise<void> {
  for (const end = clock() + limitMs; ;) {
    let seen = check();
    if (seen instanceof Promise) seen = await seen;
    if (seen) return;
    if (clock() > end) assert.fail(`waited ${limitMs} ms for: ${what}`); // an AssertionError: the mutation check counts only those
    await new Promise(resolve => later(resolve, 5));
  }
}

/** `work`, or `late` when it has not settled in time: a hung test says so instead of standing still. The timer is cleared either way. */
export function within<T, L = 'still waiting'>(work: Promise<T>, limitMs = 60_000, late = 'still waiting' as L): Promise<T | L> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([work, new Promise<L>(resolve => { timer = later(() => resolve(late), limitMs); })]).finally(() => cancel(timer));
}
