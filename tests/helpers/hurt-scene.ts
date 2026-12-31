// I-263: her mood view through the real mood engine after a made-up hurt, on a bundled character's own card (no model call, no profile).
// Shared by tests/hurt-look.test.ts, the loop's numbers and the pictures (scripts/dev/i263-hurt/). Pure: no node, no DOM.
import { advanceMood, applyMoodEvent, createMoodState, DEFAULT_MOOD_PARAMETERS, getMoodSnapshot, type MoodParameters, type MoodState, type MoodValues } from '../../shared/foundation/mood';
import { setHurtFeelings } from '../../shared/foundation/mood-hurt';
import { createFatigue, fatigueSnapshot } from '../../shared/mood/fatigue';
import type { MoodView } from '../../shared/mood';

export interface HurtScene {
  /** The switch (SOFT_HEARTS_HURT=1); false: today's behaviour. */
  on: boolean;
  kind?: 'cross' | 'sad' | 'none';
  /** How she was before the line: her numbers relative to this card's baseline (points). */
  before?: Partial<MoodValues>;
  /** Coaxed after it: a kind line and / or a pat. */
  coaxed?: readonly ('warm' | 'pat')[];
  /** Seconds after the last event. */
  later?: number;
  /** Her sleep pressure 0–1 (absent: rested). */
  tired?: number;
  parameters?: MoodParameters; characterId?: string;
  /** Wall clock (ms) of the last event (absent: a fixed day). */
  endsAt?: number;
}
const S = 1_000;

/** Her mood state right after it, and when that is. */
export function hurtState(scene: HurtScene): { state: MoodState; now: number } {
  const p = scene.parameters ?? DEFAULT_MOOD_PARAMETERS;
  setHurtFeelings(scene.on);
  try {
    const T0 = (scene.endsAt ?? 1_000_000_100_000) - 100 * S - 32 * S * (scene.coaxed ?? []).length;
    let state = createMoodState(T0, p), now = T0 + 60 * S;
    for (const [c, off] of Object.entries(scene.before ?? {}) as [keyof MoodValues, number][]) state.values[c] = Math.min(100, Math.max(0, p.baseline[c] + off));
    state.updatedAt = now;
    if ((scene.kind ?? 'cross') !== 'none') {
      const cross = scene.kind !== 'sad';
      state = applyMoodEvent(state, { type: 'chat', id: 'm1', reason: '收到用户聊天' }, now, p); now += 2 * S;
      state = applyMoodEvent(state, { type: 'appraisal', id: 'a1', responseTo: 'm1', context: cross ? 'offense' : 'disappointment', reason: cross ? '用户嫌她烦' : '说好的事没来',
        delta: cross ? { D: -6, O: -6, E: -6, N: 6, C: 6 } : { D: -6, O: -4, E: -2, C: 3 } }, now, p);
    }
    for (const [i, how] of (scene.coaxed ?? []).entries()) {
      now += 30 * S;
      if (how === 'pat') { state = applyMoodEvent(state, { type: 'rua', id: `p${i}`, effectiveMs: p.interaction.ruaDoseMs }, now, p); continue; }
      state = applyMoodEvent(state, { type: 'chat', id: `c${i}`, reason: '收到用户聊天' }, now, p); now += 2 * S;
      state = applyMoodEvent(state, { type: 'appraisal', id: `ca${i}`, responseTo: `c${i}`, context: 'support', reason: '用户在哄她', delta: { D: 2, O: 2, E: 2, C: -2 } }, now, p);
    }
    return { state, now };
  } finally { setHurtFeelings(false); }
}

export function hurtView(scene: HurtScene): MoodView {
  const p = scene.parameters ?? DEFAULT_MOOD_PARAMETERS, made = hurtState(scene), now = made.now + (scene.later ?? 10) * S;
  setHurtFeelings(scene.on);
  try {
    const snapshot = getMoodSnapshot(advanceMood(made.state, now, { online: true }, p), now, p);
    return { characterId: scene.characterId ?? 'hurt-test', token: 'hurt-token', revision: 1, developerMode: false, expressions: true, parameters: p, gesture: null,
      snapshot: { ...snapshot, cue: null, phase: 'idle', blush: null },
      ...(scene.tired === undefined ? {} : { fatigue: { ...fatigueSnapshot(createFatigue({ monotonicMs: 0, localMinute: 900 }, { A: scene.tired, F: 0.3 })), sleepEntryReady: false } }) } as unknown as MoodView;
  } finally { setHurtFeelings(false); }
}
