// I-288 batch 2 (docs/claude/2026-12-11-i288-batch2-provider-migration.md): which instrument and pitch a character speaks with. Pure; the one
// resolver (./character-voice-resolver.ts) puts the answer on every voice plan, so the window's instrument voice and any fallback read it there.
//
// The rules:
// - The instrument: her card's when it names one; otherwise the 8-bit square. It is never guessed from her 声音描述.
// - The pitch: her card's when it has one; otherwise read from her 声音描述 and card with the same reading the system voice uses to pick a
//   voice (./voice-traits.ts voiceTraits: gender, age, timbre words). No word table of its own ("不要写死程序识别字"): a description that
//   reading cannot place stays at the instrument's middle (0).
import { INSTRUMENT_VOICE_KNOBS } from '../behaviors/instrument-voice/knobs';
import type { CharacterVoice } from '../foundation/character-voice';
import { DEFAULT_INSTRUMENT, INSTRUMENT_PITCH_LIMIT, type InstrumentName } from '../foundation/instrument-voice';
import type { VoiceTraits } from './voice-traits';

type PitchKnobs = typeof INSTRUMENT_VOICE_KNOBS.pitch;

/** Semitones for these traits: her gender's start, then her age, then the timbre words that move a voice up or down; within an octave. */
export function instrumentPitchFor(traits: Pick<VoiceTraits, 'gender' | 'age' | 'timbre'>, knobs: PitchKnobs = INSTRUMENT_VOICE_KNOBS.pitch): number {
  let pitch = traits.gender === 'male' ? knobs.male : knobs.female;
  if (traits.age === 'child') pitch += knobs.child;
  else if (traits.age === 'young') pitch += knobs.young;
  else if (traits.age === 'mature') pitch += knobs.mature;
  if (traits.timbre.includes('deep')) pitch += knobs.deep;
  if (traits.timbre.includes('bright')) pitch += knobs.bright;
  return Math.round(Math.max(-INSTRUMENT_PITCH_LIMIT, Math.min(INSTRUMENT_PITCH_LIMIT, pitch)));
}

/** Her instrument and pitch: what her card says, else the square and the pitch her traits give. */
export function instrumentVoiceOf(voice: Pick<CharacterVoice, 'instrument' | 'instrumentPitch'> | undefined, traits: Pick<VoiceTraits, 'gender' | 'age' | 'timbre'>): { instrument: InstrumentName; pitch: number } {
  return { instrument: voice?.instrument ?? DEFAULT_INSTRUMENT, pitch: voice?.instrumentPitch ?? instrumentPitchFor(traits) };
}
