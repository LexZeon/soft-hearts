// 她的一天: small text helpers shared by the files of this folder (I-287 step 1a). Pure.
import { spokenLineMax } from '../../foundation/spoken-line';
import type { HerDayLanguage } from './types';

import { squashText } from '../memory-notes/recall';

export { squashText };

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu;
export const charCount = (value: string): number => Array.from(value).length;

/** A string cleaned for storing: control characters out, runs of white space one space, trimmed. Anything that is not a string is ''. */
export function cleanLine(value: unknown): string {
  return typeof value === 'string' ? value.replace(CONTROL, '').replace(/\s+/gu, ' ').trim() : '';
}

/** Whether the text holds one of the phrases (compared squashed, like every text the filter judges). Empty phrases never match. */
export function holdsAny(text: string, phrases: readonly string[]): boolean {
  const squashed = squashText(cleanLine(text));
  return phrases.some(phrase => { const key = squashText(phrase); return key !== '' && squashed.includes(key); });
}

/**
 * How many characters a line of this text may have, by the text itself and never by the language of the card. `base` is the number written for Chinese
 * (12 for a name, 30 for a note ...). A text with Latin letters and no CJK character needs about three times the characters for the same thing
 * (shared/foundation/spoken-line.ts, the same measure the spoken lines use), so it gets `latinMax` (default three times `base`). Any text with a CJK character in it,
 * a Chinese sentence with an English name in it included, is measured as Chinese: counted in characters against `base`, as it always was.
 */
export function lineMax(text: string, base: number, latinMax: number = base * 3): number {
  return spokenLineMax(text, 1) > 1 ? latinMax : base;
}
/** The number an English prompt tells her for a limit written as `base` Chinese characters: what lineMax gives a Latin text. */
export const latinLineMax = (base: number, latinMax: number = base * 3): number => lineMax('a', base, latinMax);
/** Whether the text is within its limit (lineMax). */
export const fitsLine = (text: string, base: number, latinMax?: number): boolean => charCount(text) <= lineMax(text, base, latinMax);
/** Cut to the limit of its own text (lineMax), with an ellipsis. */
export const clipToLine = (text: string, base: number, latinMax?: number): string => clipLine(text, lineMax(text, base, latinMax));

/** Cut to `max` characters with an ellipsis (for what is only shown, never for what is judged). */
export function clipLine(value: string, max: number): string {
  const chars = Array.from(value);
  return chars.length > max ? chars.slice(0, Math.max(1, max - 1)).join('') + '…' : value;
}

/** The JSON object in a model's answer: the first "{" to the last "}" (a code fence or a stray word around it does not matter). Null when there is none or it does not parse. */
export function parseJsonObject(text: unknown): Record<string, unknown> | null {
  if (typeof text !== 'string') return null;
  // A stray brace in the prose around the answer ("empty fields are written {}") must not lose it: try
  // every "{" that looks like the start of an object and keep the longest one that parses to an object.
  let best: { data: Record<string, unknown>; length: number } | null = null;
  let tries = 0;
  for (let start = text.indexOf('{'); start >= 0 && tries < 1000; start = text.indexOf('{', start + 1)) {
    let k = start + 1;
    while (k < text.length && (text[k] === ' ' || text[k] === '\n' || text[k] === '\r' || text[k] === '\t')) k++;
    if (text[k] !== '"' && text[k] !== '}') continue; // "{}" in a sentence can still be the answer's start; a brace inside a word is prose
    tries++;
    const end = matchingBrace(text, start);
    if (end < 0 || (best && end - start <= best.length)) continue;
    try {
      const data: unknown = JSON.parse(text.slice(start, end + 1));
      if (data && typeof data === 'object' && !Array.isArray(data)) best = { data: data as Record<string, unknown>, length: end - start };
    } catch { /* not an object here; keep looking */ }
  }
  return best?.data ?? null;
}

/** The "}" that closes the "{" at `start`, skipping braces inside JSON strings; -1 when it does not close. */
function matchingBrace(text: string, start: number): number {
  let depth = 0, quoted = false, escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') quoted = false;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return i;
  }
  return -1;
}

const HAN = /\p{Script=Han}/gu;
const LATIN = /\p{Script=Latin}/gu;
/** How many Han characters and Latin letters a text has. */
export function scriptCounts(text: string): { han: number; latin: number } {
  return { han: (text.match(HAN) ?? []).length, latin: (text.match(LATIN) ?? []).length };
}
/**
 * Does the text read as written in the card's language? A Chinese card's line needs at least one Han character and no more Latin
 * letters than `slack` times its Han characters (a song title is fine, a whole English sentence is not); an English card's line needs
 * at least one Latin letter and at most 1/slack as many Han characters as Latin letters.
 */
export function inLanguage(text: string, language: HerDayLanguage, slack: number): boolean {
  const { han, latin } = scriptCounts(text);
  return language === 'en' ? latin > 0 && han * slack <= latin : han > 0 && latin <= han * slack;
}
