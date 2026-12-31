/** I-233, I-309: sitting beside you, on the bundled characters, each with its own card, for the numbers and the pictures (pure: no node, no DOM). */
import type { MoodValues } from '../../../shared/foundation/mood';
import type { HerLifeActivity } from '../../../shared/stage/her-life';
import type { MoodView } from '../../../shared/mood';
import { cardOf, momentView, type HurtModel } from '../i263-hurt/scenes';
import type { StandScript } from '../i292-standing/loop';

export const QUIET_MODELS = ['gene', 'one', 'mumi'] as const;
export type QuietModel = HurtModel;
export interface QuietScene { activity?: HerLifeActivity; before?: Partial<MoodValues>; tired?: number; longing?: number; weights?: Partial<Record<'playful' | 'close' | 'comfortable' | 'cautious', number>> }

export function quietViewOf(model: QuietModel, beside: boolean, scene: QuietScene = {}): MoodView {
  const card = cardOf(model), parameters = scene.weights ? { ...card, weights: { ...card.weights, ...scene.weights } } : card;
  const view = momentView(model, 'none', false, { parameters, ...(scene.before ? { before: scene.before } : {}), ...(scene.tired !== undefined ? { tired: scene.tired } : {}) });
  return { ...view, snapshot: { ...view.snapshot, longing: scene.longing ?? view.snapshot.longing },
    herLife: { activity: scene.activity ?? 'daydream', since: 1, until: 9e15, source: 'rule', lookUp: null }, ...(beside ? { beside: { since: 2 } } : {}) } as unknown as MoodView;
}
/** Keeping you company until `at`; from there her own thing, beside you or (`on` false) as she is otherwise. */
export function quietScript(model: QuietModel, on: boolean, scene: QuietScene = {}, at = 2, over: Partial<StandScript> = {}): StandScript {
  const calm = quietViewOf(model, false, { ...scene, activity: 'company' }), view = quietViewOf(model, on, scene);
  return { seconds: 30, pointer: () => ({ x: 0.1, y: 0.2 }), view: t => t < at ? calm : view, ...over };
}
