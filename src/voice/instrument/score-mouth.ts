/**
 * I-288 (docs/claude/2026-12-11-i288-score-mouth.md): her mouth in her instrument voice follows the score, not a guess from the sound. The
 * composer already chose a vowel for every note; a square wave or an ocarina carries none that could be heard back (Codex T-680: the vowel
 * reader, right for a human voice, named 4 and 3 of 11 notes). Here the notes become the same numbers the reader would have given, one frame
 * per 10 ms, and go the same way (speech-face cue 'vowels'); every voice with notes gets them, whatever the model's mouth can do with them
 * (src/unbound/mouth.ts: five shapes, one, or none).
 *
 *  - a note shows its vowel from its attack; where two notes overlap (a legato hum, an ocarina) the later attack has the mouth;
 *  - between notes, in a rest and after the last note the lips are shut (no vowel, closed).
 * Numbers only, never the text. Pure.
 */
import { VOWEL_STRIDE, type SpeechFaceCue } from '../../../shared/voice/speech-face-cue';
import { readyVowelCues, type ReadyVowels } from '../face-timeline/ready-vowels';
import { rmsLevels } from '../speech-face/timing';
import { PSEUDO_VOWELS, type InstrumentSpeech } from './types';

/**
 * One frame per this many ms. Finer than the reader's 20: the shortest note slot (a happy square wave) is 78 ms and the mouth merges a vowel
 * held under 70 ms into its neighbour (src/unbound/voice-mouth/knobs.ts holdMinS); at 20 ms such a note counts as 60 and would be lost.
 */
export const SCORE_FRAME_MS = 10;
const CLOSED = 5, CONFIDENCE = 6;

/** The score of one sound as vowel frames, from its first sample to its last. */
export function scoreVowels(speech: Pick<InstrumentSpeech, 'notes' | 'durationSec'>): ReadyVowels {
  const { notes } = speech, count = Math.max(0, Math.ceil(speech.durationSec * 1000 / SCORE_FRAME_MS - 1e-9));
  const frames = new Array<number>(count * VOWEL_STRIDE).fill(0);
  let current = -1;
  for (let i = 0; i < count; i++) {
    const at = (i + 0.5) * SCORE_FRAME_MS / 1000, base = i * VOWEL_STRIDE;
    while (current + 1 < notes.length && notes[current + 1].startSec <= at) current++; // the later attack has the mouth
    const note = notes[current];
    frames[base + (note && at < note.endSec ? PSEUDO_VOWELS.indexOf(note.vowel) : CLOSED)] = 1;
    frames[base + CONFIDENCE] = 1;
  }
  return { stepMs: SCORE_FRAME_MS, frames };
}

/** The loudness step of a short sound (ms), the player's own (EmotionalVoice LEVEL_STEP_MS). */
const LEVEL_STEP_MS = 40;
/** Levels under this share of the loudest are the silence after the last note: not sent, so a short sound gives the mouth back when it is over. */
const TAIL_SHARE = 0.02;

/**
 * A short sound played on its own, not through the player (a call's "嗯", a feeding cue): its loudness for her mouth only, and its score, for
 * a sound whose first sample is heard `aheadMs` from now.
 */
export function shortSoundCues(key: string, sound: { pcm: Float32Array; sampleRate: number; vowels: ReadyVowels }, aheadMs: number): SpeechFaceCue[] {
  const levels = rmsLevels(sound.pcm, sound.sampleRate * LEVEL_STEP_MS / 1000), floor = Math.max(0, ...levels) * TAIL_SHARE;
  while (levels.length && !(levels[levels.length - 1] > floor)) levels.pop();
  if (!levels.length) return [];
  return [{ kind: 'levels', key, aheadMs, stepMs: LEVEL_STEP_MS, levels, mouthOnly: true }, ...readyVowelCues(key, aheadMs, sound.vowels)];
}
