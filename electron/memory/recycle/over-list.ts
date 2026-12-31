// What a deleted character's entry carries that the user has since found back or deleted for good (docs/claude/2026-12-25-bin-left.md, 6): she carries her earlier
// bin entries (memory-recycle-bin.ts rawEntries), and when she comes back only in part her entry stays for another try. That try must not bring back what the user
// ended in between, also after the app was started again. Written down: ids only (hers in the bin → the ended ones), in `recycle-bin/over.json`, only while her entry
// is there; with the last of them the file goes. One that does not read is as none: then such an entry can come back into the bin once, nothing is lost.
// No Electron import.
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';

export const OVER_FILE = 'over.json';
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export class OverList {
  private by = new Map<string, Set<string>>();
  private readonly file: string;
  constructor(directory: string, private readonly write: (file: string, data: string) => Promise<void>) { this.file = path.join(directory, OVER_FILE); }

  /** There, and not opened: read again before the next write, and never written over with what is known without it. */
  private held = false;
  private async openAgain(): Promise<void> {
    const mine = this.by;
    await this.load();
    if (this.held) { this.by = mine; throw new Error('The list cannot be opened.'); }
    for (const [holder, ids] of mine) this.by.set(holder, new Set([...this.by.get(holder) ?? [], ...ids]));
  }

  /** Read at the bin's load. */
  async load(): Promise<void> {
    this.by = new Map();
    let raw: { version?: unknown; over?: unknown } | null;
    let text: string;
    try { text = await readFile(this.file, 'utf8'); } catch (error) { this.held = (error as NodeJS.ErrnoException)?.code !== 'ENOENT'; return; }
    this.held = false;
    try { raw = JSON.parse(text) as typeof raw; } catch { return; }
    if (raw?.version !== 1 || !raw.over || typeof raw.over !== 'object') return;
    for (const [holder, ids] of Object.entries(raw.over)) if (ID.test(holder) && Array.isArray(ids)) this.by.set(holder, new Set(ids.filter((id): id is string => typeof id === 'string' && ID.test(id))));
  }

  /** `id` ended by the user's hand while these entries of deleted characters may carry it. Resolves when it is written (a disk that refuses: it is known until the app closes). */
  async add(id: string, holders: readonly string[]): Promise<void> {
    if (!holders.length) return;
    for (const holder of holders) this.by.set(holder, (this.by.get(holder) ?? new Set()).add(id));
    await this.save();
  }
  /** It did not go after all. */
  async takeBack(id: string): Promise<void> {
    let changed = false;
    for (const ids of this.by.values()) changed = ids.delete(id) || changed;
    if (changed) await this.save();
  }

  /** Keeps what still means something: entries still in the bin are not over, and a holder that is gone carries nothing. */
  async prune(present: { has(id: string): boolean }, unknown: ReadonlySet<string> = new Set()): Promise<void> {
    let changed = false;
    for (const [holder, ids] of this.by) {
      if (unknown.has(holder)) continue;
      for (const id of ids) if (present.has(id)) { ids.delete(id); changed = true; }
      if (!present.has(holder) || !ids.size) { this.by.delete(holder); changed = true; }
    }
    if (changed) await this.save();
  }

  ids(): string[] { return [...this.by.values()].flatMap(ids => [...ids]); }

  private async save(): Promise<void> {
    try {
      if (this.held) await this.openAgain();
      if (!this.by.size) await rm(this.file, { force: true });
      else await this.write(this.file, JSON.stringify({ version: 1, over: Object.fromEntries([...this.by].map(([holder, ids]) => [holder, [...ids]])) }));
    } catch { /* known until the app closes; the next change writes it again */ }
  }
}
