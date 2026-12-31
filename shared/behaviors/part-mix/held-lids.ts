/**
 * Her eyes under a held expression (docs/claude/2026-12-21-eyes-shut-while-talking.md). A laugh squeezes her eyes shut for a moment; the smile
 * may stay on her mouth, cheeks and brows for a whole reply, but her eyes come back: open, smiling, looking at you. Before, a held laugh or a
 * held content face kept them shut to the end of the reply (up to 12 s), so she talked with closed eyes.
 *
 * Two halves, both pure:
 *  - when (`HeldLidsNow`): the expressions playing now say how far each has got: squeezing (`shut`), come back (`settled`), a sly look (`sly`).
 *    A new squeeze takes the lids at once, an older smile still falling does not hold them open.
 *  - how far (`restingLids`): the figure turns that into weights for its own face. The resting openness is a share of a shut eye, not a weight, so it
 *    looks the same on every model: a model whose smile eyes close only half (One) keeps what it had, nothing that was never shut is opened further.
 *    The whole smile is held to it (the expression's and her mood's together), so the sum stays clearly open.
 * Blinks are not in here: her one rhythm waits while she squeezes and goes on over the opened eyes.
 * Closed on purpose and never touched: a kiss, a hug, sleep, a yawn, tired lids, a hand on her face (`underHand`), a picked expression motion.
 */
import { PART_MIX_KNOBS, type PartMixKnobs } from './knobs';
import type { LidShares } from './lids-head';

export interface HeldLids {
  /** 0..1: how far a held smile's eyes have come back to their resting openness (0: as the shapes ask). */
  readonly settled: number;
  /** 0..1: an expression squeezes her eyes shut now (her natural blinks wait). */
  readonly shut: number;
  /** 0..1: a sly look: its lids stand at their own level (half lids, awake). */
  readonly sly: number;
  /** 0..1: she stares, startled (I-314): no blink of hers begins on it, or the wide eyes read as a sigh of relief. Absent: nobody does. */
  readonly awake?: number;
}
export const NO_HELD_LIDS: HeldLids = Object.freeze({ settled: 0, shut: 0, sly: 0 });

const clamp01 = (v: number) => Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
const S5 = (u: number) => { const x = clamp01(u); return x * x * x * (10 + x * (-15 + 6 * x)); };

/** How open an expression's squeezed eyes are again, `since` seconds after it began and with this rise (0 shut .. 1 back; zero speed at both ends). */
export const squeezeOpened = (since: number, riseS: number, knobs: PartMixKnobs = PART_MIX_KNOBS): number =>
  S5((since - riseS - knobs.squeezeHoldS) / Math.max(0.05, knobs.squeezeOpenS));

/** Gathers this frame's expressions (order does not matter). */
export class HeldLidsNow {
  private back = 0;
  private squeeze = 0;
  /** A squeezing expression (laugh, content): `opened` from `squeezeOpened`, `strength` how much of its envelope is up now (0..1). */
  squeezes(opened: number, strength: number): void { this.settles(opened); this.squeeze = Math.max(this.squeeze, clamp01(strength) * (1 - clamp01(opened))); }
  /** An expression whose eyes ease back by themselves (a warm smile's afterglow). */
  settles(opened: number): void { this.back = Math.max(this.back, clamp01(opened)); }
  read(sly: number): HeldLids { return { settled: Math.min(this.back, 1 - this.squeeze), shut: this.squeeze, sly: clamp01(sly) }; }
}

/** Two sources at once: whichever squeezes wins the lids, else whichever has come back. */
export function mergeHeldLids(a: HeldLids | undefined, b: HeldLids | undefined): HeldLids | undefined {
  if (!a || !b) return a ?? b;
  const shut = Math.max(a.shut, b.shut), awake = Math.max(a.awake ?? 0, b.awake ?? 0);
  return { settled: Math.min(Math.max(a.settled, b.settled), 1 - shut), shut, sly: Math.max(a.sly, b.sly), ...(awake > 0 ? { awake } : {}) };
}
/** Under your hand (a pat, a pinch she squints into; 0..1) her lids are the touch's: nothing here opens them. */
export const underHand = (held: HeldLids | undefined, hand: number): HeldLids | undefined => held && hand > 0 ? { ...held, settled: held.settled * (1 - clamp01(hand)) } : held;

/** Wide eyes hold a blink off from here on. */
const STARES = 0.3;
/** Her natural blinks wait from the first of the squeeze until her eyes are back (not from half way: a blink right on the opening read as a flutter). */
export const holdsBlinks = (held: { readonly shut: number; readonly awake?: number } | undefined): boolean => (held?.shut ?? 0) > 0.02 || (held?.awake ?? 0) > STARES;

/** A lid shape that closes at most this much of the eye never had her eyes shut: a held smile keeps it as it is (One's smile eyes). From `SHUTS` on it rests at the resting level, in between part way. */
const HALF_SHAPE = 0.5, SHUTS = 0.7;
/** Where a held smile's lids rest on a model whose smile eyes are `share` of a shut eye (a share of a shut eye itself). */
export function smileRestOn(share: number, knobs: PartMixKnobs = PART_MIX_KNOBS): number {
  const level = Math.min(knobs.smileLidsRest, share);
  return share - (share - level) * clamp01((share - HALF_SHAPE) / (SHUTS - HALF_SHAPE));
}

export interface LidAsk { readonly smileEyes: number; readonly jitome: number; readonly blink: number }
/**
 * The lid shapes' goals once `held` is counted. `asked`: the weights her writers ask (`blink`: an expression's own closure, not a natural
 * blink); `shares`: how much of a shut eye each shape is on this model (lids-head.ts lidShapeShare). A smile's eyes come back to
 * `smileLidsRest` (`smileOver`: eyes of their own laid over hers, smile-eyes.ts, have no half way and go altogether); a sly look stands at `slyLids`: its half-lid shape held to it, and what the model's shape does not reach added as closure.
 */
export function restingLids(asked: LidAsk, held: HeldLids, shares: LidShares & { readonly smileOver?: boolean }, knobs: PartMixKnobs = PART_MIX_KNOBS): LidAsk {
  const toward = (weight: number, share: number, level: number, by: number) => share > 0 ? weight + (Math.min(weight, level / share) - weight) * clamp01(by) : weight;
  const smileEyes = shares.smileOver ? asked.smileEyes * (1 - clamp01(held.settled)) : toward(asked.smileEyes, shares.smileEyes, smileRestOn(shares.smileEyes, knobs), held.settled);
  if (!(held.sly > 0)) return { smileEyes, jitome: asked.jitome, blink: asked.blink };
  const sly = clamp01(1.25 * held.sly), jitome = toward(asked.jitome, shares.jitome, knobs.slyLids, sly); // a beat's usual strength is about 0.8: that is a full sly look
  return { smileEyes, jitome, blink: Math.max(asked.blink, knobs.slyLids * sly - Math.max(shares.smileEyes * smileEyes, shares.jitome * jitome)) };
}
