/** Her mood view while she misses you, and while she is hurt, on a bundled character's own card, through the real mood rules. */
import { createMoodState, getMoodSnapshot, type MoodParameters, type MoodState } from '../../shared/foundation/mood';
import { setHurtFeelings } from '../../shared/foundation/mood-hurt';
import { createFatigue, fatigueSnapshot } from '../../shared/mood/fatigue';
import type { MoodView } from '../../shared/mood/mood-runtime';
import { cardOf, type HurtModel } from '../../scripts/dev/i263-hurt/scenes';
import { hurtState } from './hurt-scene';
import type { Five } from './mood-body-view';

const view = (parameters: MoodParameters, state: MoodState, now: number): MoodView => ({ characterId: 'longing-near', token: 'longing-near', revision: 1, developerMode: false, expressions: true,
  parameters, gesture: null, snapshot: getMoodSnapshot(state, now, parameters),
  fatigue: { ...fatigueSnapshot(createFatigue({ monotonicMs: 0, localMinute: 900 }, { A: 0.2, F: 0.2, phase: 'awake' })), sleepEntryReady: true } }) as MoodView;

/** `up`: points above (or under) this card's own baseline. */
export function missing(model: HurtModel, her: { M: number; B?: number; up?: Five }): MoodView {
  const p = cardOf(model), state = createMoodState(0, p);
  for (const [key, by] of Object.entries(her.up ?? {}) as [keyof typeof state.values, number][]) state.values[key] = Math.min(100, Math.max(0, p.baseline[key] + by));
  state.longing = her.M; state.boredom = her.B ?? 0;
  return view(p, state, 0);
}
/** `evidence`: the card's own evidence.level instead (how strongly its label rules read her numbers). */
export function hurting(model: HurtModel, kind: 'cross' | 'sad', M = 0, B = 0, evidence?: number): MoodView {
  const card = cardOf(model), p = evidence === undefined ? card : { ...card, evidence: { ...card.evidence, level: evidence } }, { state, now } = hurtState({ on: true, kind, parameters: p });
  state.longing = M; state.boredom = B;
  setHurtFeelings(true);
  try { return view(p, state, now + 40_000); } finally { setHurtFeelings(false); }
}
