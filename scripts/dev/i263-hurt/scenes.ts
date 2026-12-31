/** I-263: the hurts the numbers and the pictures play on the three bundled characters, each with its own card (pure: no node, no DOM). */
import gene from '../../../shared/cards/presets/gene-balanced-card.json';
import mumi from '../../../shared/cards/presets/mumi-card.json';
import one from '../../../shared/cards/presets/one-card.json';
import { effectiveCharacterMood } from '../../../shared/cards/character-cards';
import type { MoodParameters } from '../../../shared/foundation/mood';
import { deriveDispositions, type MoodView } from '../../../shared/mood';
import { hurtView, type HurtScene } from '../../../tests/helpers/hurt-scene';
import type { StandScript } from '../i292-standing/loop';

export const HURT_MODELS = ['gene', 'one', 'mumi'] as const;
export type HurtModel = typeof HURT_MODELS[number];
const CARDS = { gene, one, mumi } as unknown as Record<HurtModel, { card: Parameters<typeof effectiveCharacterMood>[0] }>;
export const cardOf = (model: HurtModel): MoodParameters => effectiveCharacterMood(CARDS[model].card);
export const dispositionsOf = (model: HurtModel) => deriveDispositions(cardOf(model));

/** The moments: one harsh line just now; then two pats. */
export const MOMENTS: Readonly<Record<string, Partial<HurtScene>>> = Object.freeze({
  hurt: { kind: 'cross' }, sad: { kind: 'sad' }, coaxed: { kind: 'cross', coaxed: ['pat', 'pat'] }, none: { kind: 'none' },
  up: { kind: 'cross', before: { N: 30, O: 20 } }, low: { kind: 'cross', before: { N: -30, O: -30 } }, tired: { kind: 'cross', tired: 0.95 },
});
export const momentView = (model: HurtModel, moment: string, on: boolean, over: Partial<HurtScene> = {}): MoodView =>
  hurtView({ on, ...MOMENTS[moment], parameters: cardOf(model), characterId: `i263-${model}`, ...over });

/** Calm until `at`, the moment from there; a still cursor by her side. */
export function hurtScript(model: HurtModel, moment: string, on: boolean, at = 2, over: Partial<StandScript> = {}): StandScript {
  const calm = momentView(model, 'none', on), view = momentView(model, moment, on);
  return { seconds: 14, pointer: () => ({ x: 0.1, y: 0.2 }), view: t => t < at ? calm : view, ...over };
}
