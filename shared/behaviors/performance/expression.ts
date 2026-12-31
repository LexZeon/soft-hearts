/**
 * 表演层 (I-290 step 1): an asked expression as a short scene, not one face.
 *  - The face: the expression's own rise and release (the showcase's timing, performer.ts EXPRESSION_TIMING), plus a follow-through (a
 *    hair past its peak, then back), a tail for the smiles (they fall to a share and the rest lingers), and a seeded variation of its
 *    timing and strength (no two the same).
 *  - The face's parts in order: brows and eyes first and the mouth after, except the smiles, where the mouth leads and the eyes come
 *    after it (a real smile reaches the eyes a little later). The stage evaluates the expression at a shifted time per part.
 *  - The body: a small move of the head and upper body that goes with it (PERFORMANCE_KNOBS.expressionBody), with anticipation and a
 *    settle, through the chain (head before chest).
 * Pure.
 */
import type { BeatShape } from './envelope';
import { PERFORMANCE_KNOBS } from './knobs';
import { seeded, vary, type SceneBeat } from './scene';

export type FacePart = 'brows' | 'eyes' | 'lids' | 'mouth';
/** Expressions whose mouth leads (smiles). */
export const SMILES: ReadonlySet<string> = new Set(['confirm-smile', 'warm-smile', 'laugh', 'content', 'shy']);
const DEG = Math.PI / 180;

/** How late each part of the face moves for this expression (s). */
export function faceLag(name: string, part: FacePart, lagScale = 1): number {
  const k = PERFORMANCE_KNOBS, scale = Number.isFinite(lagScale) ? lagScale : 1;
  const own = k.order[name]?.[part];
  if (own !== undefined && Number.isFinite(own)) return scale * Math.max(0, own);
  if (SMILES.has(name)) return scale * (part === 'mouth' ? k.smileOrder.mouth : part === 'brows' ? k.smileOrder.brows : k.smileOrder.eyes);
  return scale * (part === 'mouth' ? k.chain.mouth : part === 'lids' ? k.chain.lids : part === 'brows' ? k.chain.brows : k.chain.eyes);
}

export interface ExpressionPlan {
  /** The face's curve (the face share, 0..~1.08). */
  face: BeatShape;
  /** The face's strength multiplier (the seeded variation; exactly 1 for a steady expression). */
  gain: number;
  /** The body's beats (already scaled by the mood's amplitude). */
  body: SceneBeat[];
}

/**
 * The plan for one expression: `timing` its rise (the onset asked for), hold and release; `seed` this show's own variation; `amp` the
 * mood's amplitude (1: as written).
 */
export function expressionPlan(name: string, timing: { rise: number; hold: number; release: number }, seed: number, amp = 1): ExpressionPlan {
  const k = PERFORMANCE_KNOBS, random = seeded(seed), smile = SMILES.has(name);
  const speed = vary(random, k.variation.timing), bodyGain = vary(random, k.variation.amplitude), side = random() < 0.5 ? 1 : -1;
  // A steady expression (PERFORMANCE_KNOBS.envelope.steady: the pout, held through a whole line) shows exactly the strength she asked for: no
  // random weaker or stronger, no overshoot. Its timing and body still vary.
  const steady = k.envelope.steady.includes(name), gain = steady ? 1 : bodyGain;
  // A quick onset is 後詰め (off the mark, settling into place), a slow one even (R-anime 第 3 条); a smile releases slower (第 9 条).
  const riseEase = timing.rise < 0.5 ? 'out' as const : 'both' as const;
  const face: BeatShape = { rise: timing.rise * speed, riseEase, hold: timing.hold, release: timing.release * speed * (smile ? k.smileTail.releaseScale : 1), overshoot: steady ? 0 : k.envelope.overshoot, settleS: k.envelope.settleS,
    tail: smile ? { level: k.smileTail.level, s: k.smileTail.tailS } : null };
  const spec = k.expressionBody[name], a = (Number.isFinite(amp) ? amp : 1) * bodyGain;
  const body: SceneBeat[] = spec ? [{ at: 0, to: { headPitch: spec.head * DEG * a, headRoll: spec.roll * DEG * a * side, headYaw: spec.yaw * DEG * a * side, chestPitch: spec.chest * DEG * a },
    shape: { rise: Math.max(0.25, timing.rise * speed * 1.1), riseEase, hold: timing.hold, release: timing.release * speed * 1.2, overshoot: k.envelope.overshoot, settleS: k.envelope.settleS,
      anticipation: k.envelope.anticipation, anticipationS: k.envelope.anticipationS, settle: k.envelope.settle } }] : [];
  return { face, gain, body };
}
