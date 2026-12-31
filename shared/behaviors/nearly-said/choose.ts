/**
 * Who she is and how she feels now → how she takes it that you wrote something and did not say it. Read from her dispositions (50 = usual) and her
 * mood against her own baseline (shared/mood/reading.ts); at the baseline of a usual character every factor is 1. She chooses: never a fixed answer.
 */
import { sheChooses, type SheChoosesCandidate } from '../../foundation/she-chooses';
import { gain, liftOf, sleepyOf, type HerMood } from '../../mood/reading';
import { NEARLY_SAID as K } from './knobs';

export interface NearlyCharacter { readonly shy: number; readonly clingy: number; readonly lively: number; readonly restrained: number }
export interface NearlySource { readonly character: NearlyCharacter | null; readonly mood: Readonly<HerMood> | null }
/** 凑近一点等你；笑一下、慢慢点个头；垂下眼，再抬起来看你。 */
export type NearlyManner = 'lean' | 'soft' | 'lower';
export interface NearlyDrive { readonly size: number; /** Times the length of every beat of waiting. */ readonly wait: number; readonly pace: number; readonly smile: number; /** Seconds until she looks once more; null: she lets it be. */ readonly laterS: number | null }

const clamp = (v: number, low: number, high: number) => Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : low;
const off = (v: number | undefined) => clamp(((v ?? 50) - 50) / 50, -1, 1);
export const between = (random: () => number, [low, high]: readonly [number, number]) => low + (high - low) * clamp(random(), 0, 1);
const longingOf = (mood: Readonly<HerMood> | null) => clamp((mood?.M ?? 0) / 100, 0, 1);

/** C up (tense), shy: her eyes go down. O up (close), missing you, lively or clingy: she comes nearer. */
export function chooseNearly(s: NearlySource, random: () => number, recent: readonly NearlyManner[] = []): NearlyManner {
  const c = s.character, shy = off(c?.shy), warm = (off(c?.lively) + off(c?.clingy)) / 2, held = off(c?.restrained), tense = liftOf(s.mood, 'C'), close = liftOf(s.mood, 'O');
  const weight: Record<NearlyManner, number> = {
    lean: 0.7 * Math.exp(2 * warm - 1.4 * held - 0.9 * shy + 0.9 * close + 0.7 * longingOf(s.mood) - 1.2 * Math.max(0, tense) - 0.8 * sleepyOf(s.mood)),
    soft: Math.exp(0.5 * held + 0.4 * liftOf(s.mood, 'E') - 0.7 * Math.max(0, tense)),
    lower: 0.45 * Math.exp(2 * shy + 1.3 * tense - 0.9 * warm),
  };
  const candidates = (Object.keys(weight) as NearlyManner[]).map((id): SheChoosesCandidate<NearlyManner, null> => ({ id, label: id, weigh: () => ({ base: weight[id], reasons: [] }) }));
  return sheChooses({ candidates, now: null, random, recent, recentFactors: [0.6, 0.85] })?.id ?? 'soft';
}

export function nearlyDrive(s: NearlySource, random: () => number): NearlyDrive {
  const c = s.character, close = liftOf(s.mood, 'O'), longing = longingOf(s.mood), sleepy = sleepyOf(s.mood);
  const cares = clamp(K.later.chance * (1 + 0.35 * close + 0.3 * longing + 0.2 * off(c?.clingy)) * (1 - 0.7 * sleepy), 0, 1);
  return {
    size: clamp(1 + K.size.lively * off(c?.lively) - K.size.restrained * off(c?.restrained), K.size.low, K.size.high) * (1 - 0.25 * sleepy),
    wait: gain(close, 0.35, 0.7, 1.35) * (1 + 0.3 * longing) * (1 - 0.3 * sleepy) * (1 - 0.2 * Math.max(0, off(c?.shy))),
    pace: clamp((1 + 0.2 * liftOf(s.mood, 'N')) * (1 - 0.35 * sleepy), 0.6, 1.25),
    smile: clamp(1 + 0.35 * liftOf(s.mood, 'E') + 0.3 * close - 0.4 * Math.max(0, liftOf(s.mood, 'C')), 0.4, 1.4),
    laterS: clamp(random(), 0, 1) < cares ? between(random, K.later.after) * (1 - 0.3 * longing) * gain(close, -0.25, 0.7, 1.2) : null,
  };
}
