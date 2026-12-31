/**
 * I-288: her mood as a continuous shape for the instrument voice. The input is the same frozen `SpeechTone` the system voice already
 * follows (shared/voice/speech-mood-tone.ts: rate and pitch, each in [-1, 1], one per reply), so nothing wobbles mid-reply and no new
 * mood plumbing exists. Mood read/write: reads the tone only; writes nothing.
 *
 * Each axis moves the numbers between a "low" end (-1), the calm middle (0) and a "high" end (+1). The ends are the old five-step table
 * of the first samples (sad, calm, happy) read off the same way:
 *   rate  -> speed, the length of pauses, how connected the notes are (断连);
 *   pitch -> the key she sits in, the width of her range, how far a phrase falls at its end;
 *   both together ("energy") -> how big the leaps are, how loud.
 */
import type { SpeechTone } from '../../../shared/voice/speech-mood-tone';

export interface MoodShape {
  /** Semitones added to every note. */
  shift: number;
  /** Multiplies how many notes a second. */
  speed: number;
  /** Multiplies the width of the pentatonic range. */
  range: number;
  /** Multiplies loudness (after the voice's own loudness is set). */
  gain: number;
  /** Multiplies how long each note is held of its slot: above 1 runs together, below 1 is detached. */
  legato: number;
  /** Multiplies the size of the steps between notes. */
  leap: number;
  /** Semitones a phrase falls from start to end. */
  fall: number;
  /** Multiplies the length of pauses. */
  pause: number;
}

const unit = (value: unknown): number => typeof value === 'number' && Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
/** Along low (x = -1) .. mid (x = 0) .. high (x = +1). */
const along = (x: number, low: number, mid: number, high: number): number => x >= 0 ? mid + (high - mid) * x : mid + (low - mid) * -x;

export const NEUTRAL_MOOD_SHAPE: MoodShape = Object.freeze(moodShape(null));

export function moodShape(tone: SpeechTone | null | undefined): MoodShape {
  const r = unit(tone?.rate), p = unit(tone?.pitch), e = (r + p) / 2;
  return {
    shift: along(p, -3, 0, 2),
    speed: along(r, 0.8, 1, 1.12),
    range: along(p, 0.7, 1, 1.25),
    gain: along(e, 0.8, 1, 1.1),
    legato: along(r, 1.2, 1, 0.9),
    leap: along(e, 0.7, 1, 1.6),
    fall: along(p, 4.5, 1.8, 0.6),
    pause: along(r, 1.35, 1, 0.85),
  };
}
