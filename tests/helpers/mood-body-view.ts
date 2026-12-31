/**
 * I-306 package 2: a mood view as the app's host sends it (the real snapshot of a real mood state: the five against the card's baseline,
 * boredom and longing where the view keeps them, sleep pressure in its own side car). Never A, B or M inside `values`: a test that puts them
 * there passes while the app shows nothing.
 */
import { DEFAULT_MOOD_PARAMETERS, createMoodState, getMoodSnapshot } from '../../shared/foundation/mood';
import { createFatigue, fatigueSnapshot } from '../../shared/mood/fatigue';
import type { MoodView } from '../../shared/mood/mood-runtime';

export type Five = Partial<Record<'D' | 'O' | 'E' | 'N' | 'C', number>>;
export interface Her { values?: Five; baseline?: Five; B?: number; M?: number; A?: number; context?: 'positive' }

export function herView(her: Her = {}): MoodView {
  const parameters = structuredClone(DEFAULT_MOOD_PARAMETERS);
  Object.assign(parameters.baseline, her.baseline);
  const state = createMoodState(0, parameters);
  state.values = { ...parameters.baseline, ...her.values };
  state.boredom = her.B ?? 0; state.longing = her.M ?? 0;
  const snapshot = getMoodSnapshot(state, 0, parameters);
  return { characterId: 'mood-body', token: 'mood-body', revision: 1, developerMode: false, expressions: true, parameters, gesture: null, snapshot,
    fatigue: { ...fatigueSnapshot(createFatigue({ monotonicMs: 0, localMinute: 900 }, { A: her.A ?? 0.2, F: 0.2, phase: 'awake' })), sleepEntryReady: true } } as MoodView;
}

/** The states of the compare rows: baseline, close, happy, low, tense, sleepy, longing. */
export const SEVEN = Object.freeze({
  baseline: {}, close: { values: { O: 85, E: 70 } }, happy: { values: { D: 82, E: 72, N: 68 }, context: 'positive' }, low: { values: { D: 20, E: 25 } },
  tense: { values: { C: 85, N: 72 } }, sleepy: { A: 0.85 }, longing: { M: 85 },
} satisfies Record<string, Her>);
export type SevenId = keyof typeof SEVEN;
