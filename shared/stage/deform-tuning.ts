/**
 * The soft layer's expert knobs (I-238 + I-256), per model, saved inside a model's lab tuning (`ModelPhysicsTuning.deform`, physics-tuning.ts;
 * same sidecar, same content-hash key, never in a card or the model file). They lie on the app's own settings (deform-settings.ts holds the
 * switches and the amounts the user sees); the neutral values change nothing.
 * `DeformKnobs` is both together, what src/stage/deform/ runs on. Every number is clamped here (the host, the windows and the lab all pass
 * through this): a stored or sent value can never ask for an unbounded move. Lengths are shares of her head's width.
 */

/** The tools there are (src/stage/deform/README.md says how to add one). */
export const DEFORM_TOOLS = ['grab', 'puff', 'spot', 'box', 'press', 'eyes', 'sway'] as const;
export type DeformToolName = typeof DEFORM_TOOLS[number];

export interface DeformSpring { hz: number; damping: number }

/** Tool "grab" as it runs: a pinched cheek follows the hand. */
export interface GrabKnobs {
  enabled: boolean;
  /** The most her cheek may be pulled (a soft limit: approached, never passed). */
  amount: number;
  /** How much around the held spot comes along (a multiple of the usual). */
  reach: number;
  /** While held: how closely it follows the hand. Let go: how it springs back. */
  hold: DeformSpring;
  release: DeformSpring;
}
/** Tool "puff" as it runs: the cheeks swell from inside (src/stage/deform/puff/). Moves by itself, so it is under the small limit. */
export interface PuffKnobs {
  enabled: boolean;
  /** How far a full puff goes, a share of her head's width (the 'acted' limit, ACTED_LIMIT, is above it). */
  amount: number;
}
/** Tool "spot" as it runs: the piece of her that is pulled (a sleeve, her clothes, a hand) goes with the hand first, then her bones. */
export interface SpotKnobs {
  enabled: boolean;
  /** The most it goes (a soft limit, a share of her head's width); cloth: this many times as far. */
  amount: number;
  cloth: number;
  /** How much around the held spot comes along (a multiple of the usual). */
  reach: number;
  /** A press alone dents it this much (a multiple; 0: not). */
  press: number;
  hold: DeformSpring;
  release: DeformSpring;
}
/** Tool "box" as it runs: her head and upper body have a little flesh (src/stage/deform/box/). Moves by itself: under the small limit, ALWAYS_LIMIT. */
export interface BoxKnobs {
  enabled: boolean;
  /** 0..1: how much of it (1: the most, near the small limit): how far it lags and gives. */
  amount: number;
  /** 0..1: how much her breath shows on her chest and shoulders. */
  breath: number;
  /** The shape of her mood (a slump, a stretch, looser; laughing, speaking, a pat, a landing): a multiple. */
  mood: number;
  /** How the outside follows the middle. */
  follow: DeformSpring;
}
/**
 * Tool "press" as it runs (src/stage/deform/press/): when a full-screen kiss brings her face to the screen, she comes this much closer
 * and the part of her face that would go through the screen is pressed flat against it. One number does both (the stop and the flat). A hug
 * does not press (src/unbound/director/close-press.ts pressesIn: her face is turned so far that the corner of her eye would lead).
 */
export interface PressKnobs {
  enabled: boolean;
  /** How much closer she comes and how deep the flat part is, a share of her head's width. */
  amount: number;
  /** How much the pressed skin spreads sideways on the glass (a multiple of how deep it is pressed). */
  spread: number;
}
/** Tool "eyes" as it runs: up close her eyes are a little more alive (src/stage/deform/eyes/). Moves by itself: under the small limit, and asks for much less of it. */
export interface EyesKnobs {
  enabled: boolean;
  /** 0..1: how much of it (0.5 is the usual; 1: twice that, still a very small move). */
  amount: number;
  /** Multiples of the usual: how much the highlight lags the eyeball, how much it trembles when she is sad, how much the pupil draws in when she is surprised. */
  lag: number; shiver: number; pupil: number;
}
/** Tool "sway" as it runs: hair no physics bone carries trails her head a moment and swings back (src/stage/deform/sway/). Moves by itself: under the small limit, ALWAYS_LIMIT. */
export interface SwayKnobs {
  enabled: boolean;
  /** 0..1: how much of the small limit its largest move may use (1: all of it). */
  amount: number;
  /** 0..1: how much of its own slow drift while she is still (0: none, she is then exactly still). */
  drift: number;
  /** How the tips come back after the head moved. */
  follow: DeformSpring;
}
export interface DeformKnobs { enabled: boolean; grab: GrabKnobs; puff: PuffKnobs; spot: SpotKnobs; box: BoxKnobs; press: PressKnobs; eyes: EyesKnobs; sway: SwayKnobs }

/** The lab's expert knobs for one model: multiples of the settings (1: as they are). */
export interface DeformSpringScale { hzScale: number; dampingScale: number }
export interface DeformTuning {
  grab: { amountScale: number; reachScale: number; hold: DeformSpringScale; release: DeformSpringScale };
  puff: { amountScale: number };
  spot: { amountScale: number; clothScale: number; reachScale: number; pressScale: number; hold: DeformSpringScale; release: DeformSpringScale };
  box: { amountScale: number; breathScale: number; moodScale: number; follow: DeformSpringScale };
  press: { amountScale: number; spreadScale: number };
  eyes: { amountScale: number; lagScale: number; shiverScale: number; pupilScale: number };
  sway: { amountScale: number; driftScale: number; follow: DeformSpringScale };
}

export const DEFORM_BOUNDS = Object.freeze({
  grab: Object.freeze({
    amount: [0.03, 0.3], reach: [0.6, 1.5], scale: [0.5, 2], holdHz: [4, 20], holdDamping: [0.6, 1.5], releaseHz: [2, 9], releaseDamping: [0.2, 1],
  } as const),
  puff: Object.freeze({ amount: [0.005, 0.06], scale: [0.5, 2] } as const),
  spot: Object.freeze({ amount: [0.02, 0.12], cloth: [1, 1.6], reach: [0.6, 1.5], press: [0, 2], scale: [0.5, 2] } as const),
  box: Object.freeze({ amount: [0, 1], breath: [0, 1], mood: [0, 2], scale: [0.5, 2], hz: [1, 8], damping: [0.4, 1.5] } as const),
  press: Object.freeze({ amount: [0.02, 0.08], spread: [0, 0.6], scale: [0.5, 2] } as const),
  eyes: Object.freeze({ amount: [0, 1], part: [0, 2], scale: [0.5, 2] } as const),
  sway: Object.freeze({ amount: [0, 1], drift: [0, 1], scale: [0.5, 2], driftScale: [0, 2], hz: [0.8, 4], damping: [0.15, 1.2] } as const),
} as const);

/** All tools and the jelly together: shown as they are up to `knee`, then eased to `limit` (shares of her head's width). */
export const DEFORM_CAP = Object.freeze({ knee: 0.31, limit: 0.36 });
/** The tools that move by themselves, all together: this share of her head (its width is what the parts give; a head is about as tall). */
export const ALWAYS_LIMIT = 0.03;
/**
 * What she does on purpose for a moment (a cheek puff, a pout, a chew: expressions and short motions), all together: its own tier, twice the small one
 * (the user, 12-01: at 3% a puff was hardly seen). Still a soft limit, and the total limit above it is unchanged.
 */
export const ACTED_LIMIT = 0.06;
/** A full puff's default: the 'acted' limit is a soft one (tanh), so what shows at full is 0.06 * tanh(0.047 / 0.06), about 3.9% of her head's width (Gene's own cheekPuff: 4.2% at most, 2.4% for nine in ten of its points). */
export const PUFF_AMOUNT = 0.047;

export const DEFORM_FEELS = ['real', 'soft', 'toon'] as const;
export type DeformFeel = typeof DEFORM_FEELS[number];
/** The three feels of the grab (the user, 11-30: realistic is the start): how far a full pull goes and the two springs. */
export const FEELS: Readonly<Record<DeformFeel, { readonly amount: number; readonly hold: Readonly<DeformSpring>; readonly release: Readonly<DeformSpring> }>> = Object.freeze({
  real: { amount: 0.065, hold: { hz: 9, damping: 0.95 }, release: { hz: 3.6, damping: 0.5 } },
  soft: { amount: 0.135, hold: { hz: 13, damping: 0.85 }, release: { hz: 4.5, damping: 0.35 } },
  toon: { amount: 0.3, hold: { hz: 13, damping: 0.85 }, release: { hz: 4.5, damping: 0.35 } },
});

/** How far the piece of her that is pulled goes with each feel (the start: realistic), and how much farther cloth does. */
export const SPOT_AMOUNTS: Readonly<Record<DeformFeel, number>> = Object.freeze({ real: 0.06, soft: 0.09, toon: 0.12 });
export const SPOT_AMOUNT = SPOT_AMOUNTS.real, SPOT_CLOTH = 1.3;

/** The box: how much of it and of her breath to start with, and how the outside follows the middle (a little on the soft side of critical). */
export const BOX_AMOUNT = 0.5, BOX_BREATH = 0.5;
export const BOX_FOLLOW: Readonly<DeformSpring> = Object.freeze({ hz: 2.4, damping: 0.8 });
/** The eyes: how much of it to start with (0.5 is the usual size of each of the three). */
export const EYES_AMOUNT = 0.5;

/** The press: how much closer and how deep to start with (about 9 mm on the bundled heads, 18–20 cm wide), and how much the flat part spreads. */
export const PRESS_AMOUNT = 0.05, PRESS_SPREAD = 0.5;

/** The sway: how much of the small limit to start with, how much slow drift of its own, and how the tips come back (slower than the box, a little under-damped: one soft swing back). */
export const SWAY_AMOUNT = 0.6, SWAY_DRIFT = 0.4;
export const SWAY_FOLLOW: Readonly<DeformSpring> = Object.freeze({ hz: 1.7, damping: 0.4 });

const same = (): DeformSpringScale => ({ hzScale: 1, dampingScale: 1 });
export function defaultDeformTuning(): DeformTuning {
  return { grab: { amountScale: 1, reachScale: 1, hold: same(), release: same() }, puff: { amountScale: 1 }, spot: { amountScale: 1, clothScale: 1, reachScale: 1, pressScale: 1, hold: same(), release: same() },
    box: { amountScale: 1, breathScale: 1, moodScale: 1, follow: same() },
    press: { amountScale: 1, spreadScale: 1 },
    eyes: { amountScale: 1, lagScale: 1, shiverScale: 1, pupilScale: 1 },
    sway: { amountScale: 1, driftScale: 1, follow: same() } };
}
export function defaultDeformKnobs(): DeformKnobs {
  return { enabled: false, grab: { enabled: true, amount: FEELS.real.amount, reach: 1, hold: { ...FEELS.real.hold }, release: { ...FEELS.real.release } },
    puff: { enabled: false, amount: PUFF_AMOUNT },
    spot: { enabled: false, amount: SPOT_AMOUNT, cloth: SPOT_CLOTH, reach: 1, press: 1, hold: { ...FEELS.real.hold }, release: { ...FEELS.real.release } },
    box: { enabled: false, amount: BOX_AMOUNT, breath: BOX_BREATH, mood: 1, follow: { ...BOX_FOLLOW } },
    press: { enabled: false, amount: PRESS_AMOUNT, spread: PRESS_SPREAD },
    eyes: { enabled: false, amount: EYES_AMOUNT, lag: 1, shiver: 1, pupil: 1 },
    sway: { enabled: false, amount: SWAY_AMOUNT, drift: SWAY_DRIFT, follow: { ...SWAY_FOLLOW } } };
}

function own(value: unknown, key: string): unknown {
  return value && typeof value === 'object' && !Array.isArray(value) && Object.hasOwn(value, key) ? (value as Record<string, unknown>)[key] : undefined;
}
function clamp(value: unknown, [min, max]: readonly [number, number], fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

/** Validates and clamps one model's expert knobs; unknown fields dropped, anything missing is neutral. */
export function normalizeDeformTuning(input: unknown): DeformTuning {
  const b = DEFORM_BOUNDS.grab, grab = own(input, 'grab'), hold = own(grab, 'hold'), release = own(grab, 'release');
  const spot = own(input, 'spot'), s = DEFORM_BOUNDS.spot, box = own(input, 'box'), x = DEFORM_BOUNDS.box, sway = own(input, 'sway'), w = DEFORM_BOUNDS.sway;
  const spring = (value: unknown): DeformSpringScale => ({ hzScale: clamp(own(value, 'hzScale'), b.scale, 1), dampingScale: clamp(own(value, 'dampingScale'), b.scale, 1) });
  return { grab: { amountScale: clamp(own(grab, 'amountScale'), b.scale, 1), reachScale: clamp(own(grab, 'reachScale'), b.reach, 1), hold: spring(hold), release: spring(release) },
    puff: { amountScale: clamp(own(own(input, 'puff'), 'amountScale'), DEFORM_BOUNDS.puff.scale, 1) },
    spot: { amountScale: clamp(own(spot, 'amountScale'), s.scale, 1), clothScale: clamp(own(spot, 'clothScale'), s.scale, 1), reachScale: clamp(own(spot, 'reachScale'), s.reach, 1),
      pressScale: clamp(own(spot, 'pressScale'), s.press, 1), hold: spring(own(spot, 'hold')), release: spring(own(spot, 'release')) },
    box: { amountScale: clamp(own(box, 'amountScale'), x.scale, 1), breathScale: clamp(own(box, 'breathScale'), x.scale, 1), moodScale: clamp(own(box, 'moodScale'), x.mood, 1), follow: spring(own(box, 'follow')) },
    press: { amountScale: clamp(own(own(input, 'press'), 'amountScale'), DEFORM_BOUNDS.press.scale, 1), spreadScale: clamp(own(own(input, 'press'), 'spreadScale'), DEFORM_BOUNDS.press.scale, 1) },
    eyes: { amountScale: clamp(own(own(input, 'eyes'), 'amountScale'), DEFORM_BOUNDS.eyes.scale, 1), lagScale: clamp(own(own(input, 'eyes'), 'lagScale'), DEFORM_BOUNDS.eyes.part, 1),
      shiverScale: clamp(own(own(input, 'eyes'), 'shiverScale'), DEFORM_BOUNDS.eyes.part, 1), pupilScale: clamp(own(own(input, 'eyes'), 'pupilScale'), DEFORM_BOUNDS.eyes.part, 1) },
    sway: { amountScale: clamp(own(sway, 'amountScale'), w.scale, 1), driftScale: clamp(own(sway, 'driftScale'), w.driftScale, 1), follow: spring(own(sway, 'follow')) } };
}

/** The last bound before the layer (anything but a real true is off). */
export function normalizeDeformKnobs(input: unknown): DeformKnobs {
  const base = defaultDeformKnobs().grab, b = DEFORM_BOUNDS.grab, grab = own(input, 'grab'), hold = own(grab, 'hold'), release = own(grab, 'release');
  const spot = own(input, 'spot'), s = DEFORM_BOUNDS.spot, start = defaultDeformKnobs().spot, box = own(input, 'box'), x = DEFORM_BOUNDS.box, sway = own(input, 'sway'), w = DEFORM_BOUNDS.sway;
  const spring = (value: unknown, hz: readonly [number, number], damping: readonly [number, number], fallback: DeformSpring): DeformSpring =>
    ({ hz: clamp(own(value, 'hz'), hz, fallback.hz), damping: clamp(own(value, 'damping'), damping, fallback.damping) });
  return { enabled: own(input, 'enabled') === true, grab: { enabled: own(grab, 'enabled') === true, amount: clamp(own(grab, 'amount'), b.amount, base.amount), reach: clamp(own(grab, 'reach'), b.reach, 1),
    hold: { hz: clamp(own(hold, 'hz'), b.holdHz, base.hold.hz), damping: clamp(own(hold, 'damping'), b.holdDamping, base.hold.damping) },
    release: { hz: clamp(own(release, 'hz'), b.releaseHz, base.release.hz), damping: clamp(own(release, 'damping'), b.releaseDamping, base.release.damping) } },
    puff: { enabled: own(own(input, 'puff'), 'enabled') === true, amount: clamp(own(own(input, 'puff'), 'amount'), DEFORM_BOUNDS.puff.amount, PUFF_AMOUNT) },
    spot: { enabled: own(spot, 'enabled') === true, amount: clamp(own(spot, 'amount'), s.amount, start.amount), cloth: clamp(own(spot, 'cloth'), s.cloth, start.cloth), reach: clamp(own(spot, 'reach'), s.reach, 1),
      press: clamp(own(spot, 'press'), s.press, 1), hold: spring(own(spot, 'hold'), b.holdHz, b.holdDamping, start.hold), release: spring(own(spot, 'release'), b.releaseHz, b.releaseDamping, start.release) },
    box: { enabled: own(box, 'enabled') === true, amount: clamp(own(box, 'amount'), x.amount, BOX_AMOUNT), breath: clamp(own(box, 'breath'), x.breath, BOX_BREATH), mood: clamp(own(box, 'mood'), x.mood, 1),
      follow: spring(own(box, 'follow'), x.hz, x.damping, BOX_FOLLOW) },
    press: { enabled: own(own(input, 'press'), 'enabled') === true, amount: clamp(own(own(input, 'press'), 'amount'), DEFORM_BOUNDS.press.amount, PRESS_AMOUNT),
      spread: clamp(own(own(input, 'press'), 'spread'), DEFORM_BOUNDS.press.spread, PRESS_SPREAD) },
    eyes: { enabled: own(own(input, 'eyes'), 'enabled') === true, amount: clamp(own(own(input, 'eyes'), 'amount'), DEFORM_BOUNDS.eyes.amount, EYES_AMOUNT), lag: clamp(own(own(input, 'eyes'), 'lag'), DEFORM_BOUNDS.eyes.part, 1),
      shiver: clamp(own(own(input, 'eyes'), 'shiver'), DEFORM_BOUNDS.eyes.part, 1), pupil: clamp(own(own(input, 'eyes'), 'pupil'), DEFORM_BOUNDS.eyes.part, 1) },
    sway: { enabled: own(sway, 'enabled') === true, amount: clamp(own(sway, 'amount'), w.amount, SWAY_AMOUNT), drift: clamp(own(sway, 'drift'), w.drift, SWAY_DRIFT), follow: spring(own(sway, 'follow'), w.hz, w.damping, SWAY_FOLLOW) } };
}
export function knobsOff(knobs: DeformKnobs): boolean { return !knobs.enabled || !DEFORM_TOOLS.some(tool => knobs[tool].enabled); }
