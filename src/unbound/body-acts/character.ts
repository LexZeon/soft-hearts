/**
 * I-128: how big, how quick and how near she does it, from who she is and how she feels now (docs/claude/2026-12-22-i128-body-words.md, the
 * table 读哪些、改哪些). Character: the dispositions her card gives with their motion style factors. Mood: the one reading every feature takes
 * (shared/mood/reading.ts, I-306): against this character's own baseline, no tiers; at her baseline every mood part is exactly neutral. The
 * performance layer's moodMotion gives the pace and the size; what only these two acts have (a half step too far, a small slump first,
 * ending nearer) is here.
 */
import { moodMotion } from '../../../shared/behaviors/performance/mood';
import { deriveDispositions, herMoodNow, liftOf, sleepyOf, type MoodHormone, type MoodView } from '../../../shared/mood';
import { motionStyleOf, type MotionStyleInput } from '../../../shared/stage';

/** Her mood as these acts read it; all 0 at her baseline. */
export interface BodyMood {
  /** D and N above (+) or below (−) her own, −1..1. */
  excited: number;
  /** How sleepy she looks (sleepyOf), 0..1. */
  sleepy: number;
  /** C above her own, 0..1. */
  stress: number;
  /** E above her own, 0..1. */
  ease: number;
  /** O above her own, with a little of M (she has missed you), 0..1. */
  close: number;
  /** B: she has been bored, 0..1. */
  bored: number;
}
export const NEUTRAL_BODY_MOOD: Readonly<BodyMood> = Object.freeze({ excited: 0, sleepy: 0, stress: 0, ease: 0, close: 0, bored: 0 });

export interface BodyStyle {
  /** 0..1: how lively this turn is. */
  energy: number;
  tempo: number;
  amplitude: number;
  mood: Readonly<BodyMood>;
  /** 0..1: how little she feels like it (sleepy, or burdened): a slump first, later, lower, shorter. */
  reluctant: number;
}
export const NEUTRAL_BODY_STYLE: Readonly<BodyStyle> = Object.freeze({ energy: 0.5, tempo: 1, amplitude: 1, mood: NEUTRAL_BODY_MOOD, reluctant: 0 });

export const BODY_STYLE_KNOBS = Object.freeze({
  /** D and N together 60 levels up: as excited as it gets here. */
  excitedLevels: 60, stressLevels: 40, easeLevels: 40, closeLevels: 35,
  /** M's and B's shares. */
  missed: 0.4, boredEnergy: 0.2,
  sleepyEnergy: 0.55, stressEnergy: 0.3,
  /** The pace she loses when reluctant (on top of moodMotion's sleepyHz; C alone would only make moodMotion quicker). */
  reluctantTempo: 0.24, reluctantSize: 0.2, stressReluctance: 0.75,
});

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const unit = (v: number) => clamp(v, 0, 1);

export function bodyMoodOf(view: MoodView | null | undefined): Readonly<BodyMood> {
  const now = herMoodNow(view);
  if (!now) return NEUTRAL_BODY_MOOD;
  const K = BODY_STYLE_KNOBS, off = (key: MoodHormone) => liftOf(now, key) * 50; // levels above her usual, -50..50
  return {
    excited: clamp((off('D') + off('N')) / K.excitedLevels, -1, 1),
    sleepy: sleepyOf(now),
    stress: unit(off('C') / K.stressLevels), ease: unit(off('E') / K.easeLevels),
    close: unit(off('O') / K.closeLevels + K.missed * unit(now.M / 100)), bored: unit(now.B / 100),
  };
}

/** Her card's dispositions and her own way of moving, from the mood view (out in full screen no motion style reaches the page by itself). */
export function ownStyleOf(view: Pick<MoodView, 'parameters' | 'characterId'>): { card: ReturnType<typeof deriveDispositions> | null; own: ReturnType<typeof motionStyleOf>['own'] } {
  let card: ReturnType<typeof deriveDispositions> | null = null;
  try { card = view.parameters ? deriveDispositions(view.parameters as never) : null; } catch { card = null; }
  return { card, own: motionStyleOf(card ? { derived: card, stored: null, characterId: view.characterId } as MotionStyleInput : null).own };
}

export function bodyStyleOf(view: MoodView | null | undefined): BodyStyle {
  if (!view) return NEUTRAL_BODY_STYLE;
  const K = BODY_STYLE_KNOBS, mood = bodyMoodOf(view);
  // moodMotion's own scale: 50 neutral (her baseline), 100 the top.
  const half = 50 + 50 * Math.max(0, mood.excited);
  const motion = moodMotion({ D: half, N: half, E: 50 + 50 * mood.ease, C: 50, A: mood.sleepy });
  const { card, own } = ownStyleOf(view);
  const lively = card ? (card.lively - 50) / 100 - (card.restrained - 50) / 160 - (card.shy - 50) / 250 : 0;
  const reluctant = unit(mood.sleepy + K.stressReluctance * mood.stress);
  return {
    energy: unit(0.5 + lively + mood.excited + K.boredEnergy * mood.bored - K.sleepyEnergy * mood.sleepy - K.stressEnergy * mood.stress),
    tempo: clamp(motion.hz * own.speed * (1 - K.reluctantTempo * reluctant), 0.58, 1.3),
    amplitude: clamp(motion.amp * own.size * (1 - K.reluctantSize * reluctant), 0.55, 1.35),
    mood, reluctant,
  };
}
