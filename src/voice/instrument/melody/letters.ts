/**
 * I-299: the per-character play style. No melody: one short sound for every
 * character, the pitch nearly level with only a little deterministic wobble (the text's own characters decide it), like a game's dialogue
 * box blipping a letter at a time. Punctuation still breathes (the same pauses as before), and the end of a phrase leans a little: a question
 * lifts, a full stop settles, "……" sinks. It works with every instrument. The class matters only for how much it wobbles (knob letterVar).
 */
import { INSTRUMENT_MELODY_KNOBS } from '../../../../shared/behaviors/instrument-melody/knobs';
import { LEAD_IN_S } from '../compose';
import { hash, rng } from '../dsp';
import type { MoodShape } from '../mood';
import { PAUSE_SECONDS, tokenize, type PhraseEnd } from '../tokenize';
import type { ComposedNote, Instrument, InstrumentVoice } from '../types';
import type { MelodyProfile } from './types';

/** Seconds one character takes at a calm pace, per instrument (a bowed note needs a little longer to be heard as a sound). */
export const LETTER_SLOT_S: Readonly<Record<Instrument, number>> = Object.freeze({ square: 0.078, ocarina: 0.1, hum: 0.105, cello: 0.125 });
/** How much of its slot a letter sounds. */
const LETTER_HELD = 0.62;
const semi = (n: number) => 2 ** (n / 12);
/** Semitones the last note or two of a phrase lean by, per mark. */
const LEAN: Readonly<Record<PhraseEnd, readonly [number, number]>> = Object.freeze({ comma: [0, 0.4], period: [0, -0.6], question: [0.9, 1.8], exclaim: [0.4, 0.9], trail: [-0.4, -1.1] });

export interface LettersResult { phrases: { first: number; count: number; end: PhraseEnd | 'none' }[]; notes: ComposedNote[]; end: number; next: number; tonicHz: number; /** The most the wobble moves a note from the level (semitones). */ wobble: number }

export function composeLetters(text: string, voice: InstrumentVoice, shape: MoodShape, profile: MelodyProfile, soundsBefore = 0): LettersResult {
  const w = INSTRUMENT_MELODY_KNOBS.classes[profile.classId] ?? INSTRUMENT_MELODY_KNOBS.classes.neutral;
  const tonicHz = voice.base * semi(w.register * 0.5 + shape.shift), wobble = w.letterVar;
  const slot = LETTER_SLOT_S[voice.instrument] / shape.speed;
  const notes: ComposedNote[] = [];
  let t = LEAD_IN_S, phraseFrom = 0, bowId = 0, rested = 0, lastKind: PhraseEnd | 'space' | 'syl' | 'none' = 'none';
  const phrases: LettersResult['phrases'] = [];
  const closePhrase = (end: PhraseEnd | 'none') => { if (notes.length > phraseFrom) phrases.push({ first: phraseFrom, count: notes.length - phraseFrom, end }); phraseFrom = notes.length; };
  const lean = (end: PhraseEnd) => {
    const [before, last] = LEAN[end], n = notes.length - phraseFrom;
    if (n >= 2) notes[notes.length - 2].freq *= semi(before);
    if (n >= 1) { const note = notes[notes.length - 1]; note.freq *= semi(last); if (end === 'trail') { note.dur *= 1.8; note.gain *= 0.85; } }
  };
  for (const token of tokenize(text)) {
    if (token.kind === 'syl') {
      const r = rng(hash(token.text, (soundsBefore + notes.length) * 7919 + 17));
      const off = Math.round((r() * 2 - 1) * 2) / 2; // -1 .. 1 in half steps: a few distinct levels, not a drift
      const freq = tonicHz * semi(off * wobble);
      notes.push({ start: t, dur: slot * LETTER_HELD, freq, endFreq: freq, gain: 0.88 + r() * 0.12, vowel: Math.floor(r() * 5), text: token.text, bow: voice.instrument === 'cello' ? ++bowId : undefined });
      t += slot; lastKind = 'syl';
    } else if (token.kind === 'extend') { const last = notes.at(-1); if (last) { last.dur += slot * 1.1; t += slot * 1.1; } }
    else if (token.end === 'space') { t += token.seconds; lastKind = 'space'; }
    else { lean(token.end); closePhrase(token.end); t += token.seconds * shape.pause; lastKind = token.end; rested = token.seconds; }
  }
  closePhrase('none');
  const owed = lastKind !== 'syl' && lastKind !== 'space' && lastKind !== 'none' && lastKind !== 'comma' ? 0 : Math.max(0, PAUSE_SECONDS.period - (lastKind === 'comma' ? rested : 0)) * shape.pause;
  const next = t - LEAD_IN_S;
  notes.forEach((note, i) => { if (i + 1 < notes.length && notes[i + 1].start - note.start < 0.3) note.cut = notes[i + 1].start - note.start; });
  return { notes, phrases, end: next + owed, next, tonicHz, wobble };
}
