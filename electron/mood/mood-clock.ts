/**
 * Her mood's clock (docs/claude/2026-12-24-review-c641-mood.md). Her times are saved and compared with other saved times, so they are wall
 * times; but the wall clock can be put back or ahead under her. Each reading is checked against a clock nobody sets (the time since the
 * computer started, sleep included): when the two disagree, `moved` hears by how much before the reading is given out, and every time of hers
 * goes along (shared/foundation/mood-clock.ts). So a clock put back does not hold her still, and one put ahead does not give her a day.
 *   asleep for a night          both clocks moved: a night passed
 *   put back / ahead            only the wall clock moved: nothing passed but the second in between
 *   one of the two is late      after a wake one may be read before the other has caught up: moved, and at the next reading moved back
 *   changed while she was shut  nothing to check against: a file from "later" is read as saved just now, one from earlier as that long ago
 */
import os from 'node:os';
import { CLOCK_MOVED_MS, moveMoodTimes } from '../../shared/foundation/mood-clock';
import type { MoodState } from '../../shared/foundation/mood';

/** Under CLOCK_MOVED_MS, her own "never backwards" covers a step back (advanceMood). */
export { CLOCK_MOVED_MS };
/** Milliseconds since the computer started. It counts the time asleep on Windows, macOS and Linux (performance.now() may not). */
export const systemUptimeMs = (): number => os.uptime() * 1_000;
const systemNow = Date.now;
/** The system's own clock comes with its uptime; a clock of the caller's (a test, a replayed day) has none unless one is given. */
export const uptimeFor = (clock: () => number): (() => number) | null => clock === systemNow ? systemUptimeMs : null;

/** Keeps times of its own that stand beside hers. */
export interface ClockFollower { clockMoved(by: number): void }

export class MoodClock {
  private last: { wall: number; up: number | null } | null = null;
  /** `from`: what the old clock would have said, `to`: what the new one said, for the last few moves. */
  private readonly moves: { from: number; to: number }[] = [];
  constructor(private readonly wall: () => number, private readonly uptime: (() => number) | null, private readonly moved: (by: number) => void) {}

  readonly now = (): number => {
    const wall = this.wall(), up = this.up(), last = this.last;
    this.last = { wall, up };
    if (!last || !Number.isFinite(wall)) return wall;
    const passed = wall - last.wall;
    // Without a clock to check against, only going back is known to be a change.
    const real = up !== null && last.up !== null && up >= last.up ? up - last.up : Math.max(0, passed);
    if (Math.abs(passed - real) >= CLOCK_MOVED_MS) {
      const from = Math.round(last.wall + real);
      this.moves.push({ from, to: wall });
      if (this.moves.length > 8) this.moves.shift();
      this.moved(wall - from);
    }
    return wall;
  };
  private up(): number | null { try { const at = this.uptime?.(); return typeof at === 'number' && Number.isFinite(at) ? at : null; } catch { return null; } }

  /**
   * A time someone else noted in this run (when a line of hers was said, a claim), as her times stand now. Between two moves the clock showed one
   * stretch of hours: the time is from the latest stretch that has it. (Put back an hour and an hour later the same hour comes again: read as
   * the second, unless `hers` knows it as an earlier one: a turn she paid for is on her list to the millisecond.)
   */
  asOf(at: number, hers?: (at: number) => boolean): number {
    const now = this.now(), moves = this.moves, found: number[] = [];
    for (let i = moves.length; i >= 0; i--)
      if (at >= (i ? moves[i - 1].to : -Infinity) && at <= (moves[i]?.from ?? now)) found.push(moves.slice(i).reduce((sum, move) => sum + move.to - move.from, at));
    return (hers && found.find(hers)) ?? found[0] ?? at;
  }
}

/** Whether her state keeps a turn to speak of that very time: what `asOf` is asked with for a claim. */
export const turnOf = (state: MoodState | undefined) => (at: number): boolean => !!state && (state.lastSpeechAt === at || state.touchCueAt === at || state.speechTimes.includes(at) || !!state.touchAnswers?.includes(at));

/** One character's state as the file had it. Saved "later" than now (the clock was put back while she was shut): it counts as saved just now. (Later than any date: no time at all, mood-saved.ts.) */
export function sinceSaved(restore: (at: number) => MoodState, savedAt: unknown, now: number): MoodState {
  const at = typeof savedAt === 'number' && savedAt > now && savedAt <= 8.64e15 ? savedAt : now, state = restore(at);
  moveMoodTimes(state, now - at);
  return state;
}
