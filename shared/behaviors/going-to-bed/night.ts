/**
 * Which way she sleeps tonight. Pure: chosen once a night by the host (electron/mood/sleep-night.ts keeps it, so a restart keeps it too) and handed to
 * the stage as an order: the first that fits where she is seen is the one (src/stage/sleep-framing.ts), the rest are there for a window it does not fit.
 *
 *   side   on her side, her head on her pillow, facing you      E (settled), O (close), M (she missed you); a clingy character
 *   desk   her cheek on her folded arms (as before)             A (dropped off), N (wound up), C (tense): not quite in bed; a restless 睡相
 *
 * At her usual, with a middle character, both are equally likely; last night's counts less (knobs `again`). Which way round she lies is not drawn
 * here: it is where there is room beside her on the screen.
 */
import { liftOf, sleepyOf, type HerMood } from '../../mood/reading';
import { GOING_TO_BED_KNOBS, type GoingToBedKnobs } from './knobs';

export const BED_POSES = Object.freeze(['side', 'desk'] as const);
export type BedPose = typeof BED_POSES[number];
export const isBedPose = (v: unknown): v is BedPose => typeof v === 'string' && (BED_POSES as readonly string[]).includes(v);

/** Her character's numbers, 0..100, 50 the middle (the six reaction dispositions the user can drag; missing: the middle). */
export interface Sleeperish { readonly clingy?: number; readonly shy?: number; readonly lively?: number; readonly restrained?: number }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const of = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? clamp((v - 50) / 50, -1, 1) : 0;

/** How much each draws her tonight (over 0). `habit`: her 睡相, -1 calm .. 1 restless. */
export function bedWeights(mood: Readonly<HerMood> | null, who: Sleeperish, habit: number, hurt: boolean, k: GoingToBedKnobs['night'] = GOING_TO_BED_KNOBS.night): Record<BedPose, number> {
  const D = liftOf(mood, 'D'), O = liftOf(mood, 'O'), E = liftOf(mood, 'E'), N = liftOf(mood, 'N'), C = liftOf(mood, 'C');
  const M = clamp((mood?.M ?? 0) / 100, 0, 1) || 0, A = mood ? sleepyOf(mood) - 1 : 0, h = clamp(Number.isFinite(habit) ? habit : 0, -1, 1);
  const clingy = of(who.clingy), shy = of(who.shy), lively = of(who.lively), restrained = of(who.restrained), sad = hurt ? 1 : 0;
  const pull: Record<BedPose, number> = {
    side: 0.6 * E + 0.9 * O + 0.4 * M + 0.6 * clingy + 0.3 * shy - 0.3 * C - 0.3 * h,
    desk: 0.8 * N + 0.5 * C + 0.4 * A + 0.3 * D - 0.4 * E + 0.3 * lively + 0.2 * restrained + 0.3 * h + 0.4 * sad,
  };
  const out = {} as Record<BedPose, number>, ground = clamp(k.ground, 0, 1);
  for (const pose of BED_POSES) out[pose] = ground + (1 - ground) * Math.exp(1.6 * clamp(pull[pose], -1.4, 1.4));
  return out;
}

/** Tonight's order: drawn without replacement by the weights; last night's comes last unless `again` lets it in. */
export function bedOrder(weights: Readonly<Record<BedPose, number>>, last: BedPose | null, rng: () => number, k: GoingToBedKnobs['night'] = GOING_TO_BED_KNOBS.night): BedPose[] {
  const left = new Map<BedPose, number>(BED_POSES.map(p => [p, Math.max(1e-6, weights[p]) * (p === last ? clamp(k.again, 0, 1) : 1)])), out: BedPose[] = [];
  while (left.size) {
    const total = [...left.values()].reduce((a, b) => a + b, 0);
    if (!(total > 0)) { out.push(...left.keys()); break; }
    let r = clamp(rng(), 0, 1 - 1e-12) * total, pick: BedPose | null = null;
    for (const [pose, w] of left) { if (w <= 0) continue; pick = pose; r -= w; if (r < 0) break; }
    out.push(pick!); left.delete(pick!);
  }
  return out;
}

/** The night a moment belongs to, `2026-12-24`: from `turnsAtHour` to the same hour next day, by her own (the computer's) clock. */
export function nightOf(wallMs: number, k: GoingToBedKnobs['night'] = GOING_TO_BED_KNOBS.night): string {
  const at = new Date(wallMs); at.setHours(at.getHours() - k.turnsAtHour);
  const two = (v: number) => String(v).padStart(2, '0');
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
}
