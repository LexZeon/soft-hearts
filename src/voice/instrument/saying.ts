/**
 * 她的乐器声按心情换一种说法（逐字、旋律两种念法）：在写好的音上改时间、连断、音高走向、轻重和起音。旋钮在
 * shared/behaviors/instrument-mood/knobs.ts。心情只读这条回复冻结好的 `SpeechTone.say`，不写回去。没有 say（平静）时原样返回。
 * 纯函数：同样的音、同样的说法，结果一样。
 */
import { INSTRUMENT_SAYING_JOIN, INSTRUMENT_SAYING_KNOBS, type Saying } from '../../../shared/behaviors/instrument-mood/knobs';
import type { SpeechSay } from '../../../shared/voice/speech-mood-tone';
import { LEAD_IN_S } from './compose';
import type { ComposedNote } from './types';

/** A phrase of the made notes and the mark that ends it. */
export interface SaidPhrase { first: number; count: number; end: string }
/** How pitches are moved: `unit` semitones make one step, `read` a note's step, `freqAt` the frequency of a step. `fixedFinal`: a phrase's last pitch is a cadence and stays. */
export interface PitchScale { unit: number; fixedFinal: boolean; read(note: ComposedNote): number; freqAt(note: ComposedNote, step: number): number; whole: boolean }
/** `top`: the highest pitch (Hz) she would reach saying this calmly, nothing goes above it. `ringS`: seconds the last note's release and the room need. */
export interface SayLimits { top: number; ringS: number }

/** Letters: steps are semitones, anywhere. */
export const SEMITONE_PITCH: PitchScale = Object.freeze({ unit: 1, fixedFinal: false, whole: false, read: (note: ComposedNote) => 12 * Math.log2(note.freq), freqAt: (_note: ComposedNote, step: number) => 2 ** (step / 12) });

/** The longest a sentence grows: a tenth, or a fifth where the knob asks (missing, disappointed, sad). */
export const LENGTH_MAX = 1.2;
/** A run of notes closer together than this is heard as one trembling note; after this many she takes a breath of at least that long. */
export const QUICK_S = 0.12, QUICK_MAX = 4, BREATH_S = 0.14;
/** A line of two notes ("好呀"): they are kept this far apart and this long, so it is not one blip. */
const SHORT_NOTES = 2, SHORT_GAP_S = 0.16, SHORT_HELD_S = 0.085, SHORT_EXTRA_S = 0.12;
/** Under this share of hold, notes are not joined (a bow or a hum glide would run them together). */
const DETACHED = 0.8;

const at = (list: readonly number[] | undefined, i: number): number => list?.length ? list[i % list.length] : 1;
const median = (values: readonly number[]): number => { const s = [...values].sort((a, b) => a - b); return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const closesAt = (end: string): boolean => end !== 'comma' && end !== 'split';

/** Where the sentence turns from its first half to its second: a mark near the asked place if there is one, else there. */
function turnAt(total: number, phrases: readonly SaidPhrase[], share: number): number {
  if (total < 2) return total;
  if (share <= 0) return 1;
  const want = total * share, mark = phrases.map(p => p.first).filter(f => f > 0 && Math.abs(f - want) <= total * 0.2).sort((a, b) => Math.abs(a - want) - Math.abs(b - want))[0];
  return mark ?? Math.max(1, Math.min(total - 1, Math.round(want)));
}
/** Keeps at most `beats` sounding notes: neighbouring characters become one note (their text joined, so her mouth has one opening for them).
 *  Every phrase keeps its last note, the sound its first one. Changes notes and phrases in place. */
function thin(notes: ComposedNote[], phrases: SaidPhrase[], beats: number): void {
  if (notes.length <= beats) return;
  const out: ComposedNote[] = [], total = notes.length;
  for (let p = 0; p < phrases.length; p++) {
    const { first, count } = phrases[p], want = Math.round(beats * count / total);
    const groups = Math.min(count, Math.max(p === 0 ? 2 : 1, want));
    phrases[p].first = out.length; phrases[p].count = groups;
    for (let g = 0; g < groups; g++) {
      const a = first + Math.floor(g * count / groups), b = first + Math.floor((g + 1) * count / groups);
      const kept = notes[p === 0 && g === 0 ? a : g === groups - 1 ? b - 1 : a], size = b - a;
      out.push({ ...kept, start: notes[a].start, dur: g === groups - 1 ? kept.dur : kept.dur * Math.min(2, size), text: notes.slice(a, b).map(n => n.text).join('') });
    }
  }
  notes.splice(0, notes.length, ...out);
}

/** `next`: where the composed sound's last slot ends (seconds after the lead in). Changes the notes in place and returns the new `next`. */
export function sayNotes(notes: ComposedNote[], phrases: SaidPhrase[], say: SpeechSay | undefined, next: number, pitch: PitchScale, limits: SayLimits): number {
  const s: Saying | undefined = say === undefined ? undefined : INSTRUMENT_SAYING_KNOBS[say];
  if (!s || !notes.length) return next;
  if (s.beats && !INSTRUMENT_SAYING_JOIN.oneSoundPerCharacter) thin(notes, phrases, s.beats);
  const turn = s.turn ? turnAt(notes.length, phrases, s.turn.at) : notes.length;
  const length = retime(notes, phrases, s, next, turn, limits.ringS);
  // inside the line (a new sentence, or a sentence end that is not the last) the accent and the "hm" are only as strong as `inner` says
  const inner = s.inner ?? 1;
  const accents = phrases.map((_p, j) => j > 0 && closesAt(phrases[j - 1].end) ? inner : 1);
  const hmphs = phrases.map((_p, j) => j + 1 < phrases.length ? inner : 1);
  phrases.forEach((phrase, j) => repitch(notes, phrase, s, pitch, turn, accents[j], hmphs[j]));
  keepUnder(notes, phrases, pitch, limits.top * 2 ** ((s.ceil ?? 0) / 12));
  phrases.forEach((phrase, j) => shade(notes, phrase, s, turn, accents[j], hmphs[j]));
  if (s.topGain !== undefined) {
    const high = Math.max(...notes.map(note => note.freq)) / 2 ** (1 / 12);
    for (const note of notes) if (note.freq >= high) note.gain *= s.topGain;
  }
  return length;
}

/** Shares the sentence's time out anew: the whole stays (times `length`), inside it notes and pauses trade. */
function retime(notes: ComposedNote[], phrases: readonly SaidPhrase[], s: Saying, next: number, turn: number, ringS: number): number {
  const inner: number[] = [];
  for (const { first, count } of phrases) for (let i = first; i + 1 < first + count; i++) inner.push(notes[i + 1].start - notes[i].start);
  const plain = inner.length ? median(inner) : notes[0].dur;
  const endWas = notes[notes.length - 1].start + notes[notes.length - 1].dur;
  const slots: number[] = [], pauses: number[] = [], old: number[] = [];
  for (const { first, count, end } of phrases) {
    for (let k = 0; k < count; k++) {
      const i = first + k, gap = (i + 1 < notes.length ? notes[i + 1].start : LEAD_IN_S + next) - notes[i].start;
      const lastOfPhrase = k === count - 1, slot = lastOfPhrase ? Math.min(gap, plain) : gap;
      let factor = at(s.rhythm, k);
      if (i === 0 && s.call) factor *= s.call.long;
      else if (s.reply) factor *= s.reply.slot ?? 1;
      if (s.turn) factor *= i < turn ? s.turn.frontSlot ?? 1 : s.turn.backSlot ?? 1;
      if (s.accel && count > 1) factor *= 1 + s.accel * (0.5 - k / (count - 1));
      if (lastOfPhrase && closesAt(end)) factor *= s.final ?? 1;
      old[i] = slot;
      slots[i] = slot * factor;
      pauses[i] = (gap - slot) * (closesAt(end) ? 1 : s.comma ?? 1);
    }
  }
  const stop = (before: number, room: number) => { if (before > 0 && before < notes.length) pauses[before - 1] = Math.max(pauses[before - 1], room * plain); };
  if (s.turn?.gap) stop(turn, s.turn.gap);
  if (s.hmph) phrases.forEach(({ first, count, end }, j) => {
    if (end !== 'question' && closesAt(end) && count > 1) stop(first + count - 1, s.hmph!.gap * (j + 1 < phrases.length ? s.inner ?? 1 : 1));
  });
  const spans = slots.map((v, i) => v + pauses[i]), short = notes.length <= SHORT_NOTES;
  const floors: number[] = spans.map((_v, i) => short && i + 1 < spans.length ? SHORT_GAP_S : 0);
  let target = next * Math.min(LENGTH_MAX, s.length ?? 1), k = 1;
  const fit = () => {
    const sum = (scale: number) => spans.reduce((a, v, i) => a + Math.max(floors[i], v * scale), 0);
    if (short) target = Math.min(next + SHORT_EXTRA_S, Math.max(target, sum(target / Math.max(1e-6, spans.reduce((a, v) => a + v, 0)))));
    let low = 0, high = 16;
    for (let n = 0; n < 40; n++) { const mid = (low + high) / 2; if (sum(mid) > target) high = mid; else low = mid; }
    k = low;
  };
  fit();
  for (let pass = 0; pass < (s.free ? 0 : 3); pass++) { // no more than a few quick notes in a row
    let chain = 1;
    for (let i = 0; i + 1 < spans.length; i++) {
      if (Math.max(floors[i], spans[i] * k) >= QUICK_S) chain = 1;
      else if (++chain > QUICK_MAX) { floors[i] = BREATH_S; chain = 1; }
    }
    fit();
  }
  let t = notes[0].start;
  for (const { first, count, end } of phrases) {
    for (let n = 0; n < count; n++) {
      const i = first + n, note = notes[i], slot = slots[i] * k, pause = Math.max(floors[i], spans[i] * k) - slot, closes = n === count - 1 && closesAt(end), hold = at(s.hold, n);
      const held = note.dur / Math.max(old[i], 1e-3);
      const share = closes ? Math.min(Math.max(1, held), held * Math.max(hold, 1)) : Math.min(1, held * hold);
      note.start = t;
      // what already rang past its slot (a "……") rings on by as much, not in proportion: the sentence keeps its length
      note.dur = Math.max(short ? SHORT_HELD_S : 0.025, Math.min(slot * share, slot + Math.max(0, note.dur - old[i])));
      t += slot + pause;
    }
  }
  // the last note leaves the room its ring needs before the sentence is over
  const end = notes[notes.length - 1];
  end.dur = Math.max(short ? SHORT_HELD_S : 0.025, Math.min(end.dur, Math.max(endWas, LEAD_IN_S + target - ringS) - end.start));
  for (let i = 0; i + 1 < notes.length; i++) if (notes[i].cut !== undefined) notes[i].cut = notes[i + 1].start - notes[i].start;
  return target;
}

/** The way the pitch goes. A question keeps its last note on top; a melody phrase keeps its cadence. */
function repitch(notes: ComposedNote[], { first, count, end }: SaidPhrase, s: Saying, pitch: PitchScale, turn: number, accent: number, hmph: number): void {
  const inUnits = (semitones: number) => semitones / pitch.unit;
  const steps = notes.slice(first, first + count).map(note => pitch.read(note)), middle = median(steps), last = count - 1, final = steps[last];
  const question = end === 'question', statement = !question && closesAt(end);
  const made = steps.map((step, k) => {
    const i = first + k;
    if (k === last && (pitch.fixedFinal || question)) return final;
    let v = middle + (step - middle) * (s.flat ?? 1);
    if (s.climb && count > 2) v += inUnits(s.climb) * (Math.min(k, last - 1) / (last - 1) - 0.5);
    if (s.hop && k % 2 === 1) v += inUnits(s.hop);
    if (s.turn?.rise) {
      const [from, size] = i < turn ? [0, turn] : [turn, notes.length - turn];
      v += inUnits(s.turn.rise) * (size > 1 ? (i - from) / (size - 1) - 0.5 : 0);
    }
    if (s.turn) v += i < turn ? inUnits(s.turn.up ?? 0) : -inUnits(s.turn.down ?? 0);
    if (s.reply && i > 0) v -= inUnits(s.reply.down ?? 0);
    if (s.accent && k === 0) v += inUnits(s.accent.up) * accent;
    if (statement && s.hmph && k === last && count > 1) v = middle - inUnits(s.hmph.down) * hmph;
    // no phrase but a question's ends higher than it was written
    return !question && k === last ? Math.min(v, final) : v;
  });
  if (question) for (let k = 0; k < last; k++) made[k] = Math.min(made[k], final - (pitch.whole ? 1 : inUnits(k === last - 1 ? 1.5 : 0.75)));
  for (let k = 0; k < count; k++) move(notes[first + k], steps[k], made[k], pitch);
}
function move(note: ComposedNote, from: number, to: number, pitch: PitchScale): void {
  const was = pitch.whole ? Math.round(from) : from, v = pitch.whole ? Math.round(to) : to;
  if (Math.abs(v - was) < 1e-9) return;
  const ratio = pitch.freqAt(note, v) / pitch.freqAt(note, was);
  note.freq *= ratio; note.endFreq *= ratio;
  if (pitch.whole) { note.degree = v; delete note.grace; }
}
/** Nothing shriller than calm: free pitches all come down together; on a scale the notes above come down step by step, cadences stay. */
function keepUnder(notes: ComposedNote[], phrases: readonly SaidPhrase[], pitch: PitchScale, top: number): void {
  const high = Math.max(...notes.map(note => note.freq));
  if (!pitch.whole) {
    if (high > top) for (const note of notes) { note.freq *= top / high; note.endFreq *= top / high; }
    return;
  }
  const cadences = new Set(phrases.map(p => p.first + p.count - 1));
  notes.forEach((note, i) => {
    if (cadences.has(i)) return;
    for (let n = 0; note.freq > top * 1.001 && n < 12; n++) move(note, note.degree!, note.degree! - 1, pitch);
  });
}

/** Loudness, how it starts and falls away, how bright. */
function shade(notes: ComposedNote[], { first, count, end }: SaidPhrase, s: Saying, turn: number, accent: number, hmph: number): void {
  const closes = closesAt(end), question = end === 'question';
  for (let k = 0; k < count; k++) {
    const i = first + k, note = notes[i], final = closes && k === count - 1;
    note.gain *= at(s.gain, k) * (1 - (s.fade ?? 0) * (count > 1 ? k / (count - 1) : 0));
    if (i === 0 && s.call) note.gain *= s.call.gain ?? 1;
    if (i > 0 && s.reply) note.gain *= s.reply.gain ?? 1;
    if (s.turn) note.gain *= i < turn ? s.turn.front ?? 1 : s.turn.back ?? 1;
    if (s.accent && k === 0) note.gain *= 1 + (s.accent.gain - 1) * accent;
    if (final) note.gain *= s.finalGain ?? 1;
    if (final && s.hmph && !question && count > 1) note.gain *= 1 + (s.hmph.gain - 1) * hmph;
    if (s.attack && i > 0) note.attack = s.attack; // never the first note of the sound: she is heard no later
    const slide = question && k === count - 1 ? 0 : (i === 0 ? s.call?.slide ?? 0 : 0) + (final && !question ? s.finalSlide ?? 0 : 0);
    if (slide) { note.slide = slide; note.endFreq = note.freq * 2 ** (slide / 12); }
    if (s.fall) note.fall = s.fall;
    if (s.dark) note.dark = s.dark;
    if (at(s.hold, k) < DETACHED) { delete note.fromFreq; if (note.bow !== undefined) note.bow = 100_000 + i; }
  }
}
