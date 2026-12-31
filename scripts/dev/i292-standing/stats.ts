/** I-292: what the frames of ./loop.ts say, in words a person would use: how far, how often, how much of the time she stands straight. */
import { Quaternion } from 'three';
import type { StandFrame } from './loop';

const DEG = 180 / Math.PI;
export const r1 = (x: number) => Math.round(x * 10) / 10;
const sorted = (v: number[]) => [...v].sort((a, b) => a - b);
export const quantile = (v: number[], p: number) => { const s = sorted(v); return s.length ? s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))] : NaN; };
/** The 5–95 % span (a single swing does not make the number). */
export const span = (v: number[]) => quantile(v, 0.95) - quantile(v, 0.05);

/**
 * "Straight": her hips over the middle of her feet (within 12 mm at 1.6 m), hip line and shoulder line level (2°, 1.5°), both knees alike
 * (3°) and her head upright (2.5°). All at once: what a person reads as standing like a post.
 */
export const straight = (f: StandFrame) => Math.abs(f.hipX) < 12 && Math.abs(f.pelvisTilt) < 2 && Math.abs(f.shoulderTilt) < 1.5 && Math.abs(f.kneeL - f.kneeR) < 3 && Math.abs(f.headTilt) < 2.5;

/** Weight changes: her hips settle on another side: past ±15 mm one way after having been past it the other way (or after the middle). */
export function weightChanges(frames: readonly StandFrame[], edge = 15): number[] {
  let side = 0; const at: number[] = [];
  for (const f of frames) { const now = f.hipX > edge ? 1 : f.hipX < -edge ? -1 : 0; if (now !== 0 && now !== side) { if (side !== 0 || at.length === 0) at.push(f.t); side = now; } }
  return at;
}
/** R29's unexpected step (deg): the largest over the tracked bones, and which frame. */
export function unexpected(frames: readonly StandFrame[]): { worst: number; t: number; bone: number } {
  const s = new Quaternion(), l = new Quaternion(), inv = new Quaternion(); let worst = 0, t = 0, bone = -1;
  for (let i = 2; i < frames.length; i++) for (let b = 0; b < frames[i].turns.length; b++) {
    s.copy(frames[i].turns[b]).multiply(inv.copy(frames[i - 1].turns[b]).invert());
    l.copy(frames[i - 1].turns[b]).multiply(inv.copy(frames[i - 2].turns[b]).invert());
    const v = s.angleTo(l) * DEG; if (v > worst) { worst = v; t = frames[i].t; bone = b; }
  }
  return { worst, t, bone };
}
/** How far any ankle or toe strays from where it was at the start (mm, on the floor). */
export function footDrift(frames: readonly StandFrame[]): number {
  let worst = 0; const a = frames[0].feet;
  for (const f of frames) for (let k = 0; k < 4; k++) worst = Math.max(worst, Math.hypot(f.feet[k * 3] - a[k * 3], f.feet[k * 3 + 2] - a[k * 3 + 2]) || 0);
  return worst;
}
export function describe(frames: readonly StandFrame[]) {
  const of = (g: (f: StandFrame) => number) => frames.map(g), minutes = (frames[frames.length - 1].t - frames[0].t) / 60, changes = weightChanges(frames);
  const mid = (g: (f: StandFrame) => number) => r1(quantile(of(g), 0.5)), wide = (g: (f: StandFrame) => number) => r1(span(of(g))), far = (g: (f: StandFrame) => number) => r1(quantile(of(f => Math.abs(g(f))), 0.95));
  const hand = (side: 'handL' | 'handR') => { const v = [0, 1, 2].map(k => span(of(f => f[side][k]))); return r1(Math.hypot(...v)); };
  return {
    straightPct: r1(100 * frames.filter(straight).length / frames.length), weightChangesPerMin: r1(changes.length / Math.max(minutes, 1e-9)),
    hipXFar: far(f => f.hipX), hipXSpan: wide(f => f.hipX), hipZMid: mid(f => f.hipZ), pelvisTiltFar: far(f => f.pelvisTilt), shoulderTiltFar: far(f => f.shoulderTilt), kneeDiffFar: far(f => f.kneeL - f.kneeR),
    leanMid: mid(f => f.lean), leanSpan: wide(f => f.lean), chestYawSpan: wide(f => f.chestYaw), headTiltFar: far(f => f.headTilt), headTurnSpan: wide(f => f.headYaw), headNodSpan: wide(f => f.headPitch),
    handLTravel: hand('handL'), handRTravel: hand('handR'), footDrift: r1(footDrift(frames)), unexpected: Math.round(unexpected(frames).worst * 1000) / 1000,
  };
}
