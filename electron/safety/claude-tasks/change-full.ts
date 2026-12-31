// The whole text of a change an approval asks for, in pages, for the person who wants to read what the preview (./change-preview.ts) does not list
// (docs/claude/2026-12-25-approval-card.md). Everything that will be written comes first, over all the changes, and only then what goes away: when
// even this ends early, it is never the new text that a long old one pushed out. A long line goes on over the page; empty stretches are counted.
import { previewNote } from '../../../shared/foundation/task-preview-notes';
import { plain } from './hidden-characters';
import { PREVIEW_CHARS, cut, rowsOf, type Line, type Part, type Side } from './change-lines';

/** All pages of one change together: one approval stays small in both windows' memory. */
export const FULL_CHARS = 240_000;

class Pages {
  readonly pages: string[] = [];
  /** Lines of the file that are not, or not whole, in the pages. */
  hidden = 0;
  private now = '';
  private room = FULL_CHARS;
  /** One line; `sign` is '' for a note. False once there is no more room: from then on the lines are only counted. */
  add(sign: '' | '+ ' | '- ', text: string, lines = 0): void {
    if (this.room <= 0) { this.hidden += lines; return; }
    // A line that fits on a page of its own is not split; a longer one begins right here, so no page holds only a title.
    const used = () => this.now ? this.now.length + 1 : 0;
    if (this.now && used() + sign.length + text.length > PREVIEW_CHARS && (sign.length + text.length <= PREVIEW_CHARS || used() > PREVIEW_CHARS - 200)) this.turn();
    for (let rest = text, first = true; ; first = false) {
      const start = `${sign}${first ? '' : '…'}`, space = Math.min(PREVIEW_CHARS - used(), this.room);
      const part = rest.length + start.length <= space ? rest : cut(rest, Math.max(0, space - 1 - start.length));
      const whole = part === rest, line = `${start}${part}${whole ? '' : '…'}`;
      this.now += `${this.now ? '\n' : ''}${line}`;
      this.room -= line.length + 1;
      if (whole) return;
      this.turn();
      rest = rest.slice(part.length);
      if (this.room <= start.length + 2) { this.room = 0; this.hidden += lines; return; }
    }
  }
  turn(): void { if (this.now) this.pages.push(this.now); this.now = ''; }
}

const wholeLine = (line: Line): string => line.inside ? plain(line.raw) : line.text;

/** `path`: the whole path, when the card shows a shortened one. `hidden`: how many lines are still not there. */
export function fullChange(lead: string, parts: readonly Part[], path = ''): { pages: string[]; hidden: number } {
  const out = new Pages();
  if (path) out.add('', previewNote('fullPath', path));
  if (lead) out.add('', lead);
  for (const side of ['added', 'removed'] as const satisfies readonly Side[]) {
    if (!parts.some(part => part.hunks.some(hunk => hunk[side].length))) continue;
    out.add('', previewNote(side === 'added' ? 'fullAdded' : 'fullRemoved'));
    for (const { title, numbered, hunks } of parts) {
      if (!hunks.some(hunk => hunk[side].length)) continue;
      if (title) out.add('', title);
      let at = -1;
      for (const row of rowsOf(hunks, side)) {
        if (row.hunk !== at) { at = row.hunk; if (numbered) out.add('', previewNote('at', hunks[at].at)); else if (at) out.add('', previewNote('otherPlace')); }
        if (row.line) out.add(side === 'added' ? '+ ' : '- ', wholeLine(row.line), 1);
        else out.add('', row.text!, row.lines);
      }
    }
  }
  out.turn();
  return { pages: out.pages, hidden: out.hidden };
}
