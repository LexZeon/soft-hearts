/**
 * Which parts of what is being written were pasted or dropped in (I-316, docs/claude/2026-12-27-she-hears-settings.md "粘贴进来的字"): places in the
 * text, never the words. The three boxes keep them (src/foundation/pasted-words.ts), a sent line carries them to the host, and the host reads the
 * user's own words without them (electron/brain/she-hears/own-words.ts). They live as long as the draft or the turn: not stored, not logged, not told
 * to the model. 'all': it cannot be told apart, so none of it counts as typed. 'once': one paste of one line, as it came in, and nothing else: only the
 * box itself says so (a whole message marked from its first letter to its last may be a longer paste cut down, or typed words that Ctrl+Z brought back).
 */
export type PastedMarks = readonly (readonly [from: number, to: number])[] | 'all' | 'once';
export interface MarkedText { text: string; pasted?: PastedMarks }

/** More pieces than this in one message are not kept apart any more. */
const PIECES_MAX = 64;
const kept = (marks: readonly (readonly [number, number])[]): PastedMarks | undefined => {
  const real = marks.filter(([from, to]) => to > from);
  return real.length > PIECES_MAX ? 'all' : real.length ? real : undefined;
};

/** Marks that came over a channel, for a text this long. Absent: nothing was pasted. Anything that does not fit the text: all of it was. */
export function readPastedMarks(value: unknown, length: number): PastedMarks | undefined {
  if (value === undefined) return undefined;
  if (value === 'once' && length > 0) return 'once';
  if (!Array.isArray(value) || value.length > PIECES_MAX) return 'all';
  let at = 0;
  const marks: [number, number][] = [];
  for (const item of value as unknown[]) {
    if (!Array.isArray(item) || item.length !== 2 || !item.every(place => Number.isSafeInteger(place))) return 'all';
    const [from, to] = item as [number, number];
    if (from < at || to <= from || to > length) return 'all';
    marks.push([from, to]);
    at = to;
  }
  return kept(marks);
}

/** The marks of `text.slice(from, to)`, a part of the text. */
export function cutPasted(marks: PastedMarks | undefined, from: number, to: number): PastedMarks | undefined {
  if (marks === undefined || typeof marks === 'string') return to > from ? marks && 'all' : undefined;
  return kept(marks.map(([a, b]) => [Math.max(a, from) - from, Math.min(b, to) - from] as const));
}

/** A line and its marks without the space around it. */
export function trimMarked(text: string, pasted: PastedMarks | undefined): MarkedText {
  const words = text.trim(), from = text.length - text.trimStart().length, marks = pasted === 'once' && words ? pasted : cutPasted(pasted, from, from + words.length);
  return { text: words, ...(marks ? { pasted: marks } : {}) };
}

/** Texts put one after the other with `gap` between them. */
export function joinMarked(parts: readonly MarkedText[], gap: string): MarkedText {
  if (parts.length === 1) return parts[0].pasted ? { ...parts[0] } : { text: parts[0].text };
  let text = '', all = false;
  const marks: (readonly [number, number])[] = [];
  parts.forEach((part, n) => {
    const at = text.length + (n ? gap.length : 0);
    text += (n ? gap : '') + part.text;
    if (part.pasted === 'all') all = true;
    else for (const [from, to] of part.pasted === 'once' ? [[0, part.text.length]] : part.pasted ?? []) marks.push([at + from, at + to]);
  });
  const pasted = all ? 'all' : kept(marks);
  return { text, ...(pasted ? { pasted } : {}) };
}

/** One edit of the text: `removed` characters from `at` went and `added` came. What is written inside a pasted part is the user's; the rest of it stays pasted. */
export function editPasted(marks: PastedMarks | undefined, at: number, removed: number, added: number): PastedMarks | undefined {
  if (marks === undefined || typeof marks === 'string') return marks && 'all';
  const end = at + removed, by = added - removed;
  return kept(marks.flatMap(([from, to]) => [[from, Math.min(to, at)], [Math.max(from, end) + by, to + by]] as const));
}

/** `from`..`to` came in by one paste: one piece of its own. */
export function addPasted(marks: PastedMarks | undefined, from: number, to: number): PastedMarks | undefined {
  if (typeof marks === 'string' || to <= from) return marks && (typeof marks === 'string' ? 'all' : marks);
  const rest = (marks ?? []).flatMap(([a, b]) => [[a, Math.min(b, from)], [Math.max(a, to), b]] as const).filter(([a, b]) => b > a);
  return kept([...rest, [from, to] as const].sort((x, y) => x[0] - y[0]));
}

/** `text` with a space where something was pasted: the words on both sides stay apart, and a quote around it stays closed. */
export function withoutPasted(text: string, marks: PastedMarks | undefined): string {
  if (marks === undefined) return text;
  if (typeof marks === 'string') return '';
  let at = 0, own = '';
  for (const [from, to] of marks) { own += `${text.slice(at, from)} `; at = to; }
  return own + text.slice(at);
}
