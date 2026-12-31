/** I-299: what the melodic and per-character play styles are given (see ../README.md, "旋律与逐字"). */
import type { MelodyClassId } from '../../../../shared/behaviors/instrument-melody/knobs';
import type { MelodyPhraseEnd } from './phrases';

/** How a text is played. `speech` is what she did before I-299 and stays the default; `melody` writes a tune; `letters` is one short level sound per character. */
export type InstrumentPlayStyle = 'speech' | 'melody' | 'letters';
export const INSTRUMENT_PLAY_STYLES: readonly InstrumentPlayStyle[] = Object.freeze(['speech', 'melody', 'letters'] as const);

/** Her melody weights: her class (shared/voice/instrument-melody-class.ts reads it from her card) and a seed her motif is made from (her character id). */
export interface MelodyProfile { classId: MelodyClassId; seed: string }
export const NEUTRAL_MELODY_PROFILE: MelodyProfile = Object.freeze({ classId: 'neutral', seed: '' });

/** Where a sentence stands in the reply it belongs to, so the sentences answer each other and only the last one closes fully. Absent: it is the only one. */
export interface MelodyContext {
  /** Which sentence of the reply this is (0 for the first). */
  index?: number;
  /** How many sentences the reply has (when known). */
  count?: number;
  /** How the sentence before it ended (a question is answered). */
  previousEnd?: MelodyPhraseEnd;
}

export interface MelodyOptions {
  profile?: MelodyProfile;
  context?: MelodyContext;
  /** A very light second voice under the long notes (audition only). */
  harmony?: boolean;
}
