/**
 * I-288: text to notes. Each sound of the text becomes one short note on a pentatonic ladder (steps seeded from the sound's own text,
 * so one text always gets the same tune); a phrase falls a little over its length; the mark that ends it decides how it ends: a full
 * stop falls and lingers, a question rises above the note before it, "……" stretches and slides down, "!" lifts the whole phrase.
 */
import { hash, rng } from './dsp';
import type { MoodShape } from './mood';
import { PAUSE_SECONDS, tokenize, type PhraseEnd } from './tokenize';
import type { ComposedNote, Instrument, InstrumentVoice } from './types';

const PENTATONIC = [0, 2, 4, 7, 9];
const semitones = (degree: number) => Math.floor(degree / 5) * 12 + PENTATONIC[((degree % 5) + 5) % 5];
/** How much of its slot each instrument holds a note. */
const LEGATO: Readonly<Record<Instrument, number>> = Object.freeze({ square: 0.72, ocarina: 0.86, hum: 0.9, cello: 0.94 });
const STEPS = [-2, -1, -1, 0, 1, 1, 2];
const semi = (n: number) => 2 ** (n / 12);
/** Silence that begins every sound (seconds). */
export const LEAD_IN_S = 0.05;

/**
 * The notes she "says" for this text: times in seconds from the start. `soundsBefore`: the text goes on from a piece with that many sounds
 * (a very long sentence, pieces.ts), so the tune's seeds go on too. `next`: where a piece that goes on from this one may begin. `end`: where the
 * next sentence belongs, its own mark's pause later (a reply is read sentence by sentence and must pause like the same words made in one go);
 * a sentence with no closing mark still leaves a full stop's breath.
 */
export function compose(text: string, voice: InstrumentVoice, shape: MoodShape, soundsBefore = 0): { notes: ComposedNote[]; end: number; next: number } {
  const tokens = tokenize(text);
  const notes: ComposedNote[] = [];
  let t = LEAD_IN_S;
  let phrase: ComposedNote[] = [];
  let degree = 0;
  // The cello (cello.ts): syllables are gathered into bows. Its own random numbers, so no other instrument's tune moves by a hair.
  const cello = voice.instrument === 'cello' ? voice.cello : undefined;
  let bowId = 0, bowLeft = 0;
  const filled = new Set<ComposedNote>(); // cello syllables that fill their slot (inside a bow)
  const slotBase = 1 / (voice.speed * shape.speed);
  const close = (end: PhraseEnd | 'space') => {
    if (!phrase.length) return;
    const n = phrase.length;
    // endFreq is still a small random glide ratio here; turn it into a frequency once the phrase has fallen.
    phrase.forEach((note, i) => { note.freq *= semi(-shape.fall * i / Math.max(1, n - 1)); note.endFreq = note.freq * note.endFreq; });
    const last = phrase[n - 1];
    if (cello && filled.has(last)) last.dur *= cello.legato * shape.legato; // the phrase ends a bow: its last syllable breathes
    if (end === 'period') { last.freq *= semi(-2); last.endFreq = last.freq * semi(-1.5); last.dur *= 1.45; last.gain *= 0.85; }
    else if (end === 'question') {
      const before = n > 1 ? phrase[n - 2] : null;
      if (before) before.endFreq = before.freq * semi(1);
      // Always above the note before it, whatever the random ladder gave: a question is heard as a question.
      last.freq = Math.max(last.freq * semi(4), before ? before.freq * semi(2.5) : 0);
      last.endFreq = last.freq * semi(4); last.dur *= 1.35;
    } else if (end === 'exclaim') { phrase.forEach(note => { note.freq *= semi(2); note.endFreq = note.freq; note.gain *= 1.12; }); last.freq *= semi(2); last.endFreq = last.freq * semi(-1); }
    else if (end === 'trail') { last.dur *= 2.1; last.endFreq = last.freq * semi(-3.5); last.gain *= 0.8; }
    else if (end === 'comma') { last.endFreq = last.freq * semi(1.2); last.dur *= 1.15; }
    else { last.endFreq = last.freq; }
    phrase.forEach(note => { if (note.endFreq < 20) note.endFreq = note.freq; });
    phrase.forEach((note, i) => { if (i + 1 < n) note.cut = phrase[i + 1].start - note.start; });
    phrase = [];
    degree = 0;
  };
  for (const token of tokens) {
    if (token.kind === 'pause') {
      if (token.end !== 'space') { close(token.end); t += token.seconds * shape.pause; }
      else t += token.seconds;
      continue;
    }
    if (token.kind === 'extend') { const last = notes[notes.length - 1]; if (last) last.dur += slotBase * 0.8; t += slotBase * 0.8; continue; }
    const r = rng(hash(token.text, (soundsBefore + notes.length) * 7919 + 17));
    degree = Math.max(-3, Math.min(5, degree + Math.round(STEPS[Math.floor(r() * STEPS.length)] * shape.leap * (cello?.leap ?? 1))));
    if (phrase.length === 0) degree = Math.floor(r() * 3);
    const slot = slotBase * (0.88 + r() * 0.24);
    let bow: number | undefined, held = 1;
    if (cello) {
      if (phrase.length === 0) bowLeft = 0;
      if (bowLeft === 0) { const rb = rng(hash(token.text, (soundsBefore + notes.length) * 104729 + 31)); bowLeft = cello.bow[0] + Math.floor(rb() * (cello.bow[1] - cello.bow[0] + 1)); bowId++; }
      bow = bowId; bowLeft--;
      held = bowLeft > 0 ? 1 : cello.legato * shape.legato; // inside a bow the syllable fills its slot; the last one of a bow breathes
    }
    const freq = voice.base * semi(semitones(degree) * shape.range + shape.shift);
    const note: ComposedNote = {
      start: t, dur: cello ? slot * held : slot * LEGATO[voice.instrument] * shape.legato, freq,
      endFreq: 2 ** ((r() - 0.5) * 0.6 / 12), // a ratio for now; close() turns it into a frequency
      gain: (phrase.length === 0 ? 1 : 0.82 + r() * 0.16), vowel: Math.floor(r() * 5), text: token.text,
    };
    if (bow !== undefined) { note.bow = bow; if (held === 1) filled.add(note); }
    notes.push(note); phrase.push(note);
    t += slot;
  }
  close('space');
  const last = tokens.at(-1), rested = last?.kind === 'pause' && last.end !== 'space' ? last.seconds : 0;
  const owed = last?.kind === 'pause' && last.end !== 'space' && last.end !== 'comma' ? 0 : Math.max(0, PAUSE_SECONDS.period - rested) * shape.pause;
  const next = t - LEAD_IN_S;
  return { notes, end: next + owed, next };
}
