/** How much of each way she has it, from her six dispositions (deriveDispositions(card)); a mix, never one of three boxes, never from who she is. Pure. */
import type { Dispositions } from '../reactions/dispositions';
import { WANTS_LOOK, WANTS_WAYS, type WantsWay } from './knobs';

export type WantsWeights = Readonly<Record<WantsWay, number>>;
export function wantsWeights(d: Dispositions): WantsWeights {
  const score: Record<WantsWay, number> = { direct: d.lively + d.clingy - d.restrained, stubborn: 1.5 * d.restrained + 0.5 * (100 - d.soothable) - 50, quiet: 1.5 * d.shy + 0.5 * (100 - d.lively) - 50 };
  const top = Math.max(...WANTS_WAYS.map(w => score[w])), raw = WANTS_WAYS.map(w => Math.exp((score[w] - top) / WANTS_LOOK.mix)), sum = raw.reduce((a, b) => a + b, 0);
  return Object.fromEntries(WANTS_WAYS.map((w, i) => [w, raw[i] / sum])) as Record<WantsWay, number>;
}
