// The file under MemoryStore (memories.jsonl, text-invitations.jsonl): one event per line, only ever appended to, or replaced whole by the
// store's compaction. Two things live here (docs/claude/2026-12-11-deepseek-c517.md):
//
//  - ArchiveFile: an append that fails may have left half a line on disk (a full disk, a lock in the middle). A good line written after it
//    would be glued to the half and lost with it, and the archive would not open again. So a failed append is taken back before anything
//    else is written: the file returns to the length it had. While that is refused too, nothing more is written (the next write tries again).
//    The length is counted, not asked for, so an append that works costs nothing more than before.
//  - readArchive: a line that does not read (an older build's half line, a damaged disk) does not close the whole archive. The other lines
//    are used, the unreadable ones stay in the file as they are, and the store carries them through every later rewrite (`unread`) until the
//    chat they belong to is deleted (unreadWithoutChats, unreadWithoutScope). They may hold words of a chat, so they never go into a second file.
//    A line that reads but has no place (its chat's opening is one of the lost ones, now or in an earlier session) is kept the same way.
//    A turn's closing line names its chat (since 2026-12-12), so a turn whose first line is gone altogether still goes with its chat. Where no line
//    of a turn names a chat (older ones), nothing tells for sure whose it is (its place in the file does not: after a lost opening the turns that
//    follow look like the chat before it), and it stays until all of that character's memory is deleted.
//
// The line format is memory-events.ts; nothing here changes it. No line's text is ever logged.
import { open, readFile, stat, truncate, writeFile } from 'node:fs/promises';
import { appendWhole } from '../foundation/at-once';
import type { JournalEvent } from './memory-events';

const NEWLINE = 0x0a;

export class ArchiveFile {
  /** How long the file is, as far as this process wrote and read it. */
  private length = 0;
  /** The last line has no newline yet (a file read that way, or bytes that are not ours): the next line starts with one. */
  private openEnd = false;
  /** What a failed append was writing at `length`; null when the file is whole. */
  private torn: Buffer | null = null;

  constructor(readonly path: string) {}

  /** The whole text; null when there is no file. */
  async read(): Promise<string | null> {
    let bytes: Buffer;
    try { bytes = await readFile(this.path); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error; }
    this.length = bytes.length; this.openEnd = bytes.length > 0 && bytes[bytes.length - 1] !== NEWLINE; this.torn = null;
    return bytes.toString('utf8');
  }
  /** A new file; never over one that is there. */
  async create(text: string): Promise<void> { await writeFile(this.path, text, { encoding: 'utf8', flag: 'wx', mode: 0o600 }); this.replaced(text); }
  /** The whole file was just written anew (compaction). */
  replaced(text: string): void { this.length = Buffer.byteLength(text); this.openEnd = false; this.torn = null; }

  /** One whole line, or an error and the file as it was. */
  async append(line: string): Promise<void> {
    await this.settle();
    const bytes = Buffer.from(this.openEnd ? `\n${line}` : line, 'utf8');
    try { await appendWhole(this.path, bytes); }
    catch (error) {
      this.torn = bytes;
      await this.settle().catch(() => {}); // refused as well: the next append (or flush) tries again before it writes anything
      throw error;
    }
    this.length += bytes.length; this.openEnd = false;
  }

  /** Takes back what a failed append left behind. Rejects when that is not possible now. */
  async settle(): Promise<void> {
    const torn = this.torn;
    if (!torn) return;
    let size: number;
    try { ({ size } = await stat(this.path)); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; size = 0; }
    const extra = size - this.length;
    if (extra > 0 && extra <= torn.length && (await this.tail(this.length, extra)).equals(torn.subarray(0, extra))) await truncate(this.path, this.length);
    else if (extra !== 0) {
      // Not only our bytes are there (something else wrote to the file): nothing is cut away; the next line starts on a line of its own.
      this.length = size; this.openEnd = size > 0 && (await this.tail(size - 1, 1))[0] !== NEWLINE;
    }
    this.torn = null;
  }
  private async tail(from: number, length: number): Promise<Buffer> {
    const handle = await open(this.path, 'r');
    try { const bytes = Buffer.alloc(length), { bytesRead } = await handle.read(bytes, 0, length, from); return bytes.subarray(0, bytesRead); }
    finally { await handle.close(); }
  }
}

/** Where each line of ours begins. Inside a line's own text the quotes are escaped, so this can only be the start of a line. */
const LINE_START = /(?=\{"type":")/;
const HEADER = '{"type":"header"';

/**
 * Reads the archive's lines in order. `apply` takes one event and throws when it is not one this version can use (the caller then refuses
 * the archive whole: a newer app's file is not damage). `placed` says whether the chat an event belongs to is there: when not, its opening was lost
 * (the lost line itself may be gone by now, deleted with another chat by an earlier build), and it stays in the file like a line that does not read.
 *
 * `unread`: the lines (or the half of a glued one) that did not read. `cut`: only the last append is incomplete, which nobody was told was
 * kept (L-02 #4: a process or power loss). Throws when nothing in the file is ours: unknown bytes are never taken for a cut archive.
 */
export function readArchive(source: string, use: { apply(event: JournalEvent, first: boolean): void; placed(event: JournalEvent): boolean }): { unread: string[]; cut: boolean } {
  const rows = source.split('\n'), unread: string[] = [];
  // Nothing was ever written into it (a full disk, a power cut right after it was made).
  if (!source.replaceAll('\0', '').trim()) return { unread, cut: true };
  let first = true, used = 0, cut = false;
  const take = (event: JournalEvent, row: string) => {
    if (!first && event && event.type !== 'header' && !use.placed(event)) { unread.push(row); used++; return; } // the first line has to be the header (apply says so)
    use.apply(event, first); first = false; used++;
  };
  rows.forEach((row, index) => {
    if (!row.trim()) return;
    let event: JournalEvent;
    try { event = JSON.parse(row) as JournalEvent; }
    catch {
      // A line glued to the half before it (a build before 2026-12-11) still reads by itself.
      const pieces = row.split(LINE_START);
      pieces.forEach((piece, at) => {
        if (!piece.trim()) return;
        let whole: JournalEvent;
        try { whole = JSON.parse(piece) as JournalEvent; }
        catch {
          const last = at === pieces.length - 1 && index === rows.length - 1; // no newline after it
          if (last && (index > 0 || HEADER.startsWith(piece.slice(0, HEADER.length)))) cut = true;
          else { unread.push(piece); first = false; } // a header that does not read: the chats after it still do
          return;
        }
        take(whole, piece);
      });
      return;
    }
    take(event, row);
  });
  if (!used && !cut) throw new Error('Nothing in the memory archive reads');
  return { unread, cut };
}

const SCOPE = /"scopeKey":"([a-f0-9]{64})"/;
const scopeOf = (row: string): string | undefined => SCOPE.exec(row)?.[1];
/** Where a line names another chat or turn than its own: the one before it, the one it goes on from, the turn that recalled it. Inside words the quotes are escaped. */
const REFERS = /"(?:previousId|continuationOf)":"(?:[^"\\]|\\.)*"|\{"eventId":"(?:[^"\\]|\\.)*"/g;
const TURN = /"turnId":("(?:[^"\\]|\\.)*")/g;
/** Those of `rows` that belong to one of `ids` (chats, turns). A turn named by one of them belongs there too: its later lines carry only the turn's number. */
function belonging(rows: readonly string[], ids: readonly string[]): Set<string> {
  const found = new Set<string>(), names = new Set(ids.map(id => JSON.stringify(id)));
  for (let before = -1; before !== found.size;) {
    before = found.size;
    for (const row of rows) {
      if (found.has(row)) continue;
      const own = row.replace(REFERS, '');
      if (![...names].some(name => own.includes(name))) continue;
      found.add(row);
      for (const [, turn] of own.matchAll(TURN)) names.add(turn!);
    }
  }
  return found;
}
/** A chat was deleted for good: what did not read and is part of it goes too. What only names it is another chat's and stays; so does what tells nobody's. */
export function unreadWithoutChats(unread: readonly string[], scopeKey: string, ids: readonly string[]): string[] {
  const gone = belonging(unread.filter(row => (scopeOf(row) ?? scopeKey) === scopeKey), ids);
  return unread.filter(row => !gone.has(row));
}
/** All of one scope's chats were deleted: what did not read goes too, unless it is another scope's: it says so, or it is part of a chat of theirs (`others`: those that read). */
export function unreadWithoutScope(unread: readonly string[], scopeKey: string, others: readonly string[]): string[] {
  const unsaid = unread.filter(row => scopeOf(row) === undefined), theirs = unread.filter(row => (scopeOf(row) ?? scopeKey) !== scopeKey);
  const chats = theirs.flatMap(row => [...row.replace(REFERS, '').matchAll(/"(?:recordId|turnId)":"((?:[^"\\]|\\.)*)"/g)].map(match => match[1]!));
  const kept = belonging(unsaid, [...others, ...chats]);
  return unread.filter(row => kept.has(row) || theirs.includes(row));
}
