// I-288 batch 2 (docs/claude/2026-12-11-i288-batch2-provider-migration.md): the names a character's instrument voice can take, kept on her
// card beside her other voice choices (shared/foundation/character-voice.ts). Foundation: pure data, imports nothing, so the card, the
// resolver (shared/voice/character-voice-resolver.ts) and the synthesizer (src/voice/instrument/) all read the same list.

/** The instruments: the three the user listened to (8-bit square, hum, ocarina) and the bowed cello (I-296, 2026-12-14). */
export type InstrumentName = 'square' | 'hum' | 'ocarina' | 'cello';
export const INSTRUMENT_NAMES: readonly InstrumentName[] = Object.freeze(['square', 'hum', 'ocarina', 'cello'] as const);
/** A card without an instrument of its own speaks in the 8-bit square. */
export const DEFAULT_INSTRUMENT: InstrumentName = 'square';
/** Her own pitch is whole semitones above or below the instrument's middle; at most an octave either way. */
export const INSTRUMENT_PITCH_LIMIT = 12;

export const isInstrumentName = (value: unknown): value is InstrumentName => typeof value === 'string' && (INSTRUMENT_NAMES as readonly string[]).includes(value);

/** A stored or imported pitch made safe: a finite number rounded to whole semitones within the limit; anything else is none. */
export function cleanInstrumentPitch(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const pitch = Math.round(Math.max(-INSTRUMENT_PITCH_LIMIT, Math.min(INSTRUMENT_PITCH_LIMIT, value)));
  return Object.is(pitch, -0) ? 0 : pitch;
}

/**
 * I-299: how her instrument voice plays, a choice in the settings
 * (voice.instrumentStyle). `letters` is the default for everyone (no stored choice = letters): one short level blip per character; `melody` writes a tune; `harmony` is that tune with a light second voice
 * under the long notes; `legacy` is the way she spoke before I-299, sample for sample.
 */
export type InstrumentPlayChoice = 'melody' | 'harmony' | 'letters' | 'legacy';
export const INSTRUMENT_PLAY_CHOICES: readonly InstrumentPlayChoice[] = Object.freeze(['melody', 'harmony', 'letters', 'legacy'] as const);
export const DEFAULT_INSTRUMENT_PLAY: InstrumentPlayChoice = 'letters';
/** A stored, imported or typed choice made safe: anything that is not one of the four is the default (letters). */
export function cleanInstrumentPlay(value: unknown): InstrumentPlayChoice {
  return typeof value === 'string' && (INSTRUMENT_PLAY_CHOICES as readonly string[]).includes(value) ? value as InstrumentPlayChoice : DEFAULT_INSTRUMENT_PLAY;
}
