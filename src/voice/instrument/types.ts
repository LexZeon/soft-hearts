/** I-288: the shapes of her instrument voice (see README.md in this folder). Pure data; nothing here touches the audio device. */

import type { CelloStyle } from './cello';
import { INSTRUMENT_NAMES, isInstrumentName, type InstrumentName } from '../../../shared/foundation/instrument-voice';

// Batch 2: the names live in the foundation (her card stores one); the synthesizer reads the same list.
export type Instrument = InstrumentName;
export const INSTRUMENTS: readonly Instrument[] = INSTRUMENT_NAMES;
export const isInstrument = (value: unknown): value is Instrument => isInstrumentName(value);

/** The pseudo-vowel a note is coloured with (the hum's mouth shape follows it; the other two carry it only as data). */
export type PseudoVowel = 'a' | 'i' | 'u' | 'e' | 'o';
export const PSEUDO_VOWELS: readonly PseudoVowel[] = Object.freeze(['a', 'i', 'u', 'e', 'o'] as const);

/** One voice: which instrument, its middle pitch (Hz) and how many notes a second it says at a calm pace. */
export interface InstrumentVoice { instrument: Instrument; base: number; speed: number; /** The cello's way of playing (cello.ts); only read when the instrument is the cello. */ cello?: CelloStyle }

/** A note as composed, times in seconds from the start of the sound. `endFreq` is where its pitch glides to. */
export interface ComposedNote {
  start: number; dur: number; freq: number; endFreq: number; gain: number; vowel: number; text: string;
  /** The next note of the same phrase starts here (seconds after `start`): this note is choked a little before it. */
  cut?: number;
  /** The cello only: notes with the same number are one bow, one continuous sound (cello.ts). */
  bow?: number;
  /** I-299 (melody and letters styles only; melody/): the scale degree this note was written as, the pitch it glides from when it is joined to the note before it, a quick pickup note before it (Hz), and whether it is a stressed one. */
  degree?: number; fromFreq?: number; grace?: number; accent?: boolean;
  /** Her mood's way of saying it (saying.ts), melody and letters styles only: seconds the attack is slowed by, semitones it slides while it sounds, how fast it dies away on its own, and the square's low-pass (Hz). */
  attack?: number; slide?: number; fall?: number; dark?: number;
}

/** A note as the player and her mouth see it. */
export interface SpokenNote { startSec: number; endSec: number; freq: number; vowel: PseudoVowel; text: string }

/** What a line of text becomes: sound data for the player, plus when each note sounds. */
export interface InstrumentSpeech {
  pcm: Float32Array;
  sampleRate: number;
  notes: SpokenNote[];
  /** Seconds of sound: it ends where the next sentence belongs (the pause of its closing mark included, nothing more). */
  durationSec: number;
  /** Where a piece that goes on from this one (a very long sentence, pieces.ts) starts: the last note has rung out by then. */
  nextSec: number;
}
