/**
 * Who she is and how she feels now → how curious and how shy her looking is. Read from her dispositions (50: usual) and her present mood
 * against her own baseline (shared/mood/reading.ts, handed in as LookMood); a usual character at her baseline has 1 everywhere and 0 shyness. Continuous. Pure.
 */
import { REAL_LOOKING } from './knobs';

export interface LookCharacter { readonly shy: number; readonly clingy: number; readonly lively: number; readonly restrained: number }
/** Her mood now: D, O, N, C off her own baseline (-1..1), how sleepy (0..1), boredom and longing (0..100), and whether she is hurt. */
export interface LookMood { readonly D: number; readonly O: number; readonly N: number; readonly C: number; readonly sleepy: number; readonly B: number; readonly M: number; readonly hurt?: boolean }
export interface LookTemper {
  /** How often and how readily something draws her eyes, and how long they stay. */ readonly curious: number; readonly stay: number;
  /** How quickly she turns to it. */ readonly quick: number;
  /** -1 (bold) .. 1 (very shy): what she does with a look at you. */ readonly shy: number;
  /** How often she steals a look at you. */ readonly fond: number;
  /** The chance that she looks away when you notice it, 0..1. */ readonly flee: number;
}
export const USUAL_LOOKER: Readonly<LookTemper> = Object.freeze({ curious: 1, stay: 1, quick: 1, shy: 0, fond: 1, flee: REAL_LOOKING.caught.flee });

const clamp = (v: number, low: number, high: number) => Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : low;
const off = (v: number | undefined) => clamp(((v ?? 50) - 50) / 50, -1, 1);
/** Boredom and longing count from a good part up: a little of either is any day. */
const much = (v: number | undefined) => clamp(((v ?? 0) - 40) / 60, 0, 1);

export function lookTemper(c: Partial<LookCharacter> | null | undefined, mood: Readonly<LookMood> | null): LookTemper {
  const k = REAL_LOOKING.mood, { sleepy = 0, D = 0, N = 0, C = 0, O = 0 } = mood ?? {}, M = much(mood?.M);
  const awake = (1 - k.sleepy * sleepy) * (mood?.hurt ? k.hurt : 1), // hurt: little draws her eyes, and she does not steal looks at you
     shy = clamp(off(c?.shy) * 0.85 + 0.35 * Math.max(0, C) - 0.25 * O - 0.2 * off(c?.lively), -1, 1);
  return {
    curious: clamp((1 + k.curiousD * D + k.bored * much(mood?.B) + k.lively * off(c?.lively) - k.restrained * off(c?.restrained)) * awake, 0.2, 2.2),
    stay: clamp((1 + 0.35 * D) * (1 - k.tenseShorter * Math.max(0, C)) * (1 + 0.3 * sleepy), 0.5, 1.6),
    quick: clamp((1 + k.quickN * N) * (1 - 0.45 * sleepy), 0.5, 1.5),
    shy,
    fond: clamp((1 + k.longing * M + 0.4 * O + 0.35 * off(c?.clingy) + 0.2 * Math.max(0, shy)) * awake, 0.3, 2.4),
    flee: clamp(REAL_LOOKING.caught.flee + 0.5 * shy + 0.2 * Math.max(0, C) - 0.2 * Math.max(0, O), 0.03, 0.97),
  };
}
