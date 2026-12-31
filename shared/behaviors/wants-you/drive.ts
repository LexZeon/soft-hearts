/** From her numbers (against her own baseline) to how it is played: how big, how quick, how near, how often she looks over there. Pure. */
import { herMoodNow, liftOf } from '../../mood/reading';
import type { MoodView } from '../../mood';
import type { WantsView } from '../../foundation/mood-wants';
import { deriveDispositions } from '../reactions/dispositions';
import { WANTS_LOOK as K, WANTS_WAY, WANTS_WAYS, type WantsWay } from './knobs';
import { wantsWeights, type WantsWeights } from './weights';

export interface WantsDrive { weights: WantsWeights; size: number; speed: number; near: number; tense: number; glad: number; heavy: number; every: number; coaxed: number; /** A small one: fewer moments of it (beats.ts). */ few: boolean }
const clamp = (x: number, low: number, high: number) => Number.isFinite(x) ? Math.min(high, Math.max(low, x)) : low;

/** Her wish as her view has it now; asleep: none of it shows. */
export function wantsShowing(view: MoodView | null | undefined): WantsView | null {
  const wants = view?.snapshot?.wants;
  return wants && view.expressions !== false && view.fatigue?.sleeping !== true ? wants : null;
}
/** Jealous, curious, or just made up with: her hands and her back say it, so nothing else of hers that needs them begins (a hand to her chin, an automatic body motion). */
export function wantsHoldsBody(view: MoodView | null | undefined): boolean {
  return !!wantsShowing(view) && !view?.snapshot?.hurt;
}
export function wantsDrive(view: MoodView, wants: WantsView): WantsDrive {
  const weights = wantsWeights(deriveDispositions(view.parameters)), mood = herMoodNow(view);
  const lift = (c: 'O' | 'N' | 'C' | 'D' | 'E') => liftOf(mood, c), mix = (of: (way: (typeof WANTS_WAY)[WantsWay]) => number) => WANTS_WAYS.reduce((sum, w) => sum + weights[w] * of(WANTS_WAY[w]), 0);
  const t = view.fatigue, tired = t ? Math.max(clamp((t.A - K.tired.from) / (K.tired.full - K.tired.from), 0, 1), t.phase === 'drowsy' ? K.tired.drowsy : 0) : 0;
  const depth = clamp(wants.depth, 0, 100), deep = depth <= K.fullDepth ? K.shallow + (1 - K.shallow) * depth / K.fullDepth : 1 + (K.deepest - 1) * (depth - K.fullDepth) / (100 - K.fullDepth);
  const card = clamp(1 + (clamp(view.snapshot.intensity.expression, 0, 100) - 50) * K.card.perPoint, K.card.low, K.card.high);
  return {
    weights, size: (wants.eased === undefined ? deep : 1) * card * (1 + K.lively.size * lift('N')) * (1 - K.tired.size * tired),
    speed: mix(w => w.pace) * (1 + K.lively.speed * lift('N')) * (1 - K.tired.speed * tired),
    near: clamp(1 + K.close.lean * lift('O'), 0.5, 1.5), tense: clamp(1 + K.tense * lift('C'), 0.6, 1.4), glad: clamp(1 + K.glad * (lift('D') + lift('E')) / 2, 0.5, 1.4),
    heavy: K.tired.lids * tired, every: mix(w => w.every) * (1 + K.close.glance * lift('O')) / Math.sqrt(Math.max(0.3, 1 - K.tired.speed * tired)), coaxed: clamp(wants.coaxed, 0, 1), few: wants.kind === 'jealous' && depth < K.few,
  };
}
