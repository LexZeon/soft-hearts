/**
 * I-302 (docs/claude/2026-12-25-more-i302.md): her character in the idle model. The same learned idle, played bigger or smaller and
 * quicker or slower: the offsets of her head, neck, upper body, hips and arms times `size`, its clock times `pace`. Every offset is on
 * the standard targets every model is driven by, so it holds for any model. Arms get less of a bigger size (they can meet her body).
 * A change eases over about a second; at 1 and 1 the idle's own sample is handed back itself. Pure.
 */
import type { PoseTargets } from './generator';

export interface IdleStyle { size: number; pace: number }
export const IDLE_STYLE = Object.freeze({ size: [0.6, 1.5], pace: [0.75, 1.3], armsMost: 1.15, easeS: 0.5 } as const);

const within = (n: number, [low, high]: readonly [number, number]) => Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : 1;
/** Every number in it times `k` (a turn, or an arm's two turns). */
const times = <T extends object>(v: T, k: number): T =>
  Object.fromEntries(Object.entries(v).map(([key, n]) => [key, typeof n === 'number' ? n * k : n && typeof n === 'object' ? times(n as object, k) : n])) as T;

export class IdleCharacter {
  private goalSize = 1;
  private goalPace = 1;
  size = 1;
  pace = 1;
  set(style: IdleStyle | null): void {
    this.goalSize = style ? within(style.size, IDLE_STYLE.size) : 1;
    this.goalPace = style ? within(style.pace, IDLE_STYLE.pace) : 1;
  }
  /** `held` (待机定格, the same pose on every model): the idle as it is, at once. */
  frame(dt: number, held = false): void {
    if (held) { this.size = 1; this.pace = 1; return; }
    const k = 1 - Math.exp(-Math.max(0, dt) / IDLE_STYLE.easeS);
    const step = (from: number, to: number) => Math.abs(to - from) < 1e-3 ? to : from + (to - from) * k;
    this.size = step(this.size, this.goalSize); this.pace = step(this.pace, this.goalPace);
  }
  sized(sample: PoseTargets): PoseTargets {
    const s = this.size;
    if (s === 1) return sample;
    const arms = Math.min(s, IDLE_STYLE.armsMost);
    return { ...sample, torso: times(sample.torso, s), neck: times(sample.neck, s), head: times(sample.head, s), pelvis: times(sample.pelvis, s),
      ...(sample.hips ? { hips: times(sample.hips, s) } : {}),
      ...(sample.armRot ? { armRot: { left: times(sample.armRot.left, arms), right: times(sample.armRot.right, arms) } } : {}) };
  }
}
