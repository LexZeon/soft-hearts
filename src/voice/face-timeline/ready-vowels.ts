/**
 * I-288 (docs/claude/2026-12-11-i288-score-mouth.md): a sound whose vowels are already known when it is made (her instrument voice: the score
 * says which vowel each note is). They ride with the sound through the player's queue (StreamingVoicePlayer.acceptSamples), so they get the
 * start the player really gave it and a sound that was dropped takes them along; the sender uses them in place of the vowel reader's guess.
 * The cloud voices and the system voice never carry any: they are read as before. Numbers only.
 */
import { VOWEL_STRIDE } from '../../../shared/voice/speech-face-cue';
import type { TimedCue } from './timeline';

/** One frame of VOWEL_STRIDE numbers (a i u e o closed confidence, 0..1) per `stepMs`, the first at the sound's first sample. */
export interface ReadyVowels { stepMs: number; frames: number[] }

/** How much sound one cue covers at most (ms): short runs go out as the sound nears, and stay far under the checker's 600 frames. */
const RUN_MS = 2_000;

/** The frames as cues for segment `key`, whose first sample is heard `aheadMs` from now. */
export function readyVowelCues(key: string, aheadMs: number, ready: ReadyVowels): TimedCue[] {
  const { stepMs, frames } = ready, count = Math.floor(frames.length / VOWEL_STRIDE);
  if (!(stepMs > 0) || !Number.isFinite(aheadMs)) return [];
  const run = Math.max(1, Math.floor(RUN_MS / stepMs)), cues: TimedCue[] = [];
  for (let from = 0; from < count; from += run) {
    cues.push({ kind: 'vowels', key, aheadMs: aheadMs + from * stepMs, stepMs, frames: frames.slice(from * VOWEL_STRIDE, Math.min(count, from + run) * VOWEL_STRIDE) });
  }
  return cues;
}
