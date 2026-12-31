// How she is following what you watch, from her mood against her own usual (shared/mood/reading.ts). At her baseline: nothing to say about it
// and nothing left out. The strongest pull wins; a small one is not worth a word.
import { liftOf, sleepyOf, type HerMood } from '../../mood';
import { FOLLOWING_AS_USUAL, type Feel, type Following } from './interface';
import { WATCH_TOGETHER_KNOBS } from './knobs';

const up = (value: number): number => Math.max(0, value);

/**
 * `awake`: her sleep model says she is awake now (the user talking to her holds her up, however tired the day made her). The same turn tells
 * her she is not sleepy (shared/brain/turn-awareness.ts), so she follows it like someone awake.
 */
export function followingOf(mood: Readonly<HerMood> | null | undefined, awake = false, knobs = WATCH_TOGETHER_KNOBS): Following {
  if (!mood) return FOLLOWING_AS_USUAL;
  const D = liftOf(mood, 'D'), O = liftOf(mood, 'O'), E = liftOf(mood, 'E'), N = liftOf(mood, 'N'), C = liftOf(mood, 'C'), sleepy = awake ? 0 : sleepyOf(mood);
  const pulls: readonly [Feel, number][] = [
    ['sleepy', sleepy],
    ['gripped', up(C) * 0.7 + up(Math.min(N, C)) * 0.6],
    ['eager', up(D) * 0.6 + up(N) * 0.5 - up(C)],
    ['close', up(O) * 0.9 - up(C) * 0.5],
    ['easy', up(E) * 0.8 - up(N) * 0.5],
    ['restless', up(mood.B - 60) / 40 * 0.8],
    ['flat', up(-D) * 0.8],
  ];
  const [feel, pull] = pulls.reduce((best, item) => item[1] > best[1] ? item : best);
  return { feel: pull >= knobs.feelFrom ? feel : null, sleepy };
}

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));
const lean = (value: unknown): number => typeof value === 'number' && Number.isFinite(value) ? clamp(value, 0, 1) - 0.5 : 0;

/**
 * How much she wants to say something at a pause, 0.05..0.9. Her usual: one in two, moved by what she is like (playful, close, cautious).
 * Reward and closeness make her chattier, a heavy heart and sleep quieter; a bored her is glad of something to talk about.
 */
export function wantsToSpeak(mood: Readonly<HerMood> | null | undefined, tendencies: Partial<Record<'playful' | 'cautious' | 'close', number>> = {}): number {
  const own = 0.2 * lean(tendencies.playful) + 0.15 * lean(tendencies.close) - 0.25 * lean(tendencies.cautious);
  const now = mood ? 0.25 * liftOf(mood, 'D') + 0.15 * liftOf(mood, 'O') + 0.1 * liftOf(mood, 'N') - 0.25 * up(liftOf(mood, 'C')) - 0.3 * sleepyOf(mood) + 0.1 * up(mood.B - 60) / 40 : 0;
  return clamp(0.5 + own + now, 0.05, 0.9);
}
