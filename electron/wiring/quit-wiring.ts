// Before quitting (wiring rewrite step 5b, docs/claude/2026-11-17-wiring-step-5b.md): what every part does when the app quits, as two
// ordered lists electron/main.ts gives (wireQuit). The quit steps run on every before-quit, in order: each part stops, disposes or holds
// the quit (a step calls event.preventDefault() while something it owns still has to end; the app quits again when it has). The flush
// steps run once, from holdForFlush, after the quit steps above it disposed what could still write: first the chats in flight get their
// time (≤3 s), then a conversion still saving, then the settings, her conversation, the stores; in all 15 s at most (foundation/quit-wait/flush.ts).
// Windows ending the session never comes here: wireSessionEnd. A part that needs another quit step writes it in its
// file (electron/wiring/<part>-cleanup-wiring.ts or its wiring file) and adds it to the list. The wiring golden reads both lists in place
// (order.beforeQuit).
// No module-level side effects: nothing here runs before electron/main.ts has set the profile folder (app.setPath('userData')).
import { app, BrowserWindow } from 'electron';
import { lastWrites } from '../foundation/at-once';
import { closeSilentWindows } from '../foundation/page-life/closing';
import { FLUSH_LIMITS, flushWithin } from '../foundation/quit-wait/flush';
import { runMs } from '../../shared/foundation/run-clock';
import { QUIT_SETTLE_LIMIT_MS, settleWithin } from '../foundation/settle-within';
import { companion } from './brain-wiring';
import { stepAs } from './parts-wiring';

/** A quit step: called with the before-quit event, on every before-quit. */
export type QuitStep = (event: { preventDefault(): void }) => void;
/** A flush step: run once, in order, each awaited. */
export type FlushStep = () => void | Promise<void>;

let quitSteps: readonly QuitStep[] = [];
let flushSteps: readonly FlushStep[] = [];
/** The app is quitting: the control window's close quits instead of hiding; the parts read it (the table's exiting). */
export let exiting = false;
let flushedCompanion = false;
let flushingCompanion = false;
let flushStartedAt = 0;
/** A store did not come back: nothing more is waited for, and the process is ended on 'quit'. */
let gaveUp = false;

/** electron/main.ts gives the two lists once, where its before-quit listener was registered. */
export function wireQuit(steps: readonly QuitStep[], flush: readonly FlushStep[]): void {
  // Overhaul step 7: each step runs as its unit's cleanup (always; a throw or a rejected flush is caught and the next one runs: steps-wiring.ts).
  quitSteps = Object.freeze([...steps].map(step => stepAs(step, 'cleanup')));
  // Each flush step has stores of its own: one that fails is reported and does not keep the ones after it unwritten.
  const reported = (step: FlushStep): FlushStep => async () => { try { await step(); } catch (error) { console.error('Private companion state could not be flushed:', error); } };
  flushSteps = Object.freeze([...flush].map(step => reported(stepAs(step, 'cleanup'))));
  app.on("before-quit", event => {
    for (const step of quitSteps) step(event);
    if (!event.defaultPrevented) closeSilentWindows(() => BrowserWindow.getAllWindows()); // the windows are asked to close now; a stuck page would never answer
  });
}

/** Quit step (trunk): from here on the app is exiting. */
export function markExiting(): void {
  exiting = true;
}
/** Quit step (trunk): while her conversation has not been flushed, the quit waits; the flush steps run once, then the app quits again. */
export function holdForFlush(event: { preventDefault(): void }): void {
  if (companion && !flushedCompanion) {
    event.preventDefault();
    if (!flushingCompanion) {
      flushingCompanion = true;
      flushStartedAt = runMs();
      // Aborting providers settles their pending text writes before closing the archive.
      void (async () => {
        // Then whatever any store is still writing (a setting of its own file, a card): the process ends in the middle of it otherwise.
        if (await flushWithin(flushSteps, () => lastWrites.settled())) return;
        gaveUp = true;
        console.error('Quitting without waiting any longer: a write did not come back.');
        app.once('quit', () => { process.kill(process.pid, 'SIGKILL'); }); // the app's own ending waits for the disk too, without a limit
      })().catch(error => console.error('Private companion state could not be flushed:', error))
        .finally(() => { flushedCompanion = true; app.quit(); });
    }
  }
}

/**
 * electron/main.ts gives it once: what has to end again after the windows closed. A change a page sends as it is being closed (the last move
 * of a slider, c648-5) reaches the host after every store was flushed; 'will-quit' is held until `late` (the queue such a change waits in) and
 * the writes under way have ended, at most 1.5 s and never past what the whole quit may wait (FLUSH_LIMITS.allMs, counted from the flush).
 */
export function wireLastSave(late: FlushStep): void {
  let waited = false;
  app.on('will-quit', event => {
    const left = FLUSH_LIMITS.allMs - (runMs() - flushStartedAt);
    if (waited || gaveUp || !flushedCompanion || left <= 0) return;
    waited = true;
    event.preventDefault();
    // exit, not quit: the windows are gone, the quit steps have run.
    void settleWithin((async () => { await late(); await lastWrites.settled(); })(), Math.min(QUIT_SETTLE_LIMIT_MS, left)).then(() => { app.exit(0); });
  });
}

let sessionEnded = false;
/**
 * Windows shuts down, restarts or signs the user out: before-quit never comes, and the process is gone when these listeners return (I-022, c643-19).
 * `note` writes the stop; then every flush step runs with the writes done at once (electron/foundation/at-once.ts), none waiting for another:
 * all that needs no turn of the event loop is on the disk before Windows has its answer.
 */
export function wireSessionEnd(windows: readonly BrowserWindow[], note: () => void): void {
  for (const win of windows) win.on('session-end', () => {
    if (sessionEnded) return;
    sessionEnded = exiting = true;
    lastWrites.begin();
    note();
    for (const step of flushSteps) void step();
  });
}
