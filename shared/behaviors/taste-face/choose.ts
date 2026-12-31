/**
 * Which way she shows a taste, and how much: from her character (the reaction dispositions), how strongly the card lets her face
 * show, whether she is sleepy, and a little chance; never the same way twice running for one taste. Pure.
 */
import type { Dispositions } from '../reactions/dispositions';
import type { FeedVerdict } from '../../senses';
import { liftOf, type HerMood } from '../../mood/reading';
import { TASTE_WAYS, type Taste, type TasteFaceCue, type TasteWay } from './interface';

/** The taste of a recognised bite, or null when there is nothing for her face to say (an ordinary food, or unclear). */
export function tasteOf(verdict: Pick<FeedVerdict, 'edible' | 'category' | 'liking'>): Taste | null {
  if (!verdict.edible) return verdict.category === '不是吃的' ? 'notFood' : null;
  return verdict.liking === '爱吃' ? 'loved' : verdict.liking === '不爱吃' ? 'disliked' : null;
}

export interface TasteNow {
  readonly dispositions: Dispositions;
  /** The card's expression strength (mood snapshot intensity.expression, 0–100; 50 ordinary). */
  readonly intensity: number;
  readonly sleepy: boolean;
  /** Her present mood (shared/mood/reading.ts). Absent, or at her baseline: her character alone. */
  readonly mood?: HerMood | null;
}

const over = (value: number) => Number.isFinite(value) ? Math.max(0, value - 50) / 50 : 0;

/** How likely each way is for her (a shy one looks away, a lively one shows it openly). */
const LEAN: Readonly<Record<TasteWay, (d: Dispositions) => number>> = {
  shine: d => 1.4 + 1.5 * over(d.lively),
  beam: d => 1 + over(d.clingy),
  bashful: d => 0.15 + 4 * over(d.shy),
  wince: d => 1.4 + over(d.volatile) + over(d.lively),
  wry: d => 0.9 + over(d.restrained),
  aside: d => 0.3 + 3 * over(d.shy),
  tilt: () => 1.4,
  double: d => 0.6 + 1.5 * over(d.lively),
};

/**
 * Her present mood over her character (I-306): more joy than usual (D) shows more openly, closer than usual (O) she is more bashful, less
 * joy than usual turns a dislike or a puzzle into the quieter ways. Exactly 1 at her baseline.
 */
function moodLean(way: TasteWay, mood: HerMood | null | undefined): number {
  const d = liftOf(mood, 'D'), o = liftOf(mood, 'O');
  if (way === 'shine' || way === 'beam') return 1 + Math.max(0, d);
  if (way === 'bashful') return 1 + Math.max(0, o);
  return way === 'wry' || way === 'aside' || way === 'tilt' ? 1 - Math.min(0, d) : 1;
}

/** The face for this taste now, or null when her card shows no expression at all. */
export function chooseTasteFace(id: string, taste: Taste, now: TasteNow, previous: TasteWay | null = null, random: () => number = Math.random): TasteFaceCue | null {
  if (!(now.intensity > 0)) return null;
  const d = now.dispositions, all: readonly TasteWay[] = TASTE_WAYS[taste], ways = all.filter(way => way !== previous || all.length < 2);
  const weights = ways.map(way => Math.max(0.01, LEAN[way](d) * moodLean(way, now.mood))), total = weights.reduce((sum, w) => sum + w, 0);
  let roll = random() * total, way = ways[ways.length - 1]!;
  for (let i = 0; i < ways.length; i++) { roll -= weights[i]!; if (roll < 0) { way = ways[i]!; break; } }
  // A restrained character shows little; a lively or quick-to-feel one more; the card's own expression strength scales it.
  const own = 0.85 + 0.15 * over(d.lively) + 0.1 * over(d.volatile) - 0.5 * over(d.restrained);
  const card = Math.min(1.15, Math.max(0.55, 0.5 + now.intensity / 100));
  const strength = Math.min(1, Math.max(0.55, own * card * (now.sleepy ? 0.6 : 1) * (taste === 'loved' ? 1 + 0.3 * liftOf(now.mood, 'D') : 1) + (random() - 0.5) * 0.14));
  return { id, kind: 'taste', taste, way, side: random() < 0.5 ? 1 : -1, strength: Math.round(strength * 100) / 100 };
}
