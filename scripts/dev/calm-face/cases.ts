// The page's made-up temperaments and her three states (docs/claude/2026-12-23-calm-face.md). No real card is here.
import { DEFAULT_MOOD_PARAMETERS, createMoodState, getMoodSnapshot, type MoodLabel } from '../../../shared/foundation/mood';
import { MOOD_PRESETS, heldMoodState, moodPresetValues } from '../../../shared/foundation/mood-presets';
import type { MoodView } from '../../../shared/mood/mood-runtime';
import { herView } from '../../../tests/helpers/mood-body-view';

export type Five = Record<'D' | 'O' | 'E' | 'N' | 'C', number>;
export const TEMPERAMENTS: readonly { id: string; name: string; baseline: Five }[] = [
  { id: 'sunny', name: '开朗', baseline: { D: 68, O: 62, E: 64, N: 56, C: 38 } },
  { id: 'cool', name: '冷淡', baseline: { D: 40, O: 34, E: 52, N: 40, C: 44 } },
  { id: 'gloomy', name: '忧郁', baseline: { D: 34, O: 46, E: 40, N: 42, C: 58 } },
  { id: 'nervous', name: '容易紧张', baseline: { D: 46, O: 50, E: 38, N: 64, C: 66 } },
];
/** The states of the developer's test moods ("测试：开心"), at the same distance from every card's own baseline. */
export const STATES = { calm: { name: '平静' }, happy: { name: '开心' }, sad: { name: '难过' } } satisfies Partial<Record<MoodLabel, { name: string }>>;

/** The view the host would send for this card in this state (the real label rule on a real mood state). `strength`: the card's expression intensity. */
export function stateView(baseline: Five, state: keyof typeof STATES, strength = 50): MoodView {
  const view = herView({ baseline }), parameters = structuredClone(DEFAULT_MOOD_PARAMETERS), preset = MOOD_PRESETS[state];
  Object.assign(parameters.baseline, baseline); parameters.intensity.expression = strength;
  const made = heldMoodState({ ...createMoodState(0, parameters), values: moodPresetValues(preset, parameters) }, preset, 0, `calm-face-${state}`);
  const snapshot = getMoodSnapshot(made, 0, parameters);
  if (snapshot.primary !== state) throw new Error(`${state}: the label rule says ${snapshot.primary}`);
  return { ...view, characterId: 'calm-face', parameters, snapshot };
}
