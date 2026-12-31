/**
 * 表演层 (I-290 step 1): the face's parts in order and the smile's tail, for faces that come as a value per frame (her reply's beats,
 * played by the showcase performer), where the scene cannot be evaluated at another time.
 *  - `DelayLine`: what a value was `lag` seconds ago (linear between frames; the first value before it has any history): the mouth of a
 *    beat comes a little after its brows and eyes. A delay never jumps: it replays a continuous curve later.
 *  - `SmileTail`: a smile that falls lingers: the shown value falls only to what the goal is plus what remains of a slow fade of the drop.
 * These hand goals to the figure's own slot springs (intent-layer.ts); nothing here is a spring.
 * Pure.
 */
import type { MorphSlot } from '../../actions';
import { mouthRoleOfName } from '../part-mix/mouth';
import { PERFORMANCE_KNOBS } from './knobs';
import type { FacePart } from './expression';

const BROWS: ReadonlySet<string> = new Set(['browUp', 'sad', 'angry']);
const LIDS: ReadonlySet<string> = new Set(['blink', 'blinkLeft', 'blinkRight']);
const MOUTH: ReadonlySet<string> = new Set(['a', 'i', 'u', 'e', 'o', 'mouthSmile', 'mouthPucker']);
/** The part a slot belongs to; null: not moved in time (the blush is an overlay with its own follower). */
export function slotPart(slot: MorphSlot): FacePart | null {
  if (slot === 'shy') return null;
  return BROWS.has(slot) ? 'brows' : LIDS.has(slot) ? 'lids' : MOUTH.has(slot) ? 'mouth' : 'eyes';
}
/** A named shape's part: a mouth shape by its role, anything else with the eyes. */
export const namedPart = (name: string): FacePart => mouthRoleOfName(name) ? 'mouth' : 'eyes';
/** The slots that keep a tail when they fall. */
export const SMILE_SLOTS: ReadonlySet<string> = new Set(['mouthSmile', 'smileEyes']);

export class DelayLine {
  private times: number[] = [];
  private values: number[] = [];
  constructor(private readonly keepS = 1) {}
  push(t: number, value: number): void {
    this.times.push(t); this.values.push(Number.isFinite(value) ? value : 0);
    while (this.times.length > 2 && this.times[1] < t - this.keepS) { this.times.shift(); this.values.shift(); }
  }
  /** The value at time `t` (after the newest: the newest; before the oldest: the oldest). */
  at(t: number): number {
    const n = this.times.length;
    if (!n) return 0;
    if (t >= this.times[n - 1]) return this.values[n - 1];
    if (t <= this.times[0]) return this.values[0];
    let i = n - 1;
    while (i > 0 && this.times[i - 1] > t) i--;
    const t0 = this.times[i - 1], t1 = this.times[i], u = t1 > t0 ? (t - t0) / (t1 - t0) : 1;
    return this.values[i - 1] + (this.values[i] - this.values[i - 1]) * u;
  }
}

/** A per-key set of delay lines: values in, each key read back at its own lag. Keys not seen for a while are dropped when they rest at 0. */
export class FaceDelay {
  private t = 0;
  private last = 0;
  private readonly lines = new Map<string, DelayLine>();
  step(dt: number): void { this.last = this.t; this.t += Number.isFinite(dt) ? Math.min(0.25, Math.max(0, dt)) : 0; }
  /** `value` now for `key`; returns it as it was `lag` s ago. */
  through(key: string, value: number, lag: number): number {
    let line = this.lines.get(key);
    // A key new this frame was nothing on the frame before (so its first frames are delayed too).
    if (!line) { this.lines.set(key, line = new DelayLine(1)); line.push(this.last < this.t ? this.last : this.t - 1e-3, 0); }
    line.push(this.t, value);
    return lag > 0 ? line.at(this.t - lag) : value;
  }
  /** Keys absent this frame: their lines are fed 0 (so a beat's mouth that ended still plays out its last `lag`). Returns what they show. */
  rest(seen: ReadonlySet<string>, lagOf: (key: string) => number): Map<string, number> {
    const out = new Map<string, number>();
    for (const [key, line] of this.lines) if (!seen.has(key)) {
      line.push(this.t, 0);
      const v = line.at(this.t - lagOf(key));
      if (v > 1e-6) out.set(key, v); else if (line.at(this.t - 1) === 0) this.lines.delete(key);
    }
    return out;
  }
  /** Some key still has a line (its delay is playing out, or it has not rested at 0 for a second yet). */
  get busy(): boolean { return this.lines.size > 0; }
  reset(): void { this.lines.clear(); }
}

export class SmileTail {
  private readonly drop = new Map<string, number>();
  /** The shown value for `key` whose goal is `goal` this frame (`dt` s since the last). */
  through(key: string, goal: number, dt: number): number {
    const g = Number.isFinite(goal) ? Math.max(0, goal) : 0, { level, tailS } = PERFORMANCE_KNOBS.smileTail;
    const before = this.drop.get(key) ?? 0, step = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    // What lingers above the goal fades on the tail's time; a rise above it takes the goal again.
    const lingering = before * Math.exp(-step / Math.max(0.05, tailS / 3));
    const shown = Math.max(g, g + lingering);
    this.drop.set(key, shown - g);
    return shown;
  }
  /** The goal fell by `by` this frame: `level` of it lingers. */
  fell(key: string, by: number): void { if (by > 0) this.drop.set(key, (this.drop.get(key) ?? 0) + by * PERFORMANCE_KNOBS.smileTail.level); }
  reset(): void { this.drop.clear(); }
}
