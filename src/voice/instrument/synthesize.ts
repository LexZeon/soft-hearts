/**
 * I-288: the instrument voice's one entry point. Text, an instrument and (optionally) her frozen mood tone in; sound data, its sample
 * rate and when each note sounds out. The same text, voice and tone always give the same samples (every random choice is seeded from
 * the text). Pure and local: no device, no network, no files.
 */
import { INSTRUMENT_VOICE_KNOBS } from '../../../shared/behaviors/instrument-voice/knobs';
import type { SpeechTone } from '../../../shared/voice/speech-mood-tone';
import { CELLO_STYLE, renderCelloBowSteps } from './cello';
import { compose } from './compose';
import { hash, removeDrift } from './dsp';
import { setLoudness } from './loudness';
import { moodShape } from './mood';
import { brightnessOf, melodyPlaySteps } from './melody/play';
import type { InstrumentPlayStyle, MelodyOptions } from './melody/types';
import { renderNote, TAIL_S } from './timbres';
import { PSEUDO_VOWELS, type Instrument, type InstrumentSpeech, type InstrumentVoice } from './types';

/** The rate the sound is made at; the player resamples it to whatever the output device runs at. */
export const INSTRUMENT_SAMPLE_RATE = 44100;

/** Where each instrument sits when nothing says otherwise: its middle pitch (Hz) and notes a second at a calm pace. */
export const INSTRUMENT_DEFAULTS: Readonly<Record<Instrument, Pick<InstrumentVoice, 'base' | 'speed'>>> = Object.freeze({
  square: { base: 523, speed: 10 },
  ocarina: { base: 587, speed: 8.5 },
  hum: { base: 300, speed: 7.5 },
  cello: { base: CELLO_STYLE.base, speed: CELLO_STYLE.speed },
});

export interface InstrumentOptions {
  instrument: Instrument;
  /** Semitones above or below the instrument's middle pitch (a character's own pitch, batch 2). Default 0. */
  pitchSemitones?: number;
  /** Her frozen mood tone for this reply (shared/voice/speech-mood-tone.ts); none is the calm middle. */
  tone?: SpeechTone | null;
  /** How many sounds the pieces before this one had, when a very long sentence is made in pieces (pieces.ts). */
  soundsBefore?: number;
  /** I-299: how the text is played. Absent or 'speech' is the way she has always spoken (the default, unchanged to the last sample); 'melody' writes a tune, 'letters' is one level blip per character (melody/). */
  playStyle?: InstrumentPlayStyle;
  /** I-299: her melody weights, where the sentence stands in the reply, the light harmony (melody style only). */
  melody?: MelodyOptions;
}

export function synthesizeInstrumentVoice(text: string, options: InstrumentOptions): InstrumentSpeech {
  const steps = instrumentVoiceSteps(text, options);
  for (;;) { const step = steps.next(); if (step.done) return step.value; }
}

/** The same making, pausing after every note and every pass, so a caller can give the window back in between (say-sentence.ts). */
export function* instrumentVoiceSteps(text: string, options: InstrumentOptions): Generator<void, InstrumentSpeech, void> {
  const sampleRate = INSTRUMENT_SAMPLE_RATE;
  const defaults = INSTRUMENT_DEFAULTS[options.instrument];
  const semitones = Number.isFinite(options.pitchSemitones) ? Math.max(-24, Math.min(24, options.pitchSemitones!)) : 0;
  const style = options.instrument === 'cello' ? CELLO_STYLE : undefined;
  const voice: InstrumentVoice = { instrument: options.instrument, base: (style?.base ?? defaults.base) * 2 ** (semitones / 12), speed: style?.speed ?? defaults.speed, ...(style ? { cello: style } : {}) };
  const shape = moodShape(options.tone);
  const before = options.soundsBefore ?? 0;
  if (options.playStyle === 'melody' || options.playStyle === 'letters') return yield* melodyPlaySteps(text.slice(0, INSTRUMENT_VOICE_KNOBS.maxChars), options.playStyle, voice, shape, brightnessOf(options.tone), options.melody ?? {}, before, sampleRate, options.tone?.say);
  const { notes, end, next } = compose(text.slice(0, INSTRUMENT_VOICE_KNOBS.maxChars), voice, shape, before);
  if (!notes.length) return { pcm: new Float32Array(0), sampleRate, notes: [], durationSec: 0, nextSec: 0 };
  const last = notes[notes.length - 1], rungOut = last.start + last.dur + TAIL_S; // the last note's release is never cut off
  const pcm = new Float32Array(Math.ceil(Math.max(end, rungOut) * sampleRate));
  for (let i = 0; i < notes.length; i++) {
    const note = notes[i];
    if (style && note.bow !== undefined) { // a cello bow is one sound over several syllables
      let j = i + 1;
      while (j < notes.length && notes[j].bow === note.bow) j++;
      yield* renderCelloBowSteps(pcm, notes.slice(i, j), style, hash(note.text, before + i), sampleRate);
      i = j - 1;
    } else renderNote(pcm, note, voice.instrument, hash(note.text, before + i), sampleRate);
    yield;
  }
  removeDrift(pcm, sampleRate);
  yield;
  setLoudness(pcm, sampleRate, INSTRUMENT_VOICE_KNOBS.loudnessDb, shape.gain, INSTRUMENT_VOICE_KNOBS.peakCeiling);
  return {
    pcm, sampleRate, durationSec: pcm.length / sampleRate, nextSec: Math.max(next, rungOut),
    notes: notes.map(note => ({ startSec: note.start, endSec: note.start + note.dur, freq: note.freq, vowel: PSEUDO_VOWELS[note.vowel % PSEUDO_VOWELS.length], text: note.text })),
  };
}
