// What the user sees before allowing a task to change a file (2026-12-25 readings, channel 1). What will be written comes first: it takes the
// room it needs, and the removed lines get what is left, so new text is never pushed out of the preview by the old text above it. How many
// lines go and come is always said, and whatever is left out is named: which side, which end, how much. Empty lines are counted, not listed, so
// they push nothing out; what is not listed can be opened page by page (./change-full.ts). Pure text, no file is read here.
import { previewNote } from '../../../shared/foundation/task-preview-notes';
import { fullChange } from './change-full';
import { PREVIEW_CHARS, cut, isBlank, partOf, rowsOf, type Change, type Hunk, type Part, type Row, type Side } from './change-lines';
export { PREVIEW_CHARS, type Change } from './change-lines';

/** Lines with something on them shown on each side of one change, and of a whole preview. */
const PREVIEW_LINES = 24;
/** The same with the empty stretches between them, each one row. */
const PREVIEW_ROWS = PREVIEW_LINES * 2;
/** A removed line never needs more than this; the room is for what will be written. */
const REMOVED_LINE = 400;
/** Of the room, what the removed side can always have (when it needs it). */
const REMOVED_SHARE = 1 / 6;

/** `room` over `needs`: everyone gets what they need until the even share is less than that. */
function share(needs: readonly number[], room: number): number[] {
  const given = needs.map(() => 0);
  let left = Math.max(0, room), open = needs.map((_, index) => index).filter(index => needs[index] > 0);
  while (open.length && left >= 1) {
    const each = left / open.length, small = open.filter(index => needs[index] <= each);
    if (!small.length) { for (const index of open) given[index] = Math.floor(each); break; }
    for (const index of small) { given[index] = needs[index]; left -= needs[index]; }
    open = open.filter(index => !small.includes(index));
  }
  return given;
}

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const countOf = (hunks: readonly Hunk[], side: Side) => sum(hunks.map(hunk => hunk[side].length));
/** A place where only empty lines come or go: counted, never listed, so a hundred of them take no room from the one that says something. */
const onlyBlank = (hunk: Hunk): boolean => hunk.removed.every(isBlank) && hunk.added.every(isBlank);

/** The rows the preview has a place for: so many lines that say something, with the empty stretches around them. */
function firstRows(rows: readonly Row[]): Row[] {
  let said = 0, end = 0;
  while (end < rows.length && end < PREVIEW_ROWS && !(rows[end].line && said === PREVIEW_LINES)) { if (rows[end].line) said++; end++; }
  return rows.slice(0, end);
}
const need = (row: Row, side: Side) => row.line ? (side === 'removed' ? Math.min(row.line.text.length, REMOVED_LINE) : row.line.text.length) + 3 : row.text!.length + 1;
const needOf = (hunks: readonly Hunk[], side: Side) => sum(firstRows(rowsOf(hunks, side)).map(row => need(row, side)));

/** What one side of one change shows for the room it got, by place; the notes say what it does not, `short` how many lines that say something are missing or cut. */
function shown(hunks: readonly Hunk[], side: Side, room: number): { texts: string[][]; notes: string[]; short: number; inside: boolean } {
  const rows = rowsOf(hunks, side), first = firstRows(rows), given = share(first.map(row => need(row, side)), room);
  const texts: string[][] = hunks.map(() => []);
  let clipped = 0, missing = 0, done = 0, inside = false;
  for (const [index, row] of first.entries()) {
    if (!row.line) {
      if (given[index] < row.text!.length + 1) break;
      texts[row.hunk].push(row.text!);
    } else {
      const whole = row.line.text, text = given[index] < whole.length + 3 ? cut(whole, Math.max(0, given[index] - 4)) : whole;
      if (!text) break; // no room for this line: it counts as not shown
      if (text !== whole) { clipped++; missing += whole.length - text.length; }
      inside ||= row.line.inside;
      texts[row.hunk].push(`${side === 'added' ? '+' : '-'} ${text}${text === whole ? '' : '…'}`);
    }
    done++;
  }
  const rest = rows.slice(done), left = sum(rest.map(row => row.lines));
  return { texts, inside, short: clipped + rest.filter(row => row.line).length, notes: [
    ...(clipped ? [previewNote(side === 'added' ? 'addedClipped' : 'removedClipped', clipped, missing)] : []),
    ...(left ? [previewNote(side === 'added' ? 'addedLeft' : 'removedLeft', left)] : []),
  ] };
}

/** The text of a preview, how many lines of each side it does not show whole, and whether something else was left out of it (places with only empty lines, unchanged ends). */
interface Rendered { text: string; added: number; removed: number; folded: boolean }

function render(lead: string, changes: readonly Part[], room: number): Rendered {
  const kinds = changes.map(change => change.hunks.filter(hunk => !onlyBlank(hunk)));
  const added = kinds.map(hunks => needOf(hunks, 'added')), removed = kinds.map(hunks => needOf(hunks, 'removed'));
  const kept = Math.min(sum(removed), Math.floor(room * REMOVED_SHARE));
  const forAdded = share(added, room - kept), forRemoved = share(removed, room - sum(forAdded));
  const out = lead ? [lead] : [], result: Rendered = { text: '', added: 0, removed: 0, folded: false };
  for (const [index, { title, numbered, breaksOnly, hunks }] of changes.entries()) {
    const gone = countOf(hunks, 'removed'), come = countOf(hunks, 'added'), says = kinds[index], blanks = hunks.length - says.length;
    if (title) out.push(title);
    out.push(hunks.length > 1 ? previewNote('countsMany', hunks.length, gone, come)
      : numbered && hunks.length ? previewNote('countsAt', hunks[0].at, gone, come) : previewNote('counts', gone, come));
    if (breaksOnly) out.push(previewNote('sameLines')); // "0 removed, 0 added" alone would read as nothing to do
    if (blanks) out.push(previewNote('blankPlaces', blanks));
    const minus = shown(says, 'removed', forRemoved[index]), plus = shown(says, 'added', forAdded[index]);
    for (const [order, hunk] of says.entries()) {
      const was = minus.texts[order], will = plus.texts[order];
      if (!was.length && !will.length) continue;
      if (hunks.length > 1 && (numbered || order)) out.push(numbered ? previewNote('at', hunk.at) : previewNote('gap', hunk.gap));
      out.push(...was, ...will);
    }
    if (minus.inside || plus.inside) out.push(previewNote('samePart'));
    out.push(...plus.notes, ...minus.notes);
    result.added += plus.short; result.removed += minus.short;
    result.folded ||= blanks > 0 || minus.inside || plus.inside;
  }
  return { ...result, text: out.join('\n') };
}

/** Never longer than PREVIEW_CHARS: the notes are paid for by showing less, not by cutting the end off. */
function fitted(lead: string, parts: readonly Part[], tail: string): Rendered {
  const limit = PREVIEW_CHARS - (tail ? tail.length + 1 : 0);
  let room = limit, done = render(lead, parts, room);
  for (let tries = 0; tries < 12 && done.text.length > limit && room > 0; tries++) done = render(lead, parts, room = Math.max(0, room - (done.text.length - limit)));
  return tail ? { ...done, text: `${done.text}\n${tail}` } : done;
}
/** The preview of one or more changes under a first line. */
export const changePreview = (lead: string, changes: readonly Change[], tail = ''): string => fitted(lead, changes.map(partOf), tail).text;

/** What an approval card gets of a change: the preview; `cut` when it does not show all of it; `full`, the whole text in pages, when there is more than the preview has; `limit` when even that ends early. */
export interface ShownChange { diff: string; cut?: string; full?: string[]; limit?: string }
/** The changes for the card: the first `listed` of them in the preview, the rest counted there and in `full`. `path`: the whole path, when the card shortens it. */
export function shownChange(lead: string, changes: readonly Change[], options: { listed?: number; path?: string } = {}): ShownChange {
  const parts = changes.map(partOf), rest = parts.slice(options.listed ?? parts.length), linesOf = (side: Side) => sum(rest.map(part => countOf(part.hunks, side)));
  const preview = fitted(lead, rest.length ? parts.slice(0, options.listed) : parts, rest.length ? previewNote('editsLeft', rest.length, linesOf('removed'), linesOf('added')) : '');
  const added = preview.added + linesOf('added'), removed = preview.removed + linesOf('removed');
  if (!added && !removed && !preview.folded && !options.path) return { diff: preview.text };
  const { pages, hidden } = fullChange(lead, parts, options.path);
  return { diff: preview.text, ...(added ? { cut: previewNote('cutAdded', added) } : removed ? { cut: previewNote('cutRemoved', removed) } : {}),
    full: pages, ...(hidden ? { limit: previewNote('fullEnds', hidden) } : {}) };
}

/** A short diff of two texts. */
export const changeSummary = (before: string, after: string, wholeFile = false): string => changePreview('', [{ title: '', before, after, numbered: wholeFile }]);
