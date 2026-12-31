/** I-292: her stance on the real frame loop (scripts/dev/i292-standing/loop.ts) for the tests: one run with the switch on or off, and what no frame of it may do. */
import assert from 'node:assert/strict';
import { Quaternion } from 'three';
import { setStanceOn } from '../../shared/behaviors/stance';
import { standRun } from '../../scripts/dev/i292-standing/run';
import { STAND_TRACKED, type StandFrame, type StandOptions, type StandScript } from '../../scripts/dev/i292-standing/loop';
import type { GeneEdit } from './unbound-gene';
import type { ListenModel } from './window-listen-run';

const DEG = 180 / Math.PI;
export const run = async (model: ListenModel, fps: number, script: StandScript, on: boolean, options: StandOptions & { edit?: GeneEdit } = {}) => {
  setStanceOn(on); try { return await standRun(model, fps, script, options); } finally { setStanceOn(null); }
};
/** The largest unexpected step (deg, R29) of each tracked bone. */
export function steps(frames: readonly StandFrame[]): number[] {
  const s = new Quaternion(), l = new Quaternion(), inv = new Quaternion(), top = frames[0].turns.map(() => 0);
  for (let i = 2; i < frames.length; i++) for (let b = 0; b < top.length; b++) {
    s.copy(frames[i].turns[b]).multiply(inv.copy(frames[i - 1].turns[b]).invert()); l.copy(frames[i - 1].turns[b]).multiply(inv.copy(frames[i - 2].turns[b]).invert());
    top[b] = Math.max(top[b], s.angleTo(l) * DEG);
  }
  return top;
}
export function noJump(on: readonly StandFrame[], off: readonly StandFrame[], fps: number, what: string) {
  const shown = (f: readonly StandFrame[]) => f.filter(x => x.t > 1.5), a = steps(shown(on)), b = steps(shown(off));
  a.forEach((v, i) => assert.ok(v <= Math.max(1.25 * b[i], fps === 60 ? 0.15 : 0.6), `${what}, ${fps} fps, ${STAND_TRACKED[i]}: ${v.toFixed(3)}° (without her stance ${b[i].toFixed(3)}°)`));
}
export const at = (frames: readonly StandFrame[], t: number) => frames.find(f => f.t >= t - 1e-6)!;
/** Her ankles on the floor (mm). */
export const ankles = (f: StandFrame) => [f.feet[0], f.feet[2], f.feet[3], f.feet[5]];
/** The largest change of an ankle's way from one frame to the next (mm): a whole soft step has 0.45 at 60 fps and 1.8 at 30, a foot put somewhere else has 20. */
export function ankleKick(frames: readonly StandFrame[]): number {
  let top = 0;
  for (let i = 2; i < frames.length; i++) if (frames[i].t > 1.5) for (const k of [0, 3]) top = Math.max(top, Math.hypot(...[0, 1, 2].map(c => frames[i].feet[k + c] - 2 * frames[i - 1].feet[k + c] + frames[i - 2].feet[k + c])));
  return top;
}
/** How far her hips were over a foot while it moved (1: right over its ankle, 0: between her feet or beyond the other one). */
export function loadedStep(frames: readonly StandFrame[]): number {
  let top = 0;
  for (let i = 1; i < frames.length; i++) if (frames[i].t > 1.5) for (const s of [0, 1]) {
    const now = frames[i].feet, was = frames[i - 1].feet;
    if (Math.hypot(now[s * 3] - was[s * 3], now[s * 3 + 2] - was[s * 3 + 2]) > 0.05) top = Math.max(top, (s ? -1 : 1) * frames[i].hipX / ((now[0] - now[3]) / 2));
  }
  return top;
}
