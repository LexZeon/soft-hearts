/**
 * Surprised with all of her (I-314): the surprised face alone was an open mouth on a body that went on standing. A flinch first (back, up, her shoulders with it),
 * her hands come up her own way, a breath held, wide; then it lets go with her head a little to one side. Laid with the surprised expression whoever asked for
 * it (window-startle.ts), only as big and as long as that. Pure.
 */
import type { MoodView } from '../../mood/mood-runtime';
import { herMoodNow, liftOf, sleepyOf } from '../../mood/reading';
import { hurtTemper } from '../hurt-look/temper';
import { deriveDispositions } from '../reactions/dispositions';
import type { NegativeWay } from './knobs';

export interface StartlePose { pitch: number; neckPitch: number; roll: number; torsoPitch: number; shoulderUp: number; forward: number; dip: number; wide: number; browUp: number; round: number; up: number; chest: number; relief: number }
export const STARTLE_CHANNELS = ['pitch', 'neckPitch', 'roll', 'torsoPitch', 'shoulderUp', 'forward', 'dip', 'wide', 'browUp', 'round', 'up', 'chest', 'relief'] as const satisfies readonly (keyof StartlePose)[];
type Part = Readonly<Partial<StartlePose>>;
export const STARTLE = Object.freeze({
  // 用户可能怎么说：惊讶看不出来／吓得太夸张
  // 怎么调：flinch 是一下子往后缩（度、身高千分之几），stay 是定住那一会儿，after 是松下来时歪头；hands：up 手猛地收到腰前（抬高、掌心对着你会像投降或打招呼），chest 右手按到胸口，relief 松下来时手按着胸口缓一缓
  look: {
    turned: { flinch: { pitch: -8, neckPitch: -3, torsoPitch: -8, shoulderUp: 15, forward: -26, dip: -9 }, stay: { pitch: -4, torsoPitch: -4, shoulderUp: 8, forward: -8, wide: 1, browUp: 1, round: 0.6, up: 1, relief: 1 }, after: { roll: 8, pitch: 4, torsoPitch: 3, shoulderUp: -5 }, size: 1.05 },
    stubborn: { flinch: { pitch: -7, neckPitch: -3, torsoPitch: -5, shoulderUp: 11, forward: -18, dip: -4 }, stay: { pitch: -4, torsoPitch: -3, shoulderUp: 6, forward: -7, wide: 1, browUp: 1, round: 0.9, chest: 1, relief: 1 }, after: { roll: 5, pitch: 4, shoulderUp: -5 }, size: 0.95 },
    quiet: { flinch: { pitch: -7, neckPitch: -3, torsoPitch: -5, shoulderUp: 13, forward: -22, dip: -7 }, stay: { pitch: -2, torsoPitch: -2, shoulderUp: 7, forward: -7, wide: 1, browUp: 1, round: 0.9, up: 1, chest: 1, relief: 1 }, after: { roll: 7, pitch: 5, shoulderUp: -4 }, size: 1 },
  } as Readonly<Record<NegativeWay, { flinch: Part; stay: Part; after: Part; size: number }>>,
  /** 秒：缩到底、开始收回、收完；手比眼睛晚多少、抬到、开始放下、放完；开始歪头松气、松到、慢慢站回去、全完。 */
  times: { in: 0.17, back: 0.32, backFor: 0.55, handsFrom: 0.07, handsIn: 0.26, handsBack: 0.95, handsFor: 0.6, after: 0.85, afterFor: 0.6, goes: 2.5, goesFor: 1, over: 3.5 },
  /** N（警觉）高，缩得大一点；困了小一点。 */
  lively: 0.2, tired: 0.4,
  /** 说着话时身子留几成（惊讶几乎总在一句话里，手照样抬）；摸着她时留几成，手不抬。 */
  speaking: 0.8, touched: 0.3,
});
const S = (x: number) => { const u = Math.min(1, Math.max(0, x)); return u * u * u * (10 + u * (6 * u - 15)); };

export interface StartleWho { way: NegativeWay; size: number }
/** Whose surprise it is: her own way of taking things, and how wide awake. */
export function startleWho(view: MoodView | null | undefined): StartleWho {
  if (!view) return { way: 'stubborn', size: 1 };
  const way = hurtTemper(deriveDispositions(view.parameters)), mood = herMoodNow(view);
  return { way, size: STARTLE.look[way].size * (1 + STARTLE.lively * liftOf(mood, 'N')) * (1 - STARTLE.tired * (mood ? sleepyOf(mood) : 0)) };
}
/** `t` s after it began, `level` 0..1 of the expression now, `peak` the most it was: she never stays startled longer than her face. */
export function startlePose(t: number, level: number, peak: number, who: StartleWho): StartlePose {
  const out = Object.fromEntries(STARTLE_CHANNELS.map(c => [c, 0])) as unknown as StartlePose, T = STARTLE.times, look = STARTLE.look[who.way];
  if (!(peak > 0)) return out;
  const share = Math.min(1, level / (0.55 * peak)), flinch = S(t / T.in) * (1 - S((t - T.back) / T.backFor)), hands = S((t - T.handsFrom) / T.handsIn) * (1 - S((t - T.handsBack) / T.handsFor)), after = S((t - T.after) / T.afterFor), left = after * (1 - S((t - T.goes) / T.goesFor)); // what lingers when her face has let go
  for (const [c, v] of Object.entries(look.flinch) as [keyof StartlePose, number][]) out[c] += v * flinch * who.size * peak;
  for (const [c, v] of Object.entries(look.stay) as [keyof StartlePose, number][]) out[c] += c === 'relief' ? v * S((t - T.handsBack) / 0.9) * (1 - S((t - T.goes) / T.goesFor)) : c === 'up' || c === 'chest' ? v * hands * share : c === 'wide' || c === 'browUp' || c === 'round' ? v * share * peak * (c === 'round' ? 1 - 0.5 * after : 1) : v * S(t / T.in) * share * who.size * peak * (1 - 0.6 * after);
  for (const [c, v] of Object.entries(look.after) as [keyof StartlePose, number][]) out[c] += v * left * who.size;
  return out;
}
