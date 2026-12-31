/** From her mood to which of the looks she has, how much of it and how quick. No name of a mood is read, and none of a character. Pure. */
import type { MoodView } from '../../mood/mood-runtime';
import { herMoodNow, hurtShowing, liftOf } from '../../mood/reading';
import { hurtTemper } from '../hurt-look/temper';
import { showStrengths } from '../mood-show/strengths';
import { deriveDispositions } from '../reactions/dispositions';
import { NEGATIVE_LOOK, NEGATIVE_LOOKS as K, type NegativeKind, type NegativeLook, type NegativeWay } from './knobs';

export interface NegativeAsk { kind: NegativeKind; way: NegativeWay; look: NegativeLook; /** 0..1 how much of it. */ strength: number; size: number; speed: number; /** Extra weight of her lids; how much sooner she looks back (1: as written). */ heavy: number; looks: number; /** The hurt it is about: another one plays its beginning again. */ of: string }
const clamp = (x: number, low: number, high: number) => Number.isFinite(x) ? Math.min(high, Math.max(low, x)) : low;

/**
 * Null: nothing of hers here (or another look has it: the hurt of a quiet one, and of one who will not say so, stays with ../hurt-look/; knobs.ts says why).
 * You in danger is not asked here: the caller hands a view without expressions then (window-held-looks.ts). You feeling low, or a fright of hers: she has no
 * cross face and no sorrow of her own for you; the mood engine holds a hurt back in those (mood-hurt.ts), and this what comes from her numbers.
 */
export function negativeAsk(view: MoodView | null | undefined): NegativeAsk | null {
  if (!view || view.expressions !== true || view.fatigue?.sleeping === true) return null;
  const s = view.snapshot, hurt = hurtShowing(view), low = s.context === 'concern' || s.context === 'fright', mood = herMoodNow(view);
  let kind: NegativeKind | null = null, strength = 0;
  if (hurt) { kind = hurt.kind === 'sad' ? 'sad' : 'hurt'; strength = clamp(0.62 + 0.38 * (hurt.depth - 25) / 35, 0.62, 1) * (1 - Math.min(K.coaxed.most, 1 - Math.exp(-K.coaxed.by * hurt.coaxed))); }
  else if (!low && mood) { const all = showStrengths(mood); [kind, strength] = all.tense >= all.heavy ? ['angry', all.tense] : ['sad', all.heavy]; }
  if (!kind || strength <= 0.02) return null;
  const way = hurtTemper(deriveDispositions(view.parameters)), look = NEGATIVE_LOOK[kind][way]; if (!look) return null;
  const felt = hurt?.felt ? herMoodNow({ ...view, snapshot: { ...s, values: hurt.felt } }) : mood, lively = liftOf(felt, 'N'), close = liftOf(felt, 'O');
  const tired = clamp(((view.fatigue?.A ?? 0) - K.tired.from) / (K.tired.full - K.tired.from), 0, 1), of = (x: number | undefined) => clamp(x ?? 50, 0, 100);
  const card = clamp(1 + K.character.perPoint * ((of(s.intensity?.expression) + of(s.intensity?.posture)) / 2 - 50), K.character.low, K.character.high);
  return { kind, way, look, strength, size: card * (1 + K.lively.size * lively) * (1 - K.tired.size * tired), speed: (1 + K.lively.speed * lively) * (1 - K.tired.speed * tired), heavy: K.tired.lids * tired, looks: 1 - K.close.looks * close, of: `${view.characterId}:${kind}:${hurt?.cause ?? ''}` };
}
/** What of her mood's own look (../mood-show/) this has taken over: that one leaves it out. */
export const negativeTakes = (ask: NegativeAsk | null, hurt: boolean): readonly ('tense' | 'heavy')[] => !ask || hurt ? [] : ask.kind === 'angry' ? ['tense'] : ['heavy'];
