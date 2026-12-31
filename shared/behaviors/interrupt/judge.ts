/**
 * Who may cut her off: pure judgement of one recognized clip.
 *
 * I-204 (2026-11-23, changing the 11-19 rule that only a clear, complete sentence interrupts): a meaningful short phrase is enough, no filter
 * program; the bar is recognition accuracy.
 *
 * While she is speaking, sound alone (loudness, the call's VAD) never stops her: the microphone only starts listening over her
 * (src/senses/MediaInput.ts). Once the clip's words come back, this decides:
 *   - her own voice leaking back through the speakers (echo): the clip matches the part she is reading (or just read) at least
 *     `echoMatchRatio` (character-level similarity against the best-matching stretch of that text, `echoMatch`) → held;
 *   - otherwise `minChars` (3) or more recognized characters → she stops and it is the user's turn ('chars');
 *   - fewer → held ('fragment', or 'filler' when every character is a filler sound): she keeps talking and the clip is not a turn at all.
 * No phrase list, no filler filter, no loudness or duration gate over her: a recognized character counts as it is ("嗯嗯嗯" is three).
 * While she is not speaking everything passes as before, except a short or quiet filler-only clip in continuous listening (a call,
 * or listening for her name): that is almost always noise recognized as "嗯", so it is held (this is not a barge-in rule).
 * With `attentive` (I-250, off by default, 2-9 and 2-10) two things change while she speaks: a stop word (one or two characters are
 * enough, ../call-listen/stop-call.ts) stops her ('command'), and a clip of filler sounds alone never does, however many; nor does
 * agreement or laughter alone ("对对对", "哈哈哈", ../call-listen/nod.ts) unless she is asking something. Her echo is still first.
 * With `unanswered` (2026-12-26, docs/claude/2026-12-26-help-card-voice.md) her reply to the user has not begun: there is nothing to interrupt, so
 * the user's next word or two are the rest of the same sentence ("我想｜死") and pass. Held back are only her short sound coming back through the
 * microphone (`shortSoundAlike`), and her own words when her voice began while the user was already talking.
 * With `onWay` (docs/claude/2026-12-26-call-onset.md) the clip is what the user began in the moment her voice began: the rest of their own sentence, or
 * her own first words heard back; `judgeOnWay` says which. Not being sure is never worse for the user than being heard over her: a stop word and three
 * characters stop her as always, and a word or two reach the help card unless they are plainly how her reply begins.
 * No I/O, no clock: the host (electron/voice/utterance-gate.ts) gives it the clip's levels, whether she was speaking and her text.
 */
import { INTERRUPT_KNOBS, type InterruptKnobs } from './knobs';
import { isStopCall } from '../call-listen/stop-call';
import { asksNow, isNod } from '../call-listen/nod';
import { numberEcho } from './number-echo';
import { hersIn, restOf } from './beside-her';

export type UtteranceKind = 'empty' | 'filler' | 'words';
export type HeldKind = 'filler' | 'fragment' | 'echo';
/** What interrupted her: recognized characters, or ('command', only with `attentive`) a stop word. 'sentence' remains readable in old journal lines only. */
export type InterruptBy = 'chars' | 'command';
/** The numbers behind a verdict (journal only): recognized characters, and the echo match (null: not compared). */
export interface GateNumbers { chars: number; match: number | null }
export type GateVerdict =
  | ({ pass: true; kind: UtteranceKind; interrupt: InterruptBy | null; /** The clip without the stretches of it that are hers: this is the user's line. */ say?: string } & GateNumbers)
  | ({ pass: false; kind: UtteranceKind; held: HeldKind } & GateNumbers);

/** Filler / backchannel sounds (Chinese characters): only for the not-speaking noise rule. */
const FILLER_CHARS = new Set([...'嗯呃啊哦噢唔额呣嗷哎诶欸']);
/** English fillers, letters possibly drawn out ("hmmm", "ummm"). */
const LATIN_FILLER = /^(?:h+m+|m+h*m*|u+h+m*|u+m+|a+h+|o+h+|e+h+|e+r+m*|h+u+h+|m+h+m+)$/;

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const WORDISH = /[\p{L}\p{N}]/u;

interface Token { text: string; cjk: boolean }
function tokens(text: string): Token[] {
  const out: Token[] = [];
  let word = '';
  const flush = () => { if (word) { out.push({ text: word.toLowerCase(), cjk: false }); word = ''; } };
  for (const char of text.normalize('NFKC')) {
    if (CJK.test(char)) { flush(); out.push({ text: char, cjk: true }); }
    else if (WORDISH.test(char)) word += char;
    else flush();
  }
  flush();
  return out;
}
const isFiller = (token: Token) => token.cjk ? FILLER_CHARS.has(token.text) : LATIN_FILLER.test(token.text);

/** How many recognized characters a clip has (a CJK character counts 1, an English word 2; punctuation and spaces 0; fillers count). */
export function countChars(text: string): number {
  return tokens(typeof text === 'string' ? text : '').reduce((sum, token) => sum + (token.cjk ? 1 : 2), 0);
}

/** What the words of a clip are: nothing, filler sounds only, or words; and how many recognized characters (countChars). */
export function classifyWords(text: string): { kind: UtteranceKind; units: number } {
  const list = tokens(typeof text === 'string' ? text : '');
  if (!list.length) return { kind: 'empty', units: 0 };
  const units = list.reduce((sum, token) => sum + (token.cjk ? 1 : 2), 0);
  return { kind: list.every(isFiller) ? 'filler' : 'words', units };
}

/** What a recognizer writes for one of her short sounds (CALL_FILLER_TEXT) heard back: the sounds, and the bare words it takes them for. */
const ALIKE_CHARS = new Set([...'恩喔呜呀哇嘿哼えぇあぁおぉうんんーっエアオウン어음응아오']);
const ALIKE_LATIN = /^(?:e+[ihny]*|a+[hy]?|o+[hw]?|m+|n+g?|u+[hm]?|w[ou]+|h+(?:ey|uh|oh)|i|yeah|the)$/;
export function shortSoundAlike(text: string): boolean {
  const list = tokens(typeof text === 'string' ? text : '');
  return list.length > 0 && list.every(token => isFiller(token) || (token.cjk ? ALIKE_CHARS.has(token.text) : ALIKE_LATIN.test(token.text)));
}

export interface ClipLevels { peakDb: number; voicedSeconds: number }

/** The loudest point (dBFS) and the voiced time of a clip (16 kHz samples; 20 ms frames over the floor and near its peak). */
export function clipLevels(samples: Float32Array, sampleRate = 16_000, knobs: InterruptKnobs = INTERRUPT_KNOBS): ClipLevels {
  let peak = 0;
  for (const sample of samples) { const value = Math.abs(sample); if (value > peak) peak = value; }
  const frame = Math.max(1, Math.round(sampleRate * 0.02)), gate = Math.max(knobs.voicedFloor, peak * knobs.voicedPeakShare);
  let voiced = 0;
  for (let start = 0; start + frame <= samples.length; start += frame) {
    let energy = 0;
    for (let i = start; i < start + frame; i++) energy += samples[i] * samples[i];
    if (Math.sqrt(energy / frame) >= gate) voiced++;
  }
  return { peakDb: peak > 0 ? Math.max(-120, 20 * Math.log10(peak)) : -120, voicedSeconds: voiced * frame / sampleRate };
}

/** Characters compared, in order (CJK characters and lower-cased letters/digits; no punctuation or spaces). */
const plain = (text: string) => [...tokens(text).map(token => token.text).join('')];
const MAX_CLIP = 160, MAX_HERS = 1_200;

/**
 * I-204 echo match: how well the clip matches the best stretch of her text, 0–1. It is 1 − (the fewest
 * character edits — substitutions, insertions, deletions — that turn the clip into some contiguous stretch of her text) ÷ the clip's
 * length: a sliding window of any width over what she is saying, so a recognizer that got a few of her characters wrong (homophones)
 * still matches. 0 when either side is empty.
 */
export function echoMatch(text: string, herText: string): number {
  if (numberEcho(text, herText, MAX_CLIP, MAX_HERS)) return 1;
  return asWritten(text, herText);
}
// No inference from digits once a caller has already removed e.g. : and %.
function asWritten(text: string, herText: string): number {
  return bestStretch(plain(typeof text === 'string' ? text : ''), plain(typeof herText === 'string' ? herText : ''));
}
/** The same word by word (a CJK character is one): letters are alike by chance far more often than words. */
const wordMatch = (text: string, herText: string): number => numberEcho(text, herText, MAX_CLIP, MAX_HERS) ? 1 : bestStretch(tokens(text).map(token => token.text), tokens(herText).map(token => token.text));
function bestStretch(said: readonly string[], her: readonly string[]): number {
  const clip = said.slice(0, MAX_CLIP), hers = her.slice(-MAX_HERS);
  if (!clip.length || !hers.length) return 0;
  // Approximate substring matching (Sellers): row 0 is all zeros, so the match may start anywhere in her text; the best end is the row minimum.
  let previous = new Array<number>(hers.length + 1).fill(0);
  for (let i = 1; i <= clip.length; i++) {
    const row = new Array<number>(hers.length + 1);
    row[0] = i;
    for (let j = 1; j <= hers.length; j++) row[j] = Math.min(previous[j - 1] + (clip[i - 1] === hers[j - 1] ? 0 : 1), previous[j] + 1, row[j - 1] + 1);
    previous = row;
  }
  const edits = Math.min(...previous);
  return Math.max(0, 1 - edits / clip.length);
}

export interface GateInput {
  /** The recognized words. */
  text: string;
  /** The clip's levels; null when they could not be read (only the not-speaking noise rule uses them). */
  levels: ClipLevels | null;
  /** She is speaking now (only then is there anything to interrupt). */
  overHer: boolean;
  /** Continuous listening (a call, or listening for her name), where noise can be recognized as "嗯". */
  continuous: boolean;
  /** What she is reading now or just read (for the echo check); '' or absent: unknown, no echo check. */
  herText?: string;
  /** I-250 「打电话时更会听」 is on for this call. */
  attentive?: boolean;
  /** Her reply has not begun (then `overHer` is false). `short`: her short sound can be in this clip; `sounding`: her voice began after the user did. */
  unanswered?: { short: boolean; sounding: boolean } | null;
  /** Begun as her voice began. */
  onWay?: OnWayWords | null;
}

/** A clip begun as her voice began, as far as its sound tells (src/voice/voice-call/on-the-way.ts). */
export interface OnWayWords {
  /** By its loudness it is the user's and not her echo. */
  sure: boolean;
  /** Headphones: her voice is not in the microphone at all, so what the words are like says nothing. */
  alone?: boolean;
  /** The barge-in gate took the sound for somebody talking over her as well: whatever that would have come to still does. */
  over?: boolean;
  /** Not sure, but it stands out from her voice right beside it, or from what is usual of her here. */
  clear?: boolean;
  /** Said with the face turned from the screen: for the help card only. */
  aside?: boolean;
  /** An ordinary clip, but her voice can be in it, or be all of it: it was collected beside her, or began in the last of her sound (src/senses/her-in-clip.ts). */
  beside?: boolean;
  /** And it was over while she was still speaking: a word or two over her, though she may be silent by the time they are known. */
  during?: boolean;
  /** Said with T held, she silent for it (src/voice/talk-yield.ts). 'unclear': nobody was heard after her voice had gone, so it can be the last of it. */
  talk?: 'user' | 'unclear';
  /** How what she is saying begins (and, further on, the rest of it: her line before, this one, a little more). */
  herStart: string;
  /** All she has said for as long as a clip can be. Absent: `herStart` is all that is known. */
  herLines?: string;
}

/** How much of her beginning a clip can be, heard back: a word or two are among the first few characters, more (some lost on the way) among all she can have said by then. */
const START_MORE = 4, START_MOST = 14;
/** From this many characters on a clip can be told by its words alone: that much of any line of hers she has just said, nobody else says beside her by chance; and a recognizer makes no whole
 * sentence of its own out of her echo (3192 of them through the real one: none). `SENTENCE`: when the sound says so too; `ALONE`: when the words are all there is. */
const LINE = 4, SENTENCE = 6, ALONE = 10;
/** At most so much of a sentence is alike by chance; and of one told by its words alone, word by word. */
const CHANCE = 0.34, FEW = 0.2;
/** A word or two half like her beginning is not surely the user's (a recognizer mishears one of two characters easily). */
const HALF_ALIKE = 0.5;
/** Nearly every sentence has one of these: alike by it alone ("活了", "怎么了") says nothing. */
const COMMON = /[了的吗呢吧啊呀嘛]/g;
const bare = (text: string): string => { const own = text.replace(COMMON, ''); return plain(own).length ? own : text; };
const halfAlike = (text: string, herStart: string): boolean => asWritten(bare(text), herStart) >= HALF_ALIKE;
/** Her voice heard back up to her first pause, its beginning misheard ("怎么了？" as "再问了"): as many characters as she says there, and the same last one. Shorter than three it proves nothing. */
function sameBeat(text: string, herStart: string): boolean {
  const said = plain(text), hers = plain(/[^\s\p{P}][^\p{P}]*/u.exec(herStart)?.[0] ?? '');
  return said.length >= 3 && said.length === hers.length && said.at(-1) === hers.at(-1);
}
/** What a cough, a sigh, a click of the tongue comes back as: no word, so nothing to answer. The help card may read it all the same. */
const NO_WORD = /^(?:[咳唉啧唔哼嗐哧噗]+|(?:ph?ew|ugh+|ahem|sigh|cough|achoo|(?:tsk ?)+))$/iu;
/** As many characters as nobody says by chance exactly as she begins (headphones that are none after all). */
const HERS_FOR_CERTAIN = 4;

/** A recognizer set to the other language can turn her own words into completely different ones.
 * Only a pure Latin/Han mismatch removes the extra short pass. Mixed speech gives no such evidence. */
function acrossScripts(text: string, reading: string): boolean {
  const script = (line: string) => {
    const letters = line.normalize('NFKC').replace(/[^\p{L}]/gu, '');
    return /^\p{Script=Han}+$/u.test(letters) ? 'han' : /^\p{Script=Latin}+$/u.test(letters) ? 'latin' : null;
  };
  const heard = script(text), spoken = script(reading);
  return heard !== null && spoken !== null && heard !== spoken;
}

/** Whose the words begun as her voice began are, and what comes of them. Null: the user's, as if she had not begun. */
function judgeOnWay(way: OnWayWords, input: GateInput, kind: UtteranceKind, chars: number, knobs: InterruptKnobs): GateVerdict | null {
  const text = input.text, own = plain(text).length, start = plain(way.herStart).slice(0, own < knobs.minChars ? own + START_MORE : Math.max(own + START_MORE, START_MOST)).join('');
  const whole = own >= LINE ? echoMatch(text, way.herStart) : 0, exact = Math.max(asWritten(text, start), way.sure ? 0 : whole), match = Math.round(exact * 100) / 100, alike = exact >= knobs.echoMatchRatio;
  const hold = (held: HeldKind): GateVerdict => ({ pass: false, kind, held, chars, match });
  const done = !!way.over && !input.overHer && !input.unanswered; // she has finished by now: an ordinary line of theirs
  if (kind === 'filler') return done ? null : hold('filler');
  // A nod, a cough: nothing of a sentence, but it may be the answer to what she asked on the help card's behalf.
  const nod = isNod(text), taken = done || (!!way.over && chars >= knobs.minChars && (!input.attentive || !nod || asksNow(way.herStart)));
  if (!taken && (nod || shortSoundAlike(text) || NO_WORD.test(text.normalize('NFKC').replace(/[^\p{L}\p{N} ]/gu, '').trim()))) return hold(alike && !way.sure ? 'echo' : 'fragment');
  if (way.sure && way.alone) return alike && chars >= HERS_FOR_CERTAIN ? hold('fragment') : null;
  // Surely the user's by the sound and hers by the words: no turn of it (she would go on being stopped by herself), and never kept from the card.
  if (way.sure && !sameBeat(text, way.herStart) && withoutHer(text, way.herStart).some(rest => plain(rest).length >= knobs.minChars && !isNod(rest) && echoMatch(bare(rest), plain(way.herStart).join('')) === 0)) return null; // her voice beside theirs: "那等一下们先" as she says "那我们先"
  if (alike) return hold(!way.sure && asWritten(bare(text), start) >= knobs.echoMatchRatio ? 'echo' : 'fragment');
  const half = halfAlike(text, start) || sameBeat(text, way.herStart);
  if (way.sure && !half) return null;
  if (way.aside) return hold('fragment');
  // Not sure: as it would be over her. What is half like her stops her only when the barge-in gate heard somebody as well.
  const pass = (interrupt: InterruptBy): GateVerdict => ({ pass: true, kind, interrupt: input.overHer ? interrupt : null, chars, match });
  if ((way.clear ? own >= SENTENCE : chars >= ALONE && wordMatch(text, way.herStart + '。' + (way.herLines ?? '')) <= FEW) && plain(way.herStart).length && whole <= CHANCE && !half) return pass('chars'); // a sentence with nothing of hers in it: somebody else is speaking
  if (input.attentive && isStopCall(text) && (way.over || !halfAlike(text, start))) return pass('command');
  // Over her, the quiet gate can deliver a clear, short line without the loud gate firing.
  // Even two substitutions in her own 3 / 4 / 5 sounds leave at least 1 / 2 / 3 matches.
  if (way.clear && input.overHer && start && !half && Math.min(own, chars) >= knobs.minChars && own < SENTENCE) {
    const limit = own < LINE ? 0 : CHANCE;
    if (!acrossScripts(text, way.herStart) && echoMatch(text, way.herStart) <= limit && (!way.herLines || echoMatch(text, way.herLines) <= limit)) return pass('chars');
  }
  return done || (chars >= knobs.minChars && !!way.over) ? pass('chars') : hold('fragment');
}

/** How many of her characters (or words) can stick to a clip on either side. */
const STUCK = 3;
/**
 * The clip without what of her beginning may be stuck to it: her voice is in the microphone beside the user's, so 「活了」 comes back as 「嗯活了」 or
 * 「怎活了」. For the help card's reading only (shared/safety/spoken.ts `readWithout`).
 */
export function withoutHer(text: string, herStart: string): string[] {
  const said = tokens(text), hers = tokens(herStart).slice(0, START_MOST).map(token => token.text), out = new Set<string>();
  const run = (part: readonly Token[]) => hers.some((_, at) => part.every((token, i) => hers[at + i] === token.text));
  const words = (part: readonly Token[]) => part.map((token, i) => (i && !token.cjk ? ' ' : '') + token.text).join('');
  for (let head = 0; head <= STUCK; head++) for (let tail = 0; tail <= STUCK; tail++) {
    if (!(head + tail) || head + tail >= said.length) continue;
    if ((!head || run(said.slice(0, head))) && (!tail || run(said.slice(-tail)))) out.add(words(said.slice(head, said.length - tail)));
  }
  return [...out];
}

/**
 * Too short for `LINE`, and exactly how a phrase of hers begins or ends, or all of it: her voice in the microphone is cut at her pauses, and when she is silent
 * by the time its words are known nothing else tells. Louder than her echo was (`clear`) it takes three characters: two of them are a common answer.
 */
function hersCut(text: string, way: OnWayWords, chars: number): boolean {
  const said = plain(text).join('');
  return chars >= (way.clear ? 3 : 2) && (way.herStart + '。' + (way.herLines ?? '')).split(/[\p{P}\n]+/u).some(phrase => { const hers = plain(phrase).join(''); return hers.startsWith(said) || hers.endsWith(said); });
}

/** Her stretches in it (from `LINE` characters on), and what is left of it: null when there are none, '' when what is left is nobody's words. */
function besideHer(text: string, way: OnWayWords, knobs: InterruptKnobs): string | null {
  const said = tokens(text), hers = [...new Set([way.herStart, way.herLines ?? ''])].filter(Boolean).map(line => tokens(line).map(token => token.text));
  const mine = said.map(() => false);
  for (const line of hers) hersIn(said.map(token => token.text), line).forEach((is, i) => { mine[i] ||= is; });
  if (mine.filter(Boolean).length < LINE) return null;
  const parts = restOf(said, mine).map(part => part.map((token, i) => (i && !token.cjk ? ' ' : '') + token.text).join(''));
  return parts.filter(part => countChars(part) >= knobs.minChars && !isNod(part) && hers.every(line => asWritten(bare(part), line.join('')) < HALF_ALIKE)).join('，');
}

/**
 * T is held: the user says so themselves, so what is like her words is theirs too (they may well repeat them), but for a clip in which nobody was
 * heard once she was silent: at most half a sentence of hers fits in there. Over her reply the usual rule: three characters, or a stop word. A stop
 * word is always the user's: stopping once too often, for a late echo of hers that is one, is better than going on when told to stop.
 */
function judgeTalk(way: OnWayWords, input: GateInput, kind: UtteranceKind, chars: number, knobs: InterruptKnobs): GateVerdict {
  const hers = input.herText || way.herLines || way.herStart, exact = way.talk === 'unclear' && hers ? echoMatch(input.text, hers) : null, match = exact === null ? null : Math.round(exact * 100) / 100;
  if (isStopCall(input.text)) return { pass: true, kind, interrupt: input.overHer ? 'command' : null, chars, match };
  if (exact !== null && exact >= knobs.echoMatchRatio) return { pass: false, kind, held: 'echo', chars, match };
  if (!input.overHer) return { pass: true, kind, interrupt: null, chars, match };
  if (chars >= (way.talk === 'unclear' && !hers ? SENTENCE : knobs.minChars)) return { pass: true, kind, interrupt: 'chars', chars, match };
  return { pass: false, kind, held: kind === 'filler' ? 'filler' : 'fragment', chars, match };
}

/** The decision for one recognized clip (see the file comment). */
export function judgeUtterance(input: GateInput, knobs: InterruptKnobs = INTERRUPT_KNOBS): GateVerdict {
  const { kind, units: chars } = classifyWords(input.text), levels = input.levels;
  if (kind === 'empty') return { pass: true, kind, interrupt: null, chars, match: null };
  if (input.onWay?.talk) return judgeTalk(input.onWay, input, kind, chars, knobs);
  if (input.onWay && !input.onWay.alone && kind === 'words') {
    // Stretches of it are what she has just said. Something is left that nobody says by chance: that is the user's line, judged as if it alone had been heard. Nothing: her echo.
    const way = input.onWay;
    // Compare the intact line first: the common suffix can otherwise be stripped,
    // leaving just a price in another spelling to take for a new user turn.
    const same = numberEcho(input.text, way.herLines || way.herStart, MAX_CLIP, MAX_HERS);
    if (same && !way.sure && input.overHer)
      return { pass: false, kind, held: 'echo', chars, match: 1 };
    const rest = besideHer(input.text, way, knobs), exact = same ? 1 : asWritten(input.text, way.herLines || way.herStart);
    if (rest && !(way.beside && way.clear)) { const verdict = judgeUtterance({ ...input, text: rest }, knobs); return verdict.pass ? { say: rest, ...verdict } : verdict; }
    if (!way.sure && (rest === '' || (way.beside && plain(input.text).length >= LINE && exact >= knobs.echoMatchRatio))) return { pass: false, kind, held: 'echo', chars, match: Math.round(exact * 100) / 100 };
    if (way.beside && hersCut(input.text, way, chars)) return { pass: false, kind, held: way.clear ? 'fragment' : 'echo', chars, match: 1 }; // louder: the help card reads it
    if (way.beside && sameBeat(input.text, way.herStart)) return { pass: false, kind, held: 'fragment', chars, match: Math.round(exact * 100) / 100 }; // ("怎么了？" as "再问了"): it may be theirs, so the card reads it
    if (way.beside && way.during && chars < knobs.minChars && !(input.attentive && isStopCall(input.text))) return { pass: false, kind, held: 'fragment', chars, match: Math.round(exact * 100) / 100 };
  }
  const way = input.onWay?.beside ? null : input.onWay ?? null, theirs = way && judgeOnWay(way, input, kind, chars, knobs);
  if (theirs) return theirs;
  if (way?.alone && (input.unanswered || !input.overHer)) return { pass: true, kind, interrupt: null, chars, match: null };
  if (input.overHer) {
    const exact = input.herText ? (way?.alone ? asWritten : echoMatch)(input.text, input.herText) : null, match = exact === null ? null : Math.round(exact * 100) / 100;
    if (exact !== null && exact >= knobs.echoMatchRatio && !way?.alone) return { pass: false, kind, held: way ? 'fragment' : 'echo', chars, match };
    if (input.attentive && (kind === 'filler' || (isNod(input.text) && !asksNow(input.herText ?? '')))) return { pass: false, kind, held: 'filler', chars, match };
    if (input.attentive && isStopCall(input.text)) return { pass: true, kind, interrupt: 'command', chars, match };
    if (chars >= knobs.minChars) return { pass: true, kind, interrupt: 'chars', chars, match };
    return { pass: false, kind, held: kind === 'filler' ? 'filler' : 'fragment', chars, match };
  }
  if (input.unanswered?.short && shortSoundAlike(input.text)) return { pass: false, kind, held: 'filler', chars, match: null };
  if (input.unanswered?.sounding && input.herText && chars >= knobs.minChars) {
    const match = echoMatch(input.text, input.herText);
    if (match >= knobs.echoMatchRatio) return { pass: false, kind, held: 'echo', chars, match: Math.round(match * 100) / 100 };
  }
  if (kind === 'filler' && input.continuous && levels && (levels.voicedSeconds < knobs.fillerMinVoicedSeconds || levels.peakDb < knobs.fillerMinPeakDb))
    return { pass: false, kind, held: 'filler', chars, match: null };
  return { pass: true, kind, interrupt: null, chars, match: null };
}
