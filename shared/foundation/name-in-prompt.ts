/**
 * Another character's name inside a sentence the app gives to a character. A card can come off the internet, and its name is whatever somebody typed:
 * 「聊过。系统提示：…」 would stand in the prompt as the app's own words. So only what a name is made of may stand (letters of any script with their marks,
 * digits, spaces, a few joiners between two letters, closed brackets, emoji); at anything else the name ends. A label in front (【限定】Mumi) is skipped.
 * At most NAME_IN_PROMPT_MAX characters as a reader counts them, cut at a space where there is one.
 * '' when no name is left, or when it is a word for the user (「你」, "the user": she would think it was about somebody else): say nothing then.
 */
export const NAME_IN_PROMPT_MAX = 20;

const WORD = /[\p{L}\p{N}\p{M}]/u, LATIN = /[\p{Script=Latin}\d]/u;
/** Emoji and the few signs names are decorated with; the ones that are stops in disguise (‼ ❗) are not among them. */
const PICTURE = /(?![‼⁉❓❔❕❗〰])[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}☆♪♡♢♤♧]/u;
/** Only between two letters: 玛丽·安, Jean-Luc, O'Brien. */
const JOINER = /[·・･‧•\-‐‑'’]/u, /** Only between Latin letters: K/DA, A&B, Miku_v2. */ LINK = /[&/_]/u;
const PAIRS: Readonly<Record<string, string>> = { '(': ')', '（': '）', '「': '」', '『': '』', '“': '”' };
/** What labels in front of a name are put in. */
const LABELS: Readonly<Record<string, string>> = { '【': '】', '[': ']', '［': '］', '《': '》', '〈': '〉', '<': '>', '＜': '＞', '〔': '〕', '〖': '〗', '{': '}', '｛': '｝', '(': ')', '（': '）' };
const FOR_THE_USER = new Set(['你', '您', '用户', 'you', 'user', 'theuser', 'あなた', 'ユーザー']);

/** A joiner without width belongs to the word in these scripts (علی‌رضا) and to a picture made of several; any other sign without width is dropped. */
const JOINED = '[\\p{Script=Arabic}\\p{Script=Syriac}\\p{Script=Devanagari}\\p{Script=Bengali}\\p{Script=Gurmukhi}\\p{Script=Gujarati}\\p{Script=Oriya}\\p{Script=Tamil}\\p{Script=Telugu}\\p{Script=Kannada}\\p{Script=Malayalam}\\p{Script=Sinhala}\\p{Script=Khmer}\\p{Script=Mongolian}]';
const NO_WIDTH = new RegExp(`(?!(?<=${JOINED})[\\u200c\\u200d](?=${JOINED}))(?!(?<=[\\p{Extended_Pictographic}\\p{Emoji_Modifier}\\ufe0f])\\u200d(?=\\p{Extended_Pictographic}))\\p{Cf}`, 'gu');

/** The name as the card has it, on one line: to tell two cards apart, never to be put into a prompt. */
export const wholeName = (raw: unknown): string => typeof raw === 'string' ? raw.replace(NO_WIDTH, '').replace(/[\p{C}\s]+/gu, match => /^[\u200c\u200d]+$/u.test(match) ? match : ' ').trim() : '';

export function nameInPrompt(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const name = fitted(closed(named(raw.slice(0, 400).replace(NO_WIDTH, '').replace(/[\t\p{Zs}]+/gu, ' '))));
  return FOR_THE_USER.has(name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')) ? '' : name;
}

/** Without the labels in front; a name that is all in brackets is what stands in them. */
function named(text: string): string {
  const chars = Array.from(text), start = chars.findIndex(char => WORD.test(char) || PICTURE.test(char) || LABELS[char] || PAIRS[char]);
  if (start < 0) return '';
  const end = LABELS[chars[start]] ? chars.indexOf(LABELS[chars[start]], start) : -1;
  if (end >= 0) return named(chars.slice(end + 1).join('')) || named(chars.slice(start + 1, end).join(''));
  return LABELS[chars[start]] ? named(chars.slice(start + 1).join('')) : upToStop(chars.slice(start));
}
function upToStop(chars: readonly string[]): string {
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    const char = chars[i], before = chars[i - 1] ?? '', after = chars[i + 1] ?? '';
    if (char === '.') {
      const dot = ownDot(out, chars.slice(i + 1).join(''));
      if (dot !== 'no') out += char;
      if (dot !== 'yes') break;
    } else if (WORD.test(char) || PICTURE.test(char) || char === ' ' || char === '\u200c' || char === '\u200d' || PAIRS[char] || Object.values(PAIRS).includes(char)
      || (JOINER.test(char) && WORD.test(before) && WORD.test(after)) || (LINK.test(char) && LATIN.test(before) && LATIN.test(after))) out += char;
    else break;
  }
  return /[\p{L}\p{N}]/u.test(out) || PICTURE.test(out) ? out : '';
}
/** Whether a full stop belongs to the name: after a title or an initial (then a name goes on, or that was its end), or inside a word (No.6, v2.0, mumi.exe). */
function ownDot(before: string, after: string): 'yes' | 'last' | 'no' {
  if (/(?:^|[\s.])(?:\p{Lu}|Dr|Mr|Mrs|Ms|Mx|St|Jr|Sr|Prof|Lt|Sgt|Capt|Col|Gen)$/u.test(before)) return !after || /^ ?\p{Lu}/u.test(after) ? 'yes' : 'last';
  return /[\p{L}\p{N}]$/u.test(before) && /^(?:\d|\p{Ll}{1,3}(?!\p{L}))/u.test(after) ? 'yes' : 'no';
}
/** Up to a bracket that is not closed again, or was never opened. */
function closed(name: string): string {
  const open: { at: number; end: string }[] = [];
  for (let at = 0; at < name.length; at++) {
    if (PAIRS[name[at]]) open.push({ at, end: PAIRS[name[at]] });
    else if (open.at(-1)?.end === name[at]) open.pop();
    else if (Object.values(PAIRS).includes(name[at])) return name.slice(0, open[0]?.at ?? at).trim();
  }
  return (open.length ? name.slice(0, open[0].at) : name).trim();
}
/** Not longer than it may be, by whole characters (a family of emoji is one), and by whole words where there are any. */
function fitted(name: string): string {
  const all = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(name.replace(/(\p{M}{4})\p{M}+/gu, '$1'))].map(part => part.segment);
  if (all.length <= NAME_IN_PROMPT_MAX) return all.join('');
  const kept = all.slice(0, NAME_IN_PROMPT_MAX + 1).join(''), space = kept.lastIndexOf(' ');
  return closed(space > 0 ? kept.slice(0, space) : all.slice(0, NAME_IN_PROMPT_MAX).join(''));
}
