/**
 * I-288: text to a list of sounds and pauses. Language-general on purpose: a Han character, a kana or a hangul syllable is one sound;
 * a word of an alphabetic script is about one sound for every 2.8 letters; only punctuation is read (what kind of pause it is, how the
 * phrase before it ends); a long-vowel mark (ー) stretches the sound before it. Nothing here recognises a word or a language.
 */

export type PhraseEnd = 'comma' | 'period' | 'question' | 'exclaim' | 'trail';
export type Token =
  | { kind: 'syl'; text: string }
  | { kind: 'pause'; seconds: number; end: PhraseEnd | 'space' }
  | { kind: 'extend' };

const SYLLABIC = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
/** What a written word is made of: letters and digits. A combining mark (an accent, a vowel sign) only belongs to the letter it sits on: alone it makes no sound. */
const WORD_BASE = /[\p{L}\p{N}]/u;
const COMBINING_MARK = /\p{M}/u;
const MODIFIER = /\p{Lm}/u;
const HAN = /\p{Script=Han}/u;
/** Letters of an alphabetic word that make up one sound. */
export const GRAPHEMES_PER_SOUND = 2.8;

const PUNCT: Readonly<Record<string, PhraseEnd>> = Object.freeze({
  ',': 'comma', '，': 'comma', '、': 'comma', ';': 'comma', '；': 'comma', ':': 'comma', '：': 'comma', // ui-zh-ok: the marks a reply is read by
  '.': 'period', '。': 'period', '!': 'exclaim', '！': 'exclaim', '?': 'question', '？': 'question', // ui-zh-ok: the marks a reply is read by
  '…': 'trail', '~': 'trail', '～': 'trail', '\n': 'period', // ui-zh-ok: the marks a reply is read by
  '—': 'comma', '―': 'comma', // a dash turns the sentence as a comma does, but hardly stops it (DASH_SECONDS)
});

/**
 * A mark that sits inside one number and is not a pause: a decimal point (3.5), the colon of a time of day (18:45), a thousands comma (12,500).
 * Any other colon, a list, a full stop after a number stay the marks they are.
 */
function insideNumber(mark: string, before: string, after: string): boolean {
  if (mark === '.') return /\d$/.test(before) && /^\d/.test(after);
  if (mark === ':' || mark === '：') return /(?<![\d:：])(?:[01]?\d|2[0-3])$/.test(before) && /^[0-5]\d(?!\d)/.test(after); // ui-zh-ok: the marks a reply is read by
  return mark === ',' && /(?<!\d)\d{1,3}(?:,\d{3})*$/.test(before) && /^\d{3}(?!\d)/.test(after);
}
/** Seconds of silence each kind of mark makes at a calm pace. */
/** A dash: long enough to be heard as a turn. With a comma's stop, one short sentence sounded like two notices (blind listening, 12-26: 4 of 4 pairs). */
export const DASH_SECONDS = 0.08;
export const PAUSE_SECONDS: Readonly<Record<PhraseEnd, number>> = Object.freeze({ comma: 0.17, period: 0.34, question: 0.36, exclaim: 0.3, trail: 0.46 });
/** The short gap between two words. */
export const WORD_GAP_SECONDS = 0.03;

export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  let word = '';
  const flush = () => {
    if (!word) return;
    const n = Math.max(1, Math.round([...graphemes.segment(word)].length / GRAPHEMES_PER_SOUND));
    for (let i = 0; i < n; i++) out.push({ kind: 'syl', text: `${word}#${i}` });
    out.push({ kind: 'pause', seconds: WORD_GAP_SECONDS, end: 'space' });
    word = '';
  };
  for (const { segment: g, index } of graphemes.segment(text)) {
    const ch = String.fromCodePoint(g.codePointAt(0)!);
    if (MODIFIER.test(ch) && !HAN.test(ch) && !word) { out.push({ kind: 'extend' }); continue; }
    if (SYLLABIC.test(ch)) { flush(); out.push({ kind: 'syl', text: g }); continue; }
    if (WORD_BASE.test(ch) || (word && (COMBINING_MARK.test(ch) || ch === "'" || ch === '’'))) { word += g; continue; }
    flush();
    const end = PUNCT[ch];
    if (!end || insideNumber(ch, text.slice(Math.max(0, index - 12), index), text.slice(index + g.length, index + g.length + 4))) continue;
    const last = out[out.length - 1], seconds = ch === '—' || ch === '―' ? DASH_SECONDS : PAUSE_SECONDS[end];
    if (last?.kind === 'pause') { last.seconds = Math.max(last.seconds, seconds); if (last.end === 'space' || end !== 'comma') last.end = end; }
    else out.push({ kind: 'pause', seconds, end });
  }
  flush();
  return out;
}

/** How many sounds a text makes (the same count compose() gives notes, before a long-vowel mark stretches one). */
export const soundCount = (text: string): number => tokenize(text).filter(token => token.kind === 'syl').length;
