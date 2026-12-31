// 她的一天 (I-287 step 1j, docs/claude/2026-12-11-i287-step1j-unwitnessed-time.md): time the small ledger did not see for itself is a hole, and time the
// app's own clock did not run is time the app was not running. Pure: every time comes in, nothing is read or written.
//  - Across runs (the shared gate only: the master switch and 「允许记录」): while that gate is off or not known nothing of hers may be written, so where
//    the ledger stopped seeing is kept outside her files, as one number in the app's own run record (shared/foundation/app-session.ts `witnessedUntil`,
//    written with the "still here" beat and the stop; carried over by a run that never saw it). The next run reads it at its first second the gate is on:
//      * the previous run saw to its end (within UNKNOWN_IS_OFF_MS): the closed stretch is noted as before, and only this run's own start (from when it
//        began to that second) is a hole, when it is longer than the same tolerance (the profile is read a few seconds after the start);
//      * it did not: from that moment to now is a hole, closed stretch and all (what the gate said while the app was closed is not known either);
//      * the record does not say (an older app wrote it): believed to its end, as before.
//    A run that begins off reaches its off stretch back the same way (OffWatch.reachBack). Her own switch has its own hole (switch.ts); the two are
//    a union: the shared one is never added inside hers (off-stretch.ts resumeEveryone skips her while she is off) and never cuts hers short.
//  - Within a run: two ticks further apart than knobs.live.stallSeconds, both reading the gate on, is a stretch the app was not running (the computer slept
//    with the app open, or the clock jumped ahead): noted as a closed stretch, the path the app being closed takes, never "asleep" or "locked" (that is
//    only said while 「知道你是不是在忙」 is on, and only from what it saw). One end off or not known is a hole instead (off-stretch.ts OffWatch).
import type { LastStop } from '../../../shared/foundation/app-session';
import type { Span } from '../../../shared/memory/her-day/types';
import { UNKNOWN_IS_OFF_MS, type OffResume } from './off-stretch';

/** What this run makes of the previous run's end and its own start. */
export interface PreviousRun {
  /** The previous run saw to its end: its closed stretch can be noted (the app's own stop record says it), and `begun` is where this run's own start begins. */
  watched: boolean;
  /** Where what nobody saw begins when it did not: its last witnessed moment (null: from the last thing each ledger knows). */
  from: number | null;
  /** When this run began (null: the clock went back since the stop, so it is not known). */
  begun: number | null;
  /** When the previous run stopped. */
  stoppedAt: number;
}

const time = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/** Reads the app's record of the previous run's end (null: there is none: nothing to say). */
export function previousRun(stop: LastStop | null, tolerance = UNKNOWN_IS_OFF_MS): PreviousRun | null {
  if (!stop || !Number.isFinite(stop.at)) return null;
  const begun = stop.clockBack || !Number.isFinite(stop.closedMs) ? null : stop.at + stop.closedMs;
  const seen = stop.witnessedUntil;
  // An older app wrote the record: believed to its end, as before (that is also how every record looked before the field existed).
  if (seen === undefined) return { watched: true, from: stop.at, begun, stoppedAt: stop.at };
  const watched = time(seen) && stop.at - seen <= tolerance;
  return { watched, from: watched ? stop.at : time(seen) ? seen : null, begun, stoppedAt: stop.at };
}

/**
 * At the first second of this run the gate reads on: the hole to cover for every character, or null. `now` is that second. When the previous run saw to its
 * end, only this run's own start is left, and only when it is longer than the tolerance.
 */
export function startResume(previous: PreviousRun | null, now: number, tolerance = UNKNOWN_IS_OFF_MS): OffResume | null {
  if (!previous) return null;
  if (!previous.watched) return { from: previous.from, to: now };
  return previous.begun !== null && now - previous.begun > tolerance ? { from: previous.begun, to: now } : null;
}

/**
 * A run that begins with the gate off: from where its off stretch reaches back. When the previous run saw to its end the closed stretch is not noted (a
 * run that begins off never notes it), so the hole reaches back to the stop; otherwise to where the previous run stopped seeing.
 */
export function offReachesBack(previous: PreviousRun | null): number | null | undefined {
  if (!previous) return undefined;
  return previous.watched ? previous.stoppedAt : previous.from;
}

/**
 * Two ticks that both read the gate on, `last` and `now`: the stretch between them the app's clock did not run, when it is longer than `stallMs`
 * (null otherwise, and when the clock went back).
 */
export function stalled(last: number | null, now: number, stallMs: number): Span | null {
  if (last === null || !Number.isFinite(last) || !Number.isFinite(now) || !(stallMs > 0)) return null;
  return now - last > stallMs ? { from: Math.floor(last), to: Math.floor(now) } : null;
}

/** The earlier of two moments where null means "none". */
export const earlier = (a: number | null, b: number | null): number | null => (a === null ? b : b === null ? a : Math.min(a, b));
