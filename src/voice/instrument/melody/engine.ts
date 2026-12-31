/**
 * I-299: the melody engine. Text, her melody weights (her class, shared/behaviors/instrument-melody/knobs.ts) and her mood in; notes out.
 * It knows nothing of any instrument: it writes scale degrees, lengths and loudness, and the instrument plays them (voices.ts, cello.ts).
 * Every pitch is a degree of a mode, so every note is on the scale. Same text, same class, same seed, same mood: the same tune.
 *
 *   phrase      one arc of notes between two marks: from its start it rises to a high point (the class says how high and where), comes down
 *               and lands on a cadence; mostly one step at a time, now and then a leap that is followed by a step back;
 *   cadence     a statement lands on the tonic (only the last sentence of a reply fully; the ones before settle on the third or the fifth), a
 *               question rises to a fifth or a sixth and stays open, "……" stops on the second, a comma on the fifth or the second;
 *   sentences   the one after a question answers it (lower, calmer); the reply closes only at its end (context.index / context.count);
 *   rhythm      long and short notes by the class's swing; stressed syllables and the high point linger, the last note of a phrase is the longest,
 *               and phrases are parted by a breath;
 *   motif       hers (motif.ts) opens the first phrase and comes back, varied, at the start of some of the later ones.
 */
import { INSTRUMENT_MELODY_KNOBS, type MelodyWeights } from '../../../../shared/behaviors/instrument-melody/knobs';
import { LEAD_IN_S } from '../compose';
import { hash, rng } from '../dsp';
import type { MoodShape } from '../mood';
import { PAUSE_SECONDS } from '../tokenize';
import type { ComposedNote, Instrument, InstrumentVoice } from '../types';
import { playMotif, motifOf, variationFor, type Motif } from './motif';
import { phrasesOf, type MelodyPhraseEnd, type Phrase } from './phrases';
import { frequencyOf, MODES, type Mode } from './scale';
import type { MelodyContext, MelodyProfile } from './types';

const semi = (n: number) => 2 ** (n / 12);
const ease = (x: number) => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };
const sign = (x: number) => x < 0 ? -1 : 1;
/** How much of its slot each instrument holds a note when notes are not joined (melody style). */
const HELD: Readonly<Record<Instrument, number>> = Object.freeze({ square: 0.8, ocarina: 0.9, hum: 0.92, cello: 0.94 });

export interface MelodyResult {
  notes: ComposedNote[]; end: number; next: number;
  /** The mode and tonic every note is a step of (the tests and the piano-roll pictures read these). */
  mode: Mode; tonicHz: number;
  /** How each phrase ended, in order (a cadence is read from here). */
  phrases: { first: number; count: number; end: MelodyPhraseEnd; finalDegree: number; motifNotes: number }[];
}

/** Where a phrase lands: the degree of its last note, and the side its second last note comes from. */
export function cadenceFor(end: MelodyPhraseEnd, resolves: boolean, mode: Mode, pick: number): { final: number; approach: -1 | 1 } {
  switch (end) {
    case 'period': case 'none':
      return resolves ? { final: 0, approach: 1 } : pick < 0.5 ? { final: mode.third, approach: 1 } : { final: mode.fifth, approach: -1 };
    case 'exclaim': return resolves ? { final: 0, approach: 1 } : { final: mode.fifth, approach: -1 }; // a "!" that closes the reply comes home like a "." (the lifted phrase and the full last note make it bright); never the octave, as a question never does
    case 'question': return { final: pick < 0.5 ? mode.fifth : mode.sixth, approach: -1 };
    case 'trail': return { final: mode.second, approach: 1 };
    default: return pick < 0.5 ? { final: mode.fifth, approach: -1 } : { final: mode.second, approach: 1 }; // comma, split: a half cadence
  }
}

interface PlanOptions {
  final: number; approach: -1 | 1; start: number; height: number; apexAt: number; ask: boolean;
  motif: readonly number[] | null; low: number; high: number; leap: number; leapSize: number; repeat: number;
}
/** The degrees of a phrase of n notes, and how many of its first notes are her motif. Exported for the tests. */
export function planDegrees(n: number, o: PlanOptions, r: () => number): { degrees: number[]; motifNotes: number } {
  const d = new Array<number>(n).fill(0);
  if (n === 1) { d[0] = o.final; return { degrees: d, motifNotes: 0 }; }
  d[n - 1] = o.final; d[n - 2] = o.final + o.approach;
  if (n === 2) return { degrees: d, motifNotes: 0 };
  let k = Math.min(o.motif?.length ?? 0, n - 2);
  // The motif may only run as far as the way down to the cadence stays in steps.
  while (o.motif && k > 1 && Math.abs(o.start + o.motif[k - 1] - d[n - 2]) > n - 1 - k) k--;
  if (o.motif && k > 0) for (let i = 0; i < k; i++) d[i] = o.start + o.motif[i]; else d[0] = o.start;
  const i0 = Math.max(0, k - 1), span = n - 2 - i0, F = d[n - 2];
  const A = o.ask ? F : Math.max(d[i0], o.start) + o.height;
  const ua = o.ask ? 1 : o.apexAt, L0 = d[i0];
  let lastDelta = 0;
  for (let i = Math.max(1, k); i <= n - 3; i++) {
    const u = (i - i0) / span, target = u < ua ? L0 + (A - L0) * ease(u / ua) : A + (F - A) * ease((u - ua) / (1 - ua));
    const prev = d[i - 1], want = target - prev, roll = r();
    let delta: number;
    if (Math.abs(lastDelta) >= 2) delta = -sign(lastDelta); // after a leap, a step back
    else if (roll < o.leap) delta = (Math.abs(want) >= 1 ? sign(want) : r() < 0.5 ? 1 : -1) * (2 + Math.floor(r() * Math.max(1, o.leapSize - 1)));
    else if (roll < o.leap + o.repeat) delta = 0;
    else delta = Math.abs(want) >= 0.5 ? sign(want) : r() < 0.5 ? 1 : -1;
    let next = prev + delta;
    if (next < o.low) next = o.low; else if (next > o.high) next = o.high;
    const reach = n - 2 - i; // notes left before the approach: stay within that many steps of it
    if (next < d[n - 2] - reach) next = d[n - 2] - reach; else if (next > d[n - 2] + reach) next = d[n - 2] + reach;
    d[i] = next; lastDelta = next - prev;
  }
  if (o.ask) for (let i = 0; i < n - 1; i++) if (d[i] >= o.final) d[i] = o.final - 1; // a question stops on its highest note (never an octave, which would be an answer): nothing before it reaches it
  // Land softly: the way into the approach is never more than a leap (a clamp could have left a gap).
  for (let i = n - 3; i >= Math.max(1, k); i--) if (Math.abs(d[i] - d[i + 1]) > o.leapSize) d[i] = d[i + 1] + sign(d[i] - d[i + 1]) * o.leapSize;
  return { degrees: d, motifNotes: o.motif ? k : 0 };
}

/** The lengths of the notes of a phrase (1 is a plain one): long and short by the class, stressed ones and the high point linger, the last is the longest. */
export function rhythmOf(degrees: readonly number[], w: Pick<MelodyWeights, 'swing' | 'stress' | 'holdLast'>, motifRhythm: readonly number[] | null, r: () => number): { lengths: number[]; accents: boolean[] } {
  const n = degrees.length, lengths: number[] = [], accents: boolean[] = [];
  let apex = 0;
  for (let i = 1; i < n - 1; i++) if (degrees[i] > degrees[apex]) apex = i;
  let sinceStress = 9;
  for (let i = 0; i < n; i++) {
    let m = i % 2 === 0 ? 1 + 0.9 * w.swing : 1 - 0.5 * w.swing;
    const stressed = i < n - 1 && sinceStress >= 2 && r() < w.stress;
    sinceStress = stressed ? 0 : sinceStress + 1;
    if (stressed) m *= 1.4 + 0.4 * r();
    if (i === apex && n > 3) m *= 1.25;
    if (motifRhythm && i < motifRhythm.length) m = motifRhythm[i] * (stressed ? 1.1 : 1);
    if (i === n - 2 && n > 2) m *= 1.15;
    if (i === n - 1) m = Math.max(m, 1) * w.holdLast;
    lengths.push(Math.max(0.55, Math.min(3.4, m))); accents.push(stressed || i === apex);
  }
  if (n >= 3) lengths[n - 1] = Math.max(lengths[n - 1], 1.15 * Math.max(...lengths.slice(0, -1))); // the last note of a phrase is the longest, always
  return { lengths, accents };
}

/**
 * The tune of a text. `brightness` is the mood's lean from dark (-1) to bright (+1): it picks her class's dark or bright mode. `soundsBefore`: the
 * text goes on from a piece with that many sounds (pieces.ts). `context`: where this sentence stands in the reply it belongs to.
 */
export function composeMelody(text: string, voice: InstrumentVoice, shape: MoodShape, brightness: number, profile: MelodyProfile, soundsBefore = 0, context: MelodyContext = {}): MelodyResult {
  const knobs = INSTRUMENT_MELODY_KNOBS, w: MelodyWeights = knobs.classes[profile.classId] ?? knobs.classes.neutral;
  const mode = MODES[brightness < -knobs.moodModeAt ? w.modes[0] : brightness > knobs.moodModeAt ? w.modes[2] : w.modes[1]];
  const tonicHz = voice.base * semi(w.register + shape.shift);
  const phrases = phrasesOf(text.length ? text : '', w.phraseMax, knobs.splitBreathS);
  const motif: Motif = motifOf(profile.seed, profile.classId, w);
  const slotBase = 1 / (voice.speed * shape.speed * w.speed * knobs.pace);
  const first = context.index ?? 0, sentences = phrases.filter(p => p.closes).length + (phrases.at(-1)?.closes ? 0 : 1);
  const total = Math.max(context.count ?? 0, first + sentences);
  const joined = voice.instrument === 'cello' || voice.instrument === 'hum';
  const notes: ComposedNote[] = [], info: MelodyResult['phrases'] = [];
  let t = LEAD_IN_S, sentence = first, previousEnd: MelodyPhraseEnd | undefined = context.previousEnd, bowId = 0, restedAtEnd = 0;
  phrases.forEach((phrase, pi) => {
    const n = phrase.syllables.length, base = soundsBefore + notes.length;
    const r = rng(hash(phrase.syllables[0].text, base * 7919 + 17 + pi * 131));
    const resolves = phrase.closes && sentence === total - 1;
    const answering = previousEnd === 'question';
    const cadence = cadenceFor(phrase.end, resolves, mode, r());
    const useMotif = pi === 0 && first === 0 ? true : r() < Math.min(0.95, w.motifRate + (pi === 0 ? 0.25 : 0));
    const played = useMotif ? playMotif(motif, pi === 0 && first === 0 ? 'same' : variationFor(Math.floor(r() * 997))) : null;
    const start = (answering ? 1 : Math.floor(r() * 3)) + (played?.shift ?? 0);
    const limit = Math.max(0, Math.floor((n - 1) / 2));
    const height = Math.min(limit, w.arc * shape.range * (phrase.end === 'exclaim' ? 1.3 : answering ? 0.75 : 1)) + (phrase.end === 'exclaim' ? 0.4 : 0);
    const { degrees, motifNotes } = planDegrees(n, {
      final: cadence.final, approach: cadence.approach, start, height, apexAt: Math.max(0.3, Math.min(0.8, w.apexAt - (answering ? 0.1 : 0))), ask: phrase.end === 'question',
      motif: played ? played.offsets : null, low: w.low, high: w.high, leap: Math.min(0.45, w.leap * shape.leap), leapSize: w.leapSize, repeat: w.repeat,
    }, r);
    const { lengths, accents } = rhythmOf(degrees, w, played ? played.rhythm : null, r);
    const lowest = Math.min(...degrees), highest = Math.max(...degrees);
    let slurLeft = 0, joinedTo: ComposedNote | null = null;
    const firstNote = notes.length;
    for (let i = 0; i < n; i++) {
      const syl = phrase.syllables[i], rn = rng(hash(syl.text, (soundsBefore + notes.length) * 104729 + 31));
      const slot = slotBase * lengths[i];
      let held = HELD[voice.instrument], bow: number | undefined;
      if (joined) {
        if (slurLeft === 0) { slurLeft = 1 + Math.floor(rn() * w.slur); bowId++; joinedTo = null; }
        bow = bowId; slurLeft--;
        held = slurLeft > 0 && i < n - 1 ? 1 : voice.instrument === 'cello' ? 0.94 * shape.legato : HELD.hum;
      } else held *= shape.legato;
      const level = highest > lowest ? (degrees[i] - lowest) / (highest - lowest) : 0.5;
      let gain = (0.78 + 0.22 * level) * (accents[i] ? 1.08 : 1);
      if (i === n - 1) gain *= phrase.end === 'trail' ? 0.8 : phrase.end === 'period' || phrase.end === 'none' ? 0.9 : 1;
      const freq = frequencyOf(mode, tonicHz, degrees[i]);
      const note: ComposedNote = {
        start: t, dur: slot * held, freq, endFreq: freq, gain, vowel: Math.floor(rn() * 5), text: syl.text, degree: degrees[i], ...(accents[i] ? { accent: true } : {}),
      };
      if (voice.instrument === 'cello') note.bow = bow;
      if (voice.instrument === 'hum' && joinedTo) note.fromFreq = joinedTo.freq;
      if (i > 0 && i < n - 1 && rn() < w.ornament * 0.5) note.grace = frequencyOf(mode, tonicHz, degrees[i] + (rn() < 0.5 ? 1 : -1));
      joinedTo = joined && slurLeft > 0 ? note : null;
      notes.push(note);
      t += slot + syl.gapAfter + (syl.stretch ? slotBase * 0.8 * syl.stretch : 0);
      if (syl.stretch) note.dur += slotBase * 0.8 * syl.stretch;
      if (i + 1 < n) note.cut = t - note.start; // choked just before the next note of its phrase (as in compose.ts)
    }
    info.push({ first: firstNote, count: n, end: phrase.end, finalDegree: degrees[n - 1], motifNotes });
    const rested = phrase.pause * shape.pause * (phrase.end === 'split' ? 1 : w.breath);
    t += rested;
    restedAtEnd = phrase.end === 'none' ? 0 : phrase.pause;
    if (phrase.closes) { sentence++; previousEnd = phrase.end; }
  });
  const lastEnd = phrases.at(-1)?.end;
  const owed = lastEnd && lastEnd !== 'none' && lastEnd !== 'comma' ? 0 : Math.max(0, PAUSE_SECONDS.period - restedAtEnd) * shape.pause;
  const next = t - LEAD_IN_S;
  return { notes, end: next + owed, next, mode, tonicHz, phrases: info };
}
