/**
 * Her pace in a call: how soon she takes her turn, from her mood now read against this character's own baseline (the card's). Pure.
 * At the baseline, or with an unknown mood, there is no pace at all (null) and every number is the one in ./knobs.ts.
 *
 * Mood read/write table (memory: mood is hormones + mood values):
 *   reads  N (arousal) and D (pleasure) above her baseline: she takes her turn sooner;
 *          A (adenosine, sleepiness 0-1) from `sleepyFrom`: later;
 *          C (stress) above her baseline: a small breath before the first sentence of her reply (one a turn: her short sound has none of its own).
 *   writes nothing here; what a call writes back is electron/voice/voice-call/mood-events.ts.
 *
 * What it touches: the quiet that ends the user's turn (endpointSilenceMs, turn.pauseMs, turn.capMs), her short sound (filler.delayMs), when she
 * begins to think at a pause (early.quietMs), and the breath. The waits are paced here and nowhere else (`pacedCallKnobs`; the window waits by them,
 * the host picks her short sound with them); only the breath is waited by the host (VoiceCallHost.breath). Whether the user has finished is still judged by the same model and the same
 * threshold: her mood never makes her talk over them.
 */
import type { CallFillerMood } from './choose';
import { VOICE_CALL_KNOBS, type VoiceCallKnobs } from './knobs';

export interface CallPace {
  /** Every wait of hers but her short sound's times this (1: as in the knobs). */
  readonly wait: number;
  /** Of that, the part that is not sleepiness, for her short sound (filler.delayMs): it has its own lateness for that (filler.sleepyExtraMs, added whole by ./choose.ts). */
  readonly awake: number;
  /** The breath before her reply (ms). */
  readonly breathMs: number;
}

const finite = (value: unknown, fallback: number) => typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** How far a channel is above her baseline, 0-1 (at or below it: 0). */
function above(mood: CallFillerMood, channel: 'D' | 'N' | 'C'): number {
  const base = clamp(finite(mood.baseline?.[channel], 50), 0, 99), now = clamp(finite(mood.values?.[channel], base), 0, 100);
  if (now <= finite(mood.baseline?.[channel], 50)) return 0; // her own baseline, also one of 100 (base stops at 99 to divide by)
  return Math.max(0, (now - base) / (100 - base));
}
/** Steps the windows are told in, so a mood drifting by a hair is not a new message. */
const step = (value: number, size: number) => Math.round(value / size) * size;

export function callPace(mood: CallFillerMood | null | undefined, knobs: VoiceCallKnobs = VOICE_CALL_KNOBS): CallPace | null {
  if (!mood) return null;
  const p = knobs.pace, eager = clamp((above(mood, 'N') + above(mood, 'D')) / 2 * p.gain, 0, 1), tense = clamp(above(mood, 'C') * p.gain, 0, 1);
  const sleepy = clamp((clamp(finite(mood.A, 0), 0, 1) - p.sleepyFrom) / (1 - p.sleepyFrom), 0, 1);
  const awake = Number((1 - step(p.quicker * eager, 0.01)).toFixed(2)), wait = Number(clamp(awake + step(p.slower * sleepy, 0.01), 1 - p.quicker, 1 + p.slower).toFixed(2));
  const breathMs = step(p.breathMs * tense, 10);
  return wait === 1 && awake === 1 && breathMs === 0 ? null : { wait, awake, breathMs };
}

/** The call's knobs at her pace (`knobs` itself when there is none). */
export function pacedCallKnobs(knobs: VoiceCallKnobs, pace: CallPace | null | undefined): VoiceCallKnobs {
  if (!pace || !(pace.wait > 0)) return knobs;
  const wait = (ms: number) => Math.round(ms * pace.wait);
  return { ...knobs, endpointSilenceMs: wait(knobs.endpointSilenceMs), turn: { ...knobs.turn, pauseMs: wait(knobs.turn.pauseMs), capMs: wait(knobs.turn.capMs) },
    filler: { ...knobs.filler, delayMs: Math.round(knobs.filler.delayMs * pace.awake) }, early: { ...knobs.early, quietMs: wait(knobs.early.quietMs) } };
}
