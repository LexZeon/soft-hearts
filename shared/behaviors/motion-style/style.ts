/**
 * I-302 round 1 (docs/claude/2026-12-15-i302-motion-style.md): her way of moving. The model decides how big she CAN move (every layer
 * already works in the model's own proportions: a morph's own full weight, the figure's own springs and height); her character decides how
 * big, how quick and how often she LIKES to move. One pure entry for every motion layer:
 *
 *  - It reads her six I-037 dispositions (shared/behaviors/reactions/dispositions.ts): the set ones (the owner's sliders, stored outside the
 *    card) or, without them, the ones derived from the card's mood parameters (the caller hands `deriveDispositions(card)` in as `derived`;
 *    a default card gives all 50).
 *  - `join`: for the layers that ALREADY read the card's numbers (continuous expression and procedural life: intensity.expression and
 *    posture; the head's rhythm: its often and quick; the chat gesture's strength; the idle gesture's size and pace). Their formulas stay
 *    as they are; only the stretch the owner dragged a slider away from what the card gives (set minus derived) is added, through the
 *    table in knobs.ts. Not dragged (no stored values, or values equal to the derived ones): every factor is exactly 1 and the layers get
 *    the very numbers (and objects) they got before.
 *  - `own`: for the three layers that read no character before (the performance layer's springs, speech beat density, the blink base):
 *    the dispositions themselves through the same table. Behind MOTION_STYLE_KNOBS.enabled (default off): read them with `styleOwn`, which
 *    gives the neutral factors while the switch is off.
 *  - Every factor is a product of one term per disposition, (1 + slope × (value − 50) / 50), kept within [low, high] (0.8–1.2): 50 gives
 *    exactly 1, and no combination of dispositions leaves the range. Softness and asymmetry are fields for round 2, neutral now.
 * Read only: nothing here writes back to her mood or her dispositions. Pure: no clock, no randomness, no I/O.
 */
import { earlyOn } from '../../foundation/early-features';
import { MOTION_DISPOSITIONS as DISPOSITION_IDS, MOTION_STYLE_KNOBS, type DispositionId, type Dispositions, type MotionAxis, type MotionStyleKnobs } from './knobs';
import { cardFactor, cardTraits, type MotionCard } from './card';

/** One set of factors: 1 (0 for asymmetry) is "as the layer is". */
export interface MotionFactors {
  /** How big (a move's amplitude, an expression's amount): times the layer's own. */
  readonly size: number;
  /** How quick (spring frequency; a blink's length is divided by it). */
  readonly speed: number;
  /** How often (beats per minute, blinks per minute, the head's small moves). */
  readonly often: number;
  /** Approach-type moves (her head brought toward you as a sentence starts). */
  readonly approach: number;
  /** Round 2 (the soft layer's follow-through): 1 now. */
  readonly softness: number;
  /** Round 2 (left and right not alike): 0 now. */
  readonly asymmetry: number;
}
export const NEUTRAL_FACTORS: MotionFactors = Object.freeze({ size: 1, speed: 1, often: 1, approach: 1, softness: 1, asymmetry: 0 });

export interface MotionStyle {
  /** The character these are for (null: not known). */
  readonly characterId: string | null;
  /** Her dispositions now: the set ones, else the derived ones. */
  readonly values: Dispositions;
  /** What her card gives. */
  readonly derived: Dispositions;
  /** Set minus derived (0 for every one not set). */
  readonly delta: Readonly<Record<DispositionId, number>>;
  /** For the layers that already read the card: from `delta` (NEUTRAL_FACTORS when nothing was dragged, or the join knob is off). */
  readonly join: MotionFactors;
  /** From `values` alone (the stance, sleep and full screen read it, switch or not). */
  readonly own: MotionFactors;
  /** For the new layers: `own` with what her card says of her body (card.ts), within knobs.shown. Read through `styleOwn` (the switch). */
  readonly shown: MotionFactors;
}

const ZERO_DELTA = Object.freeze(Object.fromEntries(DISPOSITION_IDS.map(id => [id, 0]))) as Readonly<Record<DispositionId, number>>;
const ALL_50 = Object.freeze(Object.fromEntries(DISPOSITION_IDS.map(id => [id, 50]))) as Dispositions;
/** A character with nothing known: all 50, nothing dragged, every factor 1. */
export const NEUTRAL_STYLE: MotionStyle = Object.freeze({ characterId: null, values: ALL_50, derived: ALL_50, delta: ZERO_DELTA, join: NEUTRAL_FACTORS, own: NEUTRAL_FACTORS, shown: NEUTRAL_FACTORS });

const AXES: readonly MotionAxis[] = ['size', 'speed', 'often', 'approach'];
const clamp = (x: number, low: number, high: number) => Math.min(high, Math.max(low, x));
const valid = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 100;

/**
 * One axis from offsets around neutral (`offset[d]` = value − 50 for her own, set − derived for the join), within [low, high]. All zero
 * (or every slope zero): exactly 1.
 */
export function axisFactor(axis: MotionAxis, offset: Readonly<Record<DispositionId, number>>, knobs: MotionStyleKnobs = MOTION_STYLE_KNOBS): number {
  let f = 1;
  for (const id of DISPOSITION_IDS) {
    const slope = knobs.map[id]?.[axis] ?? 0, o = offset[id] ?? 0;
    if (slope !== 0 && o !== 0 && Number.isFinite(o)) f *= 1 + slope * o / 50;
  }
  const low = Math.min(1, knobs.low), high = Math.max(1, knobs.high);
  return f === 1 ? 1 : clamp(f, low, high);
}

function factorsOf(offset: Readonly<Record<DispositionId, number>>, knobs: MotionStyleKnobs): MotionFactors {
  const out: Record<string, number> = { softness: 1, asymmetry: 0 };
  let neutral = true;
  for (const axis of AXES) { out[axis] = axisFactor(axis, offset, knobs); if (out[axis] !== 1) neutral = false; }
  return neutral ? NEUTRAL_FACTORS : Object.freeze(out) as unknown as MotionFactors;
}

export interface MotionStyleInput {
  /** What her card gives (deriveDispositions(card), or ReactionDispositionsView.derived from the host); missing: all 50 (a default card). */
  derived?: Dispositions | null;
  /** The owner's set dispositions (stored; ReactionDispositionsView.values when `stored`); null: none (all derived). */
  stored?: Partial<Record<DispositionId, number>> | null;
  characterId?: string | null;
  /** Her card's mood parameters (the view's `parameters`); absent: the card adds nothing. */
  card?: MotionCard | null;
}

/** `own` with her card's factors, within knobs.shown. A card that says nothing: `own` itself. */
function shownOf(own: MotionFactors, card: MotionCard | null | undefined, knobs: MotionStyleKnobs): MotionFactors {
  const traits = cardTraits(card);
  if (Object.values(traits).every(v => v === 0)) return own;
  const out: Record<string, number> = { softness: 1, asymmetry: 0 };
  for (const axis of AXES) { const [low, high] = knobs.shown[axis]; out[axis] = clamp(own[axis] * cardFactor(axis, traits, knobs), low, high); }
  return Object.freeze(out) as unknown as MotionFactors;
}

/** Her way of moving from what her card gives and her set dispositions. Pure. */
export function motionStyleOf(input: MotionStyleInput | null | undefined, knobs: MotionStyleKnobs = MOTION_STYLE_KNOBS): MotionStyle {
  if (!input) return NEUTRAL_STYLE;
  const given = input.derived, base = given && DISPOSITION_IDS.every(id => valid(given[id])) ? given : ALL_50;
  const values = {} as Record<DispositionId, number>, delta = {} as Record<DispositionId, number>, own = {} as Record<DispositionId, number>;
  let dragged = false;
  for (const id of DISPOSITION_IDS) {
    const set = input.stored?.[id];
    values[id] = valid(set) ? set : base[id];
    // The join adds only what the owner dragged: the set value minus what the card gives (not the set value itself).
    delta[id] = values[id] - base[id];
    if (delta[id] !== 0) dragged = true;
    own[id] = values[id] - 50;
  }
  const mine = factorsOf(own, knobs);
  return Object.freeze({
    characterId: input.characterId ?? null,
    values: Object.freeze(values), derived: base, delta: dragged ? Object.freeze(delta) : ZERO_DELTA,
    join: dragged && joinOn(knobs) ? factorsOf(delta, knobs) : NEUTRAL_FACTORS,
    own: mine,
    shown: shownOf(mine, input.card, knobs),
  });
}

let override: boolean | null = null, joinOverride: boolean | null = null;
/** The switch of the new layers (MOTION_STYLE_KNOBS.enabled, default off), or a test's override. */
export function motionStyleOn(): boolean { return override ?? (MOTION_STYLE_KNOBS.enabled || earlyOn('motion-style')); }
/** Tests and the compare page: on, off, or back to the knob (null). */
export function setMotionStyleOn(on: boolean | null): void { override = on; }
/**
 * The join's switch (MOTION_STYLE_KNOBS.join, default off since 12-19: the owner's stored dispositions differ from the derived ones, so on
 * it would change how her characters move today), or a test's override. Knobs handed in by a caller (not the shared ones) keep their own.
 */
export function motionJoinOn(): boolean { return joinOverride ?? (MOTION_STYLE_KNOBS.join || earlyOn('motion-join')); }
/** Tests and the compare page: the join on, off, or back to the knob (null). */
export function setMotionJoinOn(on: boolean | null): void { joinOverride = on; }
const joinOn = (knobs: MotionStyleKnobs) => knobs === MOTION_STYLE_KNOBS ? motionJoinOn() : knobs.join;
/** The new layers' factors: hers while the switch is on, the neutral ones while it is off. */
export function styleOwn(style: MotionStyle | null | undefined): MotionFactors {
  return motionStyleOn() && style ? style.shown : NEUTRAL_FACTORS;
}
/** The factors are all neutral (a layer may skip its arithmetic and hand on what it had, unchanged). */
export function isNeutral(f: Pick<MotionFactors, 'size' | 'speed' | 'often' | 'approach'> | null | undefined): boolean {
  return !f || (f.size === 1 && f.speed === 1 && f.often === 1 && f.approach === 1);
}

/**
 * The owner's stored dispositions (I-037's view: getReactionDispositions / desk:reactions) when they belong to this character and were
 * really stored; anything else (another character's view, nothing stored, no values): null, so she moves by her card alone.
 */
export function storedFor(view: { readonly characterId: string | null; readonly stored: boolean; readonly values: Dispositions | null } | null | undefined,
  characterId: string | null | undefined): Dispositions | null {
  return view && view.stored && view.values && characterId && view.characterId === characterId ? view.values : null;
}
