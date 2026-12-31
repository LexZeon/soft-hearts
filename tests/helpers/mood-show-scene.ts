// Her mood view in each of the photo booth's states (scripts/dev/mood-see/states.ts), on a bundled character's own card: the real engine's
// snapshot with the state's numbers in it. For tests/mood-show*.test.ts and the headless pictures (scripts/dev/mood-see/still.mjs). Pure.
import { createMoodState, getMoodSnapshot, type MoodParameters, type MoodValues } from '../../shared/foundation/mood';
import { moodPresetValues } from '../../shared/foundation/mood-presets';
import { createFatigue, fatigueSnapshot, type FatiguePhase } from '../../shared/mood/fatigue';
import type { MoodView } from '../../shared/mood';
import { hurtView } from './hurt-scene';

export interface MoodSceneNumbers { levels?: Partial<MoodValues>; B?: number; M?: number; A?: number; phase?: FatiguePhase; primary?: string; companion?: string; context?: string }
/** What the booth's test commands and saved moods come to (levels: 50 = this card's baseline). */
export const SCENES = Object.freeze({
  calm: {}, happy: { levels: { D: 70, E: 60, O: 55, C: 40 }, primary: 'happy', context: 'positive' }, sad: { levels: { D: 35, O: 45, E: 40 }, M: 70, primary: 'sad' },
  'upset-plain': { levels: { C: 70, N: 70, D: 30, O: 40, E: 35 }, primary: 'upset', context: 'offense' }, longing: { levels: { O: 60, E: 45, D: 45 }, M: 45 },
  sleepy: { A: 0.64 }, bored: { B: 90 }, shy: { levels: { O: 64, N: 70, C: 63, D: 57 } },
} satisfies Record<string, MoodSceneNumbers>);
export type SceneName = keyof typeof SCENES | 'upset';

export function sceneView(parameters: MoodParameters, scene: SceneName | MoodSceneNumbers, characterId = 'mood-show-test'): MoodView {
  if (scene === 'upset') return hurtView({ on: true, kind: 'cross', parameters, characterId });
  const n: MoodSceneNumbers = typeof scene === 'string' ? SCENES[scene] : scene, now = 1_000_000_100_000;
  const state = { ...createMoodState(now, parameters), values: moodPresetValues({ levels: n.levels ?? {} } as never, parameters) }, snapshot = getMoodSnapshot(state, now, parameters);
  return { characterId, token: 'mood-token', revision: 1, developerMode: false, expressions: true, parameters, gesture: null,
    snapshot: { ...snapshot, ...(n.primary ? { primary: n.primary, context: n.context ?? snapshot.context } : {}), ...(n.companion ? { companion: n.companion } : {}), boredom: n.B ?? 0, longing: n.M ?? 0, cue: null, phase: 'idle', blush: null },
    fatigue: { ...fatigueSnapshot(createFatigue({ monotonicMs: 0, localMinute: 900 }, { A: n.A ?? 0.24, F: n.A ?? 0.22, phase: n.phase ?? ((n.A ?? 0) >= 0.6 ? 'drowsy' : 'awake') })), sleepEntryReady: false } } as unknown as MoodView;
}
