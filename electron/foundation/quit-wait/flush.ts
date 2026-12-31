// What the quit waits for, and for how long (docs/claude/2026-12-25-audit-c642-643-quit.md, c643-3). The flush steps run in their order, but one the
// disk never answers used to hold the quit for good, with the tray gone. Now it keeps the ones after it waiting for `stepMs` at most, then they run
// beside it (each has stores of its own); what is still being written when all have had their turn gets the rest of `allMs`. A slow disk still
// gets its writes through; one that is stuck does not keep the app.
// No Electron import: electron/wiring/quit-wiring.ts gives the steps.
import { runMs } from '../../../shared/foundation/run-clock';
import { settleWithin } from '../settle-within';

/** The longest a step takes by its own limits is 5 s (what a paid voice cost); 20 s is what the pretrial allows a whole quit (scripts/pretrial/quit-watch.mjs). */
export const FLUSH_LIMITS = { stepMs: 6_000, allMs: 15_000 } as const;

/**
 * Runs the steps, then `after` as one more; true when every one of them ended, false when the time ran out with one still going. `after` is what
 * is still being written once all have had their turn: it has the same limits, not a short wait of its own that a busy disk would miss.
 */
export async function flushWithin(steps: readonly (() => void | Promise<void>)[], after: () => void | Promise<void> = () => {}, limits: { readonly stepMs: number; readonly allMs: number } = FLUSH_LIMITS): Promise<boolean> {
  const started = runMs(), left = () => Math.max(0, limits.allMs - (runMs() - started)), going: Promise<void>[] = [];
  for (const step of [...steps, after]) {
    const run = (async () => { await step(); })();
    going.push(run);
    await settleWithin(run, Math.min(limits.stepMs, left()));
  }
  return await settleWithin(Promise.allSettled(going), left()) === 'settled';
}
