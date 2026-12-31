// I-288: her own instrument voice. See README.md in this folder.
export { INSTRUMENT_DEFAULTS, INSTRUMENT_SAMPLE_RATE, synthesizeInstrumentVoice } from './synthesize';
export type { InstrumentOptions } from './synthesize';
export { moodShape, NEUTRAL_MOOD_SHAPE } from './mood';
export type { MoodShape } from './mood';
export { measureLoudness } from './loudness';
export { soundCount, tokenize } from './tokenize';
export { INSTRUMENTS, isInstrument, PSEUDO_VOWELS } from './types';
export type { Instrument, InstrumentSpeech, PseudoVowel, SpokenNote } from './types';
export { INSTRUMENT_TEST_LINE, InstrumentTestVoice } from './test-play';
export type { InstrumentTestPorts } from './test-play';
// I-288 batch 2: her instrument voice reads replies (VoiceOutput), feeding cues, and the line that puts the system voice back.
export { instrumentSentence, instrumentSpecOf, isInstrumentRequest } from './reply-voice';
export type { InstrumentSound, InstrumentVoiceSpec } from './reply-voice';
export { scoreVowels, shortSoundCues } from './score-mouth'; // her mouth follows the score
export { InstrumentMigrationRow } from './migration-row';
export type { InstrumentMigrationRowPorts } from './migration-row';
