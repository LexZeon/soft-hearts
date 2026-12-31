// What she is given to write from has a size. When a period has more than fits, every part of it still has its place: long lines are cut first (each to the
// same length), and only when even that is not enough are lines left out, evenly over the whole period, each day keeping some, never its last one
// (docs/claude/2026-12-24-audit-c637-638-recall.md, 5: the last days of a busy week used to be dropped whole). Pure.

/** A line cut shorter than this says nothing any more: then some lines are left out instead. */
const SHORTEST_LINE = 40;
const size = (line: string): number => Array.from(line).length;
export const cutLine = (value: string, max: number): string => { const chars = Array.from(value); return chars.length <= max ? value : chars.slice(0, Math.max(1, max - 1)).join('') + '…'; };

const evenly = <T>(items: readonly T[], count: number): T[] => count >= items.length ? [...items]
  : Array.from({ length: count }, (_, index) => items[count === 1 ? items.length - 1 : Math.round(index * (items.length - 1) / (count - 1))]!);

/** `most` of the lines: every group (a day) has some before any group has many; within a group they are spread over it, its last one kept. */
function choose(lines: readonly string[], most: number, group: ((line: string) => string) | undefined): string[] {
  if (!group) return evenly(lines, most);
  const groups = new Map<string, number[]>();
  lines.forEach((line, index) => { const key = group(line), found = groups.get(key); if (found) found.push(index); else groups.set(key, [index]); });
  if (groups.size >= most) return evenly([...groups.values()], most).map(members => lines[members.at(-1)!]!);
  const share = new Map<number[], number>();
  for (let left = most; left > 0;) for (const members of groups.values()) { const has = share.get(members) ?? 0; if (left > 0 && has < members.length) { share.set(members, has + 1); left--; } }
  return [...groups.values()].flatMap(members => evenly(members, share.get(members) ?? 0)).sort((a, b) => a - b).map(index => lines[index]!);
}

export interface FitOptions {
  /** Lines of the same group are left out before a group loses all of its own. */
  group?(line: string): string;
  /** A first line that says how many are not there (only when some are not). */
  omitted?(count: number): string;
}

/** The lines, in their order, joined by line breaks, at most `maxChars` code points. */
export function fitLines(lines: readonly string[], maxChars: number, options: FitOptions = {}): string {
  if (!lines.length || maxChars <= 0) return '';
  const mostIn = (chars: number) => Math.max(1, Math.floor((chars + 1) / (SHORTEST_LINE + 1)));
  let chars = maxChars, kept = lines, note = '';
  if (lines.reduce((sum, line) => sum + Math.min(size(line), SHORTEST_LINE), 0) > maxChars - (lines.length - 1) && lines.length > mostIn(maxChars)) {
    if (options.omitted) chars -= size(options.omitted(lines.length)) + 1;
    kept = choose(lines, mostIn(chars), options.group);
    note = options.omitted?.(lines.length - kept.length) ?? '';
  }
  const room = (count: number) => chars - (count - 1);
  // The one length every line is cut to: the short ones leave their room to the long ones.
  let left = room(kept.length), cap = Infinity;
  const lengths = kept.map(size).sort((a, b) => a - b);
  for (const [index, length] of lengths.entries()) {
    const share = Math.floor(left / (lengths.length - index));
    if (length > share) { cap = share; break; }
    left -= length;
  }
  const text = kept.map(line => cutLine(line, cap)).join('\n');
  return note ? `${note}\n${text}` : text;
}
