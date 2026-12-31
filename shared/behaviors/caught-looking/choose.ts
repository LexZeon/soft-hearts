/**
 * Who she is and how she feels now → how she looks at you and what she does when you catch her. All of it read from her dispositions
 * (50 = usual) and her present mood against her own baseline (shared/mood/reading.ts); at the baseline of a usual character every factor
 * is 1. She chooses (she-chooses.ts): her character leans it, it is never a fixed answer. Pure.
 */
import { sheChooses, type SheChoosesCandidate } from '../../foundation/she-chooses';
import { gain, liftOf, sleepyOf, type HerMood } from '../../mood/reading';
import { CAUGHT_AGAIN, CAUGHT_LOOKING as K, PRETENDS, type Pretend } from './knobs';

export interface CaughtCharacter { readonly shy: number; readonly clingy: number; readonly lively: number; readonly restrained: number }
/** 慌：别开、装作在忙、又瞄一眼；装：若无其事地转开；大胆：不躲，看回来。 */
export type CaughtManner = 'flustered' | 'cool' | 'bold';
export interface CaughtSource { readonly character: CaughtCharacter | null; readonly mood: Readonly<HerMood> | null; /** What she is doing in her own life now. */ readonly doing?: string | null; /** Times she was caught lately. */ readonly again?: number }

const clamp = (v: number, low: number, high: number) => Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : low;
const off = (v: number | undefined) => clamp(((v ?? 50) - 50) / 50, -1, 1);
const longingOf = (mood: Readonly<HerMood> | null) => clamp((mood?.M ?? 0) / 100, 0, 1);
const between = (random: () => number, [low, high]: readonly [number, number]) => low + (high - low) * clamp(random(), 0, 1);

/** Seconds until she next wants to steal a look: sooner missing you or closer than usual, later sleepy (I-309 B19: no floor; the mood sets it). */
export function nextPeekS(s: CaughtSource, random: () => number, first = false): number {
  const wish = 1 / (1 + K.often.longing * longingOf(s.mood) + K.often.close * Math.max(0, liftOf(s.mood, 'O')) + 0.15 * off(s.character?.clingy)) * (1 + K.often.sleepy * sleepyOf(s.mood));
  const minutes = K.often.everyMin * wish * (1 + K.often.jitter * (2 * clamp(random(), 0, 1) - 1));
  return 60 * (first ? minutes * K.often.first : minutes);
}
/** How long her eyes stay on you (s). */
export function lookS(s: CaughtSource, random: () => number): number {
  return between(random, K.peek.look) * (1 + K.peek.longing * longingOf(s.mood)) * gain(liftOf(s.mood, 'O'), K.peek.close, 0.7, 1.4) * (1 - K.peek.shy * Math.max(0, off(s.character?.shy))) * (1 - 0.4 * sleepyOf(s.mood));
}

const MANNERS: Readonly<Record<CaughtManner, string>> = { flustered: '慌了，别开', cool: '装作没事', bold: '不躲，看回来' };
/** How she takes being caught. C up (tense): more likely to flee; O up (close): more likely to look back. */
export function chooseManner(s: CaughtSource, random: () => number, recent: readonly CaughtManner[] = []): CaughtManner {
  const c = s.character, shy = off(c?.shy), warm = (off(c?.lively) + off(c?.clingy)) / 2, held = off(c?.restrained);
  const tense = liftOf(s.mood, 'C'), close = liftOf(s.mood, 'O'), again = Math.min(3, s.again ?? 0);
  const weight: Record<CaughtManner, number> = {
    flustered: Math.exp(1.5 * shy - 1.1 * Math.max(0, held) + 0.9 * tense - 0.4 * warm),
    cool: 0.4 * Math.exp(2.6 * held + 0.4 * tense - 0.6 * warm),
    bold: 0.35 * Math.exp(2.6 * warm - 2.2 * shy - 0.8 * held + 1.1 * close - 1.4 * Math.max(0, tense)) * (1 + CAUGHT_AGAIN.bolder * again),
  };
  const candidates = (Object.keys(MANNERS) as CaughtManner[]).map((id): SheChoosesCandidate<CaughtManner, null> => ({ id, label: MANNERS[id], weigh: () => ({ base: weight[id], reasons: [] }) }));
  return sheChooses({ candidates, now: null, random, recent, recentFactors: [0.75, 0.9] })?.id ?? 'flustered';
}

const DOING: Readonly<Record<string, Pretend>> = { humming: 'hum', thinking: 'think', daydream: 'space', drowsy: 'doze' };
/** What she pretends: likeliest what she was doing anyway, then by who she is; hardly the same twice running. */
export function choosePretend(s: CaughtSource, random: () => number, recent: readonly Pretend[] = []): Pretend {
  const c = s.character, sleepy = sleepyOf(s.mood);
  const base: Record<Pretend, number> = { hair: 1.3 * gain(off(c?.shy), 0.6, 0.4, 1.6), hum: 0.8 * gain(off(c?.lively), 0.9, 0.2, 1.9) * gain(liftOf(s.mood, 'E'), 0.6, 0.4, 1.6),
    think: 0.8 * gain(off(c?.restrained), 0.8, 0.3, 1.8), space: 0.8 * gain(liftOf(s.mood, 'C'), 0.6, 0.5, 1.6), doze: 1.6 * sleepy };
  const mine = DOING[s.doing ?? ''];
  const candidates = PRETENDS.map((id): SheChoosesCandidate<Pretend, null> => ({ id, label: id, weigh: () => ({ base: base[id] * (id === mine ? 2.2 : 1), reasons: [] }) }));
  return sheChooses({ candidates, now: null, random, recent, recentFactors: [0.15, 0.6] })?.id ?? 'hair';
}

export interface CaughtDrive {
  readonly size: number;
  /** Times the pace of every beat. */ readonly pace: number;
  readonly pretendS: number; readonly metS: number;
  /** She dares a second look. */ readonly second: boolean;
  readonly smile: number;
  /** 0..1 before her card's blush size. */ readonly blush: number;
}
export function caughtDrive(manner: CaughtManner, s: CaughtSource, random: () => number): CaughtDrive {
  const c = s.character, shy = off(c?.shy), tense = liftOf(s.mood, 'C'), close = liftOf(s.mood, 'O'), sleepy = sleepyOf(s.mood), again = Math.min(3, s.again ?? 0);
  return {
    size: clamp(K.size.all * (1 + K.size.lively * off(c?.lively) - K.size.restrained * off(c?.restrained)), K.size.low, K.size.high) * (1 - 0.2 * sleepy),
    pace: clamp((1 + 0.3 * liftOf(s.mood, 'N') + 0.25 * Math.max(0, tense)) * (1 - 0.35 * sleepy), 0.6, 1.4),
    pretendS: between(random, K.beats.pretend) * (1 + 0.45 * tense) * gain(close, -0.45, 0.6, 1.3) * (1 - CAUGHT_AGAIN.shorter * Math.min(1, again / 2)),
    metS: between(random, manner === 'bold' ? K.beats.boldMet : K.beats.met) * gain(close, 0.4, 0.7, 1.4),
    // Far tenser than usual she does not dare; otherwise she nearly always does.
    second: manner === 'bold' || clamp(random(), 0, 1) < clamp(1 - 2.2 * Math.max(0, tense) - 0.25 * Math.max(0, shy), 0, 1),
    smile: clamp(1 + 0.4 * liftOf(s.mood, 'E') + 0.35 * close + CAUGHT_AGAIN.smile * Math.min(1, again / 2), 0.4, 1.6),
    blush: clamp(K.blush[manner] * (1 + K.blush.shy * shy + K.blush.tense * tense), 0, 1),
  };
}
