/**
 * I-299: the melodic and per-character play styles, start to finish: compose (engine.ts or letters.ts), play the notes (voices.ts, cello.ts),
 * a little room (reverb.ts), no drift, loudness. Returns the same `InstrumentSpeech` as the older style, so the player, her mouth
 * (score-mouth.ts: one spoken note per sound, whatever the sound of the instrument does with it) and the tests read it the same way.
 * One difference, on purpose: the sound ends where the room has rung out (at most 0.16 s after the last note's release), if that is later than where the pause would end.
 * Reached only through `InstrumentOptions.playStyle`; the default is still the older style, to the last sample.
 */
import { INSTRUMENT_SAYING_KNOBS } from '../../../../shared/behaviors/instrument-mood/knobs';
import { INSTRUMENT_MELODY_KNOBS } from '../../../../shared/behaviors/instrument-melody/knobs';
import type { SpeechSay, SpeechTone } from '../../../../shared/voice/speech-mood-tone';
import { hash, removeDrift, smooth } from '../dsp';
import { fitPeak, measureLoudness, setLoudness } from '../loudness';
import type { MoodShape } from '../mood';
import { INSTRUMENT_VOICE_KNOBS } from '../../../../shared/behaviors/instrument-voice/knobs';
import { PSEUDO_VOWELS, type ComposedNote, type InstrumentSpeech, type InstrumentVoice } from '../types';
import { composeMelody } from './engine';
import { composeLetters } from './letters';
import { sayNotes, SEMITONE_PITCH } from '../saying';
import { addRoom, ROOMS, roomTailS } from './reverb';
import { frequencyOf } from './scale';
import { NEUTRAL_MELODY_PROFILE, type MelodyOptions } from './types';
import { MELODY_TAIL_S, renderMelodyNotes } from './voices';

/** The mood's lean from dark (-1) to bright (+1): the pitch axis counts more than the rate axis. Its own tone, so no other mood plumbing exists. */
export function brightnessOf(tone: SpeechTone | null | undefined): number {
  const unit = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
  return 0.6 * unit(tone?.pitch) + 0.4 * unit(tone?.rate);
}

/** How loud the harmony is next to the tune it sits under. */
const HARMONY_GAIN = 0.3;
/** The room is lighter for the per-character style (short blips in a big room would smear). */
const LETTERS_ROOM = 0.5;
const END_FADE_S = 0.03;

/** The made sound before the leveler: the notes and the room, as rendered. Exported so the peak rule can be tested on the real buffer. */
export interface MelodyBuffer { pcm: Float32Array; notes: ComposedNote[]; next: number; rungOut: number }

/** The highest she would reach saying it calmly (the mood's own key shift taken back off), and the room the last note's ring needs. */
const limitsOf = (notes: readonly ComposedNote[], instrument: InstrumentVoice['instrument'], shape: MoodShape) =>
  ({ top: Math.max(0, ...notes.map(note => note.freq)) * 2 ** (-shape.shift / 12), ringS: MELODY_TAIL_S[instrument] + 0.2 });

/** Composes and plays the text up to (not including) the loudness leveler. */
export function* melodyBufferSteps(text: string, style: 'melody' | 'letters', voice: InstrumentVoice, shape: MoodShape, brightness: number, options: MelodyOptions, soundsBefore: number, sampleRate: number, say?: SpeechSay): Generator<void, MelodyBuffer, void> {
  const profile = options.profile ?? NEUTRAL_MELODY_PROFILE;
  let notes: ComposedNote[], end: number, next: number, harmony: ComposedNote[] = [];
  if (style === 'melody') {
    const tune = composeMelody(text, voice, shape, brightness, profile, soundsBefore, options.context);
    ({ notes, end, next } = tune);
    const said = sayNotes(notes, tune.phrases, say, next, {
      unit: 2, fixedFinal: true, whole: true, read: note => note.degree!, freqAt: (_note, degree) => frequencyOf(tune.mode, tune.tonicHz, degree),
    }, limitsOf(notes, voice.instrument, shape));
    end += said - next; next = said;
    if (options.harmony) {
      for (const note of notes) {
        if (note.dur < INSTRUMENT_MELODY_KNOBS.harmonyMinS || note.degree === undefined) continue;
        harmony.push({ ...note, freq: frequencyOf(tune.mode, tune.tonicHz, note.degree - 2), endFreq: frequencyOf(tune.mode, tune.tonicHz, note.degree - 2), gain: note.gain * HARMONY_GAIN, grace: undefined, fromFreq: undefined, bow: undefined, cut: undefined, accent: undefined });
      }
    }
  } else {
    const spoken = composeLetters(text, voice, shape, profile, soundsBefore);
    ({ notes, end, next } = spoken);
    const said = sayNotes(notes, spoken.phrases, say, next, SEMITONE_PITCH, limitsOf(notes, voice.instrument, shape));
    end += said - next; next = said;
  }
  if (!notes.length) return { pcm: new Float32Array(0), notes: [], next: 0, rungOut: 0 };
  const tail = MELODY_TAIL_S[voice.instrument], last = notes[notes.length - 1], rungOut = last.start + last.dur + tail;
  const room = { ...ROOMS[voice.instrument] }; if (style === 'letters') room.wet *= LETTERS_ROOM;
  const ring = roomTailS(room); // the room rings on inside the pause the mark already makes; the sound is only made longer where that is not enough
  const pcm = new Float32Array(Math.ceil(Math.max(end, rungOut + ring) * sampleRate));
  const seed = (note: ComposedNote, i: number) => hash(note.text, soundsBefore + i);
  yield* renderMelodyNotes(pcm, notes, voice.instrument, style, seed, sampleRate);
  if (harmony.length) yield* renderMelodyNotes(pcm, harmony, voice.instrument, style, (note, i) => hash(note.text, soundsBefore + i + 7777), sampleRate);
  removeDrift(pcm, sampleRate);
  yield* addRoom(pcm, sampleRate, room);
  const fade = Math.round(END_FADE_S * sampleRate); // the room's last whisper ends at exactly zero
  for (let i = 0; i < fade && i < pcm.length; i++) pcm[pcm.length - 1 - i] *= smooth(i / fade);
  fitPeak(pcm, INSTRUMENT_VOICE_KNOBS.peakCeiling); // the harmony and the room add up: no sample past the ceiling before the leveler, whatever the instrument
  yield; // the leveler after this is one more pass over the whole sound
  return { pcm, notes, next, rungOut };
}

export function* melodyPlaySteps(text: string, style: 'melody' | 'letters', voice: InstrumentVoice, shape: MoodShape, brightness: number, options: MelodyOptions, soundsBefore: number, sampleRate: number, say?: SpeechSay): Generator<void, InstrumentSpeech, void> {
  const { pcm, notes, next, rungOut } = yield* melodyBufferSteps(text, style, voice, shape, brightness, options, soundsBefore, sampleRate, say);
  if (!notes.length) return { pcm, sampleRate, notes: [], durationSec: 0, nextSec: 0 };
  const gain = shape.gain * 10 ** (-Math.min(1, say === undefined ? 0 : INSTRUMENT_SAYING_KNOBS[say].quiet ?? 0) / 20);
  setLoudness(pcm, sampleRate, INSTRUMENT_VOICE_KNOBS.loudnessDb, gain, INSTRUMENT_VOICE_KNOBS.peakCeiling);
  // a said sound's soft or shaking stretches can cross the meter's silence line once scaled and land her off: one more pass then
  const meant = INSTRUMENT_VOICE_KNOBS.loudnessDb + 20 * Math.log10(gain);
  if (say && Math.abs(measureLoudness(pcm, sampleRate).rmsDb - meant) > (INSTRUMENT_SAYING_KNOBS[say].free ? 0.8 : 0.3)) setLoudness(pcm, sampleRate, INSTRUMENT_VOICE_KNOBS.loudnessDb, gain, INSTRUMENT_VOICE_KNOBS.peakCeiling);
  return {
    pcm, sampleRate, durationSec: pcm.length / sampleRate, nextSec: Math.max(next, rungOut),
    notes: notes.map(note => ({ startSec: note.start, endSec: note.start + note.dur, freq: note.freq, vowel: PSEUDO_VOWELS[note.vowel % PSEUDO_VOWELS.length], text: note.text })),
  };
}
