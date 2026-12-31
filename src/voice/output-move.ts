/**
 * 2026-12-23 (docs/claude/2026-12-23-review-c626-output.md): she is about to speak while her voice is on its way to an output that is still opening. Where does she begin?
 *
 * On the output she is on now, unless that one does not carry her. The device list cannot say so: while an output opens, the browser's one audio thread answers nobody,
 * so what was known before the opening is all it says, and an output pulled out since then still counts as there. What does say it, without asking anybody, is the clock
 * of the context: the device under it moves it, and it stands when that device is gone. Nothing is lost by waiting on a clock that stands (what would be scheduled on
 * it does not sound either), and the wait is over the moment it goes again.
 *
 * Pure: the clock, the timers and the three questions are injected.
 */
import type { AudioOutputTimers } from './output-parts';

/** One look at the clock: longer than the buffer of any output (3–30 ms), so a healthy one is seen going at the first look. */
export const MOVE_LOOK_MS = 40;
/**
 * Seen going this many times in a row. After half a minute without a sound the browser closes the output and moves the clock by itself, and it still does for a moment
 * after the first sound (her wake tone), until it has asked for the output again: one look can fall into that moment, two cannot.
 */
export const MOVE_LOOKS = 2;

export interface MoveWait {
  now(): number;
  timers: AudioOutputTimers;
  /** Ends when she is on the wanted output, or the move is given up. Never rejects. */
  move: Promise<unknown>;
  /** The short wait every move is given, and the longest wait when the present output does not carry her. */
  graceMs: number;
  limitMs: number;
  /** The context's own time (s). */
  time(): number;
  /** The clock may be believed: nothing says that the present output is gone. */
  here(): boolean;
  /** This context is not the window's any more: waiting on it is over. */
  over(): boolean;
}

/** Resolves when the move is done, or the present output is seen carrying her, or after the limit. */
export async function untilCarried(wait: MoveWait): Promise<void> {
  let done = false;
  const move = wait.move.then(() => { done = true; }, () => { done = true; });
  const within = (ms: number) => new Promise<void>(resolve => { const timer = wait.timers.set(resolve, ms); void move.then(() => { wait.timers.clear(timer); resolve(); }); });
  await within(wait.graceMs);
  const until = wait.now() + wait.limitMs;
  for (let going = 0; !done && !wait.over() && wait.now() < until;) {
    const from = wait.time();
    await within(MOVE_LOOK_MS);
    going = wait.time() > from ? going + 1 : 0;
    if (going >= MOVE_LOOKS && wait.here()) return;
  }
}
