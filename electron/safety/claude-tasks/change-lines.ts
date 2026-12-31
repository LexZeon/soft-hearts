// Where two texts differ, and what of it stands on a row: shared by the preview of a change (./change-preview.ts) and its whole text (./change-full.ts).
// Pure text, no file is read here.
import { previewNote } from '../../../shared/foundation/task-preview-notes';
import { plain } from './hidden-characters';

/** Characters of a whole preview, and of one page of the whole text. */
export const PREVIEW_CHARS = 6_000;
/** Unchanged characters kept around a change inside a long line. */
const CONTEXT = 40;
const LONG_LINE = 200;
/** Above this many cells the two sides are not compared line by line; the middle is one block. */
const COMPARE_CELLS = 4_000_000;

/** Lines of a text; a final newline does not start another line. */
export const textLines = (value: string): string[] => value ? value.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n') : [];
/** Cut without splitting a character written as two code units. */
export const cut = (value: string, length: number): string => value.slice(0, /[\ud800-\udbff]/.test(value[length - 1] ?? '') ? length - 1 : length);

export type Side = 'removed' | 'added';
/** One line of the preview: `text` is what there is to show of it, `inside` that unchanged ends were left out, `raw` the line as the file has it. */
export interface Line { text: string; inside: boolean; raw: string }
/** Nothing on it but blanks (a character that hides is written out in `text`, so a line of those is not empty). */
export const isBlank = (line: Line): boolean => !/\S/.test(line.text);
export interface Hunk { at: number; removed: Line[]; added: Line[]; gap: number }
/** One change with its own title; `numbered` when the lines are those of the whole file. */
export interface Change { title: string; before: string; after: string; numbered?: boolean }
/** One change with the places where it differs. */
export interface Part { title: string; numbered: boolean; breaksOnly: boolean; hunks: Hunk[] }

/** Which lines stay, as the length of the common tail from every pair of positions. */
function commonTails(a: readonly string[], b: readonly string[]): (i: number, j: number) => number {
  const width = b.length + 1, table = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--)
    table[i * width + j] = a[i] === b[j] ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
  return (i, j) => table[i * width + j];
}

/** A long line that changed inside shows the part that changed, with a little around it: two long lines cut after the same beginning say nothing. */
function pair(before: string | undefined, after: string | undefined): [Line | null, Line | null] {
  const whole = (value: string | undefined): Line | null => value === undefined ? null : { text: plain(value), inside: false, raw: value };
  if (before === undefined || after === undefined || (before.length <= LONG_LINE && after.length <= LONG_LINE)) return [whole(before), whole(after)];
  const shorter = Math.min(before.length, after.length);
  let head = 0, tail = 0;
  while (head < shorter && before[head] === after[head]) head++;
  while (tail < shorter - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  const from = head > CONTEXT * 2 ? head - CONTEXT : 0, back = tail > CONTEXT * 2 ? tail - CONTEXT : 0;
  if (!from && !back) return [whole(before), whole(after)];
  const part = (value: string): Line => ({ text: plain(`${from ? '…' : ''}${value.slice(from, value.length - back)}${back ? '…' : ''}`), inside: true, raw: value });
  return [part(before), part(after)];
}

function hunksOf(before: string, after: string): Hunk[] {
  const a = textLines(before), b = textLines(after);
  let head = 0, tail = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const old = a.slice(head, a.length - tail), next = b.slice(head, b.length - tail);
  const hunks: { at: number; removed: string[]; added: string[]; gap: number }[] = [];
  if (old.length * next.length > COMPARE_CELLS || !old.length || !next.length) hunks.push({ at: head + 1, removed: old, added: next, gap: 0 });
  else {
    const left = commonTails(old, next);
    let gap = 0, open = false;
    for (let i = 0, j = 0; i < old.length || j < next.length;) {
      if (i < old.length && j < next.length && old[i] === next[j]) { i++; j++; gap++; open = false; continue; }
      if (!open) { hunks.push({ at: head + j + 1, removed: [], added: [], gap }); gap = 0; open = true; }
      const now = hunks[hunks.length - 1];
      if (i < old.length && (j >= next.length || left(i + 1, j) >= left(i, j + 1))) now.removed.push(old[i++]);
      else now.added.push(next[j++]);
    }
  }
  return hunks.filter(hunk => hunk.removed.length || hunk.added.length).map(hunk => {
    const removed: Line[] = [], added: Line[] = [];
    for (let i = 0; i < Math.max(hunk.removed.length, hunk.added.length); i++) {
      const [was, will] = pair(hunk.removed[i], hunk.added[i]);
      if (was) removed.push(was);
      if (will) added.push(will);
    }
    return { at: hunk.at, removed, added, gap: hunk.gap };
  });
}

export const partOf = (change: Change): Part => { const hunks = hunksOf(change.before, change.after);
  return { title: change.title, numbered: change.numbered === true, breaksOnly: !hunks.length && change.before !== change.after, hunks }; };

/** What stands on one row: a line, or a stretch of empty ones (one empty line in between is drawn as it is). */
export interface Row { hunk: number; lines: number; line?: Line; text?: string }
export function rowsOf(hunks: readonly Hunk[], side: Side): Row[] {
  const rows: Row[] = [], sign = side === 'added' ? '+' : '-';
  for (const [hunk, { [side]: lines }] of hunks.entries()) for (let i = 0; i < lines.length;) {
    let blanks = 0;
    while (i + blanks < lines.length && isBlank(lines[i + blanks])) blanks++;
    if (!blanks) rows.push({ hunk, lines: 1, line: lines[i] });
    else rows.push({ hunk, lines: blanks, text: blanks === 1 && !lines[i].text ? `${sign} ` : previewNote(side === 'added' ? 'addedBlank' : 'removedBlank', blanks) });
    i += blanks || 1;
  }
  return rows;
}
