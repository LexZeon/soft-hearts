// I-309: her marks ⟪said|keep⟫, ⟪said|keep|only=…|ask=40m|beside⟫, ⟪said|done=2⟫ (the body between the brackets). Pure; times are the local clock.
// An option that cannot be read is left out and the words are kept all the same; a mark that is neither a keep nor a done is nothing.
import type { SaidMark } from './interface';
import { SAID_WORDS_KNOBS } from './knobs';

export const SAID_MARK_WORD = 'said';
const MINUTE = 60_000, HOUR = 60 * MINUTE;
/** Only a bar in front of an option it knows ends the one before, so words copied into `only=` may have a bar of their own. */
const OPTION = /[|｜]\s*(?=(?:keep|beside)\s*(?:[|｜]|$)|(?:only|ask|done)\s*[=＝])/iu;

/** `40m`, `2h`, or a clock time (the next one there is); null when it does not read or is further than allowed. */
function askUntil(value: string, now: number): number | null {
  const span = /^(\d{1,4})\s*([mh])$/iu.exec(value), clock = /^([01]?\d|2[0-3])[:：]([0-5]\d)$/u.exec(value);
  let until: number;
  if (span) until = now + Number(span[1]) * (span[2]!.toLowerCase() === 'h' ? HOUR : MINUTE);
  else if (clock) {
    const d = new Date(now), on = (day: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + day, Number(clock[1]), Number(clock[2])).getTime();
    until = on(0) > now ? on(0) : on(1);
  } else return null;
  return until > now && until - now <= SAID_WORDS_KNOBS.askHours * HOUR ? until : null;
}

export function parseSaidMark(body: unknown, now: number): SaidMark | null {
  if (typeof body !== 'string' || !Number.isFinite(now)) return null;
  const [word, ...options] = body.trim().split(OPTION);
  if (word?.trim().toLowerCase() !== SAID_MARK_WORD) return null;
  let keep = false, beside = false;
  const values = new Map<string, string>();
  for (const option of options) {
    const eq = /^(only|ask|done)\s*[=＝]/iu.exec(option);
    if (eq) { const key = eq[1]!.toLowerCase(); if (!values.has(key)) values.set(key, option.slice(eq[0].length).trim()); }
    else if (/^keep/iu.test(option)) keep = true;
    else beside = true;
  }
  const first = (key: string) => values.get(key)?.split(/[|｜]/u)[0]!.trim() ?? '';
  if (!keep) return /^\d{1,2}$/u.test(first('done')) && Number(first('done')) >= 1 ? { kind: 'done', which: Number(first('done')) } : null;
  if (values.has('done')) return null; // both at once says nothing
  return { kind: 'keep', only: values.get('only') || null, ask: askUntil(first('ask'), now), beside };
}

/** What one reply's marks ask for: the first keep, and a few dones. Marks of other kinds are not looked at. */
export function saidMarksIn(bodies: readonly unknown[] | undefined, now: number): { keep: Extract<SaidMark, { kind: 'keep' }> | null; done: number[] } {
  let keep: Extract<SaidMark, { kind: 'keep' }> | null = null;
  const done: number[] = [];
  for (const body of bodies ?? []) {
    const mark = parseSaidMark(body, now);
    if (mark?.kind === 'keep') keep ??= mark;
    else if (mark && done.length < SAID_WORDS_KNOBS.donePerReply && !done.includes(mark.which)) done.push(mark.which);
  }
  return { keep, done };
}

export interface SaidRange { readonly from: number; readonly to: number }
/** The whole message without the blank around it; null when there is nothing in it. */
export function wholeRange(text: string): SaidRange | null {
  const from = text.length - text.trimStart().length, to = text.trimEnd().length;
  return to > from ? { from, to } : null;
}
/** One ends a sentence: a mark of its own, a new line, or a full stop with nothing or a blank after it. */
const endsAt = (text: string, i: number): boolean => /[。！？!?…\n]/u.test(text[i] ?? '') || (text[i] === '.' && (i + 1 >= text.length || /\s/u.test(text[i + 1]!)));
/** The whole sentence (or sentences) a piece stands in, with its own end mark. A message that goes on later (a call: always on a new line) does not change it. */
export function sentenceRange(text: string, piece: SaidRange): SaidRange {
  let { from, to } = piece;
  while (from > 0 && !endsAt(text, from - 1)) from--;
  if (!endsAt(text, to - 1)) { while (to < text.length && !endsAt(text, to)) to++; while (to < text.length && text[to] !== '\n' && endsAt(text, to)) to++; }
  while (from < piece.from && /\s/u.test(text[from]!)) from++;
  while (to > piece.to && /\s/u.test(text[to - 1]!)) to--;
  return { from, to };
}
/** Where the piece she copied stands in the user's words, letter for letter (quotes she put around it aside); null when it is not there. */
export function pieceRange(text: string, only: string): SaidRange | null {
  const bare = /^(?:「([\s\S]*)」|“([\s\S]*)”|"([\s\S]*)")$/u.exec(only);
  for (const piece of [only, bare?.[1] ?? bare?.[2] ?? bare?.[3] ?? '']) {
    const at = piece.trim() ? text.indexOf(piece) : -1;
    if (at >= 0) return { from: at, to: at + piece.length };
  }
  return null;
}
