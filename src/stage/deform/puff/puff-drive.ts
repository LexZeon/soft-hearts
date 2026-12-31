/**
 * Tool "puff", what makes the cheeks swell: three things that already happen on her face, read only (docs/claude/2026-12-01-deform-puff.md).
 * Pure numbers, no three.js.
 *  - the cheek-puff action while it plays (her actions' 鼓腮, held by the face exclusive; a model that has its own cheekPuff shape plays that
 *    shape and this tool leaves it alone);
 *  - a pout (撅嘴, 生闷气): carried by the pout expression's own strength, with the share the showcase gives a cheekPuff shape (0.7);
 *  - chewing a snack: after the bite, left and right in turn, at the chew's own clock (mood-feedback.ts), as big as she chews this snack.
 * Nothing here decides when any of it happens, and nothing is written back. A mouth that is speaking comes first: `free` is the face's own
 * ease for the shapes that give way to lip-sync (window-expression.ts mouthFree), so a swollen cheek never fights the words.
 * The pout alone keeps a share while she speaks (`poutStay`, 2026-12-01: docs/claude/2026-12-01-pout-talk.md): the swelling stays off her lips, so the words
 * stay readable and the pout is seen. A model with its own cheekPuff (Gene's moves the corners of the mouth) lets that shape go while she speaks and this
 * tool takes over that share, never more than the pout's one share together with what the own shape still shows (`own`).
 */

/** The pout expression's share of a full cheek puff: what the showcase's face gives a model that has the shape (showcase-motion.ts faceNamed). */
export const POUT_PUFF_SHARE = 0.7;
/** A full chew: the side that is chewing swells this share of a full puff (the other side rests; they take turns). */
export const CHEW_PUFF_SHARE = 0.5;

/** What her face is doing now, from the face the window or the full-screen page already runs. Every number 0..1 (phase: chews). */
export interface PuffInput {
  /** The cheek-puff action's shape now (its clip's own value times the exclusive's ease), when no morph of the model plays it. */
  readonly action: number;
  /** The pout expression's strength (both the showcase's expression and a beat's). */
  readonly pout: number;
  /** After a bite: how big this chew is (her own, per snack; 0 when not eating) and where in the chewing she is (cycles; the mouth's is the same clock). */
  readonly chew: { readonly amount: number; readonly phase: number } | null;
  /** 1: the mouth is free; toward 0 while she speaks (lip-sync first). */
  readonly free: number;
  /** The share of the pout's swelling that stays while she speaks (shared/behaviors/part-mix/knobs.ts poutPuffTalk; none given: 0, it gives way like the rest). */
  readonly poutStay?: number;
  /** −1..1: the pout is more in one cheek (+ her left); absent: the same in both (I-312, jealous). */
  readonly lean?: number;
}
export const NO_PUFF: PuffInput = Object.freeze({ action: 0, pout: 0, chew: null, free: 1 });

const clamp01 = (value: number): number => Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;

/** What a face frame hands over (window-face.ts): the pout expressions showing (the asked-for one and a beat's: the stronger), the chew, the mouth's ease for speech. */
export type FacePuff = Pick<PuffInput, 'pout' | 'chew' | 'free' | 'poutStay' | 'lean'>;
export function facePuff(pouts: readonly number[], chew: PuffInput['chew'] | undefined, free: number, poutStay = 0): FacePuff {
  return { pout: Math.max(0, ...pouts.map(clamp01)), chew: chew ?? null, free: clamp01(free), ...(poutStay > 0 ? { poutStay: clamp01(poutStay) } : {}) };
}
/**
 * The input of one frame (figure-soft.ts): the face's, the cheek-puff action's shape and a pout action's strength (the face exclusive's virtual
 * shapes; a pout, shown by an expression or played as the action, is the stronger of the two). Null when nothing is asked and no face is given.
 */
export function composePuff(face: FacePuff | null, action: number, poutAction: number): PuffInput | null {
  const pout = Math.max(clamp01(face?.pout ?? 0), clamp01(poutAction));
  return face || action > 0 || pout > 0 ? { action: clamp01(action), pout, chew: face?.chew ?? null, free: face ? clamp01(face.free) : 1, ...(face?.poutStay ? { poutStay: clamp01(face.poutStay) } : {}), ...(face?.lean ? { lean: face.lean } : {}) } : null;
}

/**
 * Where each cheek wants to be (0..1 of a full puff), left (her left, +x) and right. `ownShape`: the model has its own cheekPuff, which the
 * action already plays; the chewing and the pout's swelling are ours all the same (2026-12-01: a pout's cheek is seen from the front, and Gene's own
 * shape pulls the corners of her mouth but hardly moves her face's outline, so the soft layer carries the cheek on every model, speaking or not, and
 * her own shape only lets go of the mouth while she speaks: no hand-over to fall between). `own`: what that shape shows now (no longer read).
 *
 * The chew takes turns without ever snapping: `e` swells and falls once per chew and is 0 at every chew's end; `turn` is 1 at the peak of
 * the chews that are the left cheek's (phase 0.5, 2.5, ...), 0 at the right's (1.5, 3.5, ...) and 0.5 where `e` is 0, smoothly between.
 */
export function puffTargets(input: PuffInput | null | undefined, ownShape: boolean, own = 0): { left: number; right: number } {
  if (!input) return { left: 0, right: 0 };
  const free = clamp01(input.free);
  const pout = POUT_PUFF_SHARE * clamp01(input.pout), stay = clamp01(input.poutStay ?? 0);
  const base = Math.max(ownShape ? 0 : clamp01(input.action), pout);
  let left = base, right = base;
  const chew = input.chew;
  if (chew && Number.isFinite(chew.phase)) {
    const amount = CHEW_PUFF_SHARE * clamp01(chew.amount), e = 0.5 - 0.5 * Math.cos(2 * Math.PI * chew.phase), turn = 0.5 + 0.5 * Math.sin(Math.PI * chew.phase);
    left = Math.min(1, left + amount * e * turn);
    right = Math.min(1, right + amount * e * (1 - turn));
  }
  // While she speaks: what stays of the pout.
  void own;
  const kept = pout * (free + stay * (1 - free));
  const lean = !chew && !(input.action > 0) && Number.isFinite(input.lean) ? Math.max(-1, Math.min(1, input.lean!)) : 0;
  if (lean) return { left: Math.min(1, kept * (1 + (lean > 0 ? 0.3 : 1) * lean)), right: Math.min(1, kept * (1 - (lean < 0 ? 0.3 : 1) * lean)) }; // a pout in one cheek: that one a little over, the other gives
  return { left: Math.max(left * free, kept), right: Math.max(right * free, kept) };
}
