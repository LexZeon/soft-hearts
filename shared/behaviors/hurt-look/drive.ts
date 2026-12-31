/**
 * From her mood numbers to how the look is played: how big, how quick, when she looks back. Everything is read against this card's own
 * baseline, so at her baseline every factor is 1 and the look is the one in knobs.ts. Pure.
 */
import type { MoodParameters, MoodValues } from '../../foundation/mood';
import { herMoodNow, liftOf } from '../../mood/reading';
import { HURT_LOOK as K, HURT_TEMPERS } from './knobs';
import type { HurtTemper } from './temper';

export interface HurtSource {
  temper: HurtTemper; depth: number; coaxed: number;
  /** Her numbers before the hurt's holding (HurtView.felt); absent: at her baseline. */
  felt?: Partial<MoodValues> | null; baseline: MoodParameters['baseline'];
  /** The card's evidence level (absent: 1). */
  evidence?: number;
  /** The card's expression intensity, 0–100. */
  expression: number;
  /** Sleep pressure 0–1, and drowsy now; absent: awake. */
  tired?: { A: number; drowsy: boolean } | null;
}
export interface HurtDrive {
  /** Times the look's amounts; times its pace; extra weight on her lids. */
  size: number; speed: number; heavy: number; idle: number;
  /** 0 not coaxed .. 1 all the way. */
  coaxed: number;
  /** Looks back: seconds between two, and how long one is. */
  peekEvery: number; peekHold: number;
}

const clamp = (x: number, low: number, high: number) => Number.isFinite(x) ? Math.min(high, Math.max(low, x)) : low;

export function hurtDrive(s: HurtSource): HurtDrive {
  // The one reading every feature takes (I-306), on the numbers as they were before the hurt's holding.
  const mood = s.felt ? herMoodNow({ snapshot: { values: s.felt as MoodValues, boredom: 0, longing: 0 }, parameters: { baseline: s.baseline, evidence: { level: s.evidence ?? 1 } } }) : null;
  const lively = liftOf(mood, 'N'), close = liftOf(mood, 'O'), t = s.tired;
  const tired = t ? Math.max(clamp((t.A - K.tired.from) / (K.tired.full - K.tired.from), 0, 1), t.drowsy ? K.tired.drowsy : 0) : 0;
  const depth = clamp(s.depth, 0, 100), deep = depth <= K.fullDepth
    ? K.shallow + (1 - K.shallow) * clamp((depth - 25) / (K.fullDepth - 25), 0, 1)
    : 1 + (K.deepest - 1) * (depth - K.fullDepth) / (100 - K.fullDepth);
  const card = clamp(1 + (clamp(s.expression, 0, 100) - 50) * K.card.perPoint, K.card.low, K.card.high);
  const coaxed = 1 - Math.exp(-K.coaxed * clamp(s.coaxed, 0, 20)), look = HURT_TEMPERS[s.temper];
  return {
    size: deep * card * (1 + K.lively.size * lively) * (1 - K.tired.size * tired),
    speed: look.pace * (1 + K.lively.speed * lively) * (1 - K.tired.speed * tired),
    heavy: K.tired.lids * tired, idle: 1 - (1 - look.idle) * (1 - 0.6 * coaxed), coaxed,
    peekEvery: K.peek.every * (1 - (1 - K.peek.coaxedEvery) * coaxed) * (1 - K.close.peek * (close > 0 ? close : close * 0.8)) / Math.sqrt(look.pace),
    peekHold: K.peek.hold * (1 + (K.peek.coaxedHold - 1) * coaxed) * (1 - K.tired.peek * tired),
  };
}
