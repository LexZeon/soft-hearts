/**
 * How long she waits before she goes on, once what you said turned out to be only "嗯" (I-250 step 1). Pure.
 *
 * Mood read/write table (docs/claude/2026-12-23-call-overhaul.md):
 *   reads  N and D above her own baseline: she picks it up sooner (she was in the middle of telling you something);
 *          C above her baseline: later (did she cut you off?); A from sleepy: later;
 *          the baseline N itself, her nature: a lively character is quicker than a quiet one at the same mood.
 *   writes the 'call-nod' moment when you hum along (electron/voice/voice-call/mood-events.ts), nothing here.
 * An unknown mood gives the plain beat.
 */
import type { CallFillerMood } from '../voice-call/choose';
import { CALL_LISTEN_KNOBS, type CallListenKnobs } from './knobs';

const finite = (value: unknown, fallback: number) => typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** How much quiet ends what the user says while she holds still: a short sound ("嗯") soon, a sentence as always (`usual`). */
export function shortSoundEndMs(voicedMs: number, usual: number, knobs: CallListenKnobs['hold'] = CALL_LISTEN_KNOBS.hold): number {
  return voicedMs <= knobs.shortMs ? Math.min(usual, knobs.endMs) : usual;
}

/** How far a channel is above her baseline, 0-1. */
function above(mood: CallFillerMood, channel: 'D' | 'N' | 'C'): number {
  const base = clamp(finite(mood.baseline?.[channel], 50), 0, 99), now = clamp(finite(mood.values?.[channel], base), 0, 100);
  return Math.max(0, (now - base) / (100 - base));
}

export function takeUpMs(mood: CallFillerMood | null | undefined, knobs: CallListenKnobs['takeUp'] = CALL_LISTEN_KNOBS.takeUp): number {
  if (!mood) return knobs.beatMs;
  const eager = clamp(above(mood, 'N') + above(mood, 'D'), 0, 1), unsure = clamp(above(mood, 'C') * 2, 0, 1), sleepy = clamp((finite(mood.A, 0) - 0.4) / 0.4, 0, 1);
  const nature = clamp((finite(mood.baseline?.N, 50) - 50) / 50, -1, 1);
  const ms = knobs.beatMs * (1 - knobs.nature * nature) * (1 - knobs.eager * eager + knobs.unsure * unsure + knobs.sleepy * sleepy);
  return Math.round(clamp(ms, knobs.minMs, knobs.maxMs) / 20) * 20; // steps, so a mood drifting by a hair is not a new message to the window
}
