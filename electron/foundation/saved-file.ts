// A file a store writes whole from what it holds in memory (the reminders' two, docs/claude/2026-12-29-reminders-kept.md). A write that is refused
// (another program holds the file, the disk is full) is not lost: it is tried again later with what memory has then, once more at quit, and before
// anyone takes a part out of the file or puts one back. Nothing is read here. The retry's timer keeps nothing alive, and nothing waits for it.
import type { AtomicFileWriter } from './atomic-file';

// At most a quarter of a minute between tries: once the file is let go it is written soon, also with nobody chatting (a write refused costs nothing).
const FIRST_MS = 5_000, MOST_MS = 15_000;

/**
 * What the user said that a file holds, a row each, keyed `filed under \n said to \n id`. The value is its kind, then what it says: 'd…' the
 * user's (a new one counts), 'h…' one the app keeps for itself (only a change or its going counts), 'e' over (nothing to tell either way).
 */
export type Said = ReadonlyMap<string, string>;
function differs(now: Said, then: Said, to?: string): string {
  const out: string[] = [], mine = (key: string) => to === undefined || key.split('\n')[1] === to;
  for (const [key, value] of now) {
    const old = then.get(key);
    if (mine(key) && (old === undefined ? value.startsWith('d') : value !== 'e' && old !== 'e' && value.slice(1) !== old.slice(1))) out.push(`+${key} ${value}`);
  }
  // Gone: taken back by the user. One they had ended is only dropped from the list later.
  for (const [key, value] of then) if (mine(key) && value !== 'e' && !value.includes('|missed|') && !now.has(key)) out.push(`-${key}`);
  return out.sort().join('\n');
}

export class SavedFile {
  private queue: Promise<void> = Promise.resolve();
  /** Memory has something the file does not. */
  private dirty = false;
  private writing = false;
  private failed = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private wait = FIRST_MS;
  private onDisk = new Map<string, string>();

  /** `snapshot`: the file and what goes into it now; null while nothing may be written. `said`: what of memory the user said (see Said). */
  constructor(private readonly snapshot: () => { file: string; data: string } | null, private readonly write: AtomicFileWriter, private readonly said: () => Said = () => new Map()) {}

  /** The file was read: memory and the file say the same. */
  loaded(): void { this.onDisk = new Map(this.said()); }
  /** Rows that were taken out of the file or put back by someone else holding it (`hold`): not a difference. */
  forget(prefix: string): void {
    for (const key of [...this.onDisk.keys()]) if (key.startsWith(prefix)) this.onDisk.delete(key);
    for (const [key, value] of this.said()) if (key.startsWith(prefix)) this.onDisk.set(key, value);
  }
  /** What the user said that is still only in memory because a write was refused ('' : nothing). */
  pending(to?: string): string { return this.failed ? differs(this.said(), this.onDisk, to) : ''; }

  /** The last write was refused and what it held is still only in memory. */
  get unsaved(): boolean { return this.failed; }
  /** Nothing refused, waiting or on its way. */
  get quiet(): boolean { return !this.failed && !this.dirty && !this.writing; }

  /** Memory changed: written at this change's turn, as memory is then (what a deletion took out meanwhile is not written back). */
  save(): void { this.dirty = true; this.enqueue(); }

  /** Every write asked for so far was tried. */
  settled(): Promise<void> { return this.queue; }

  /** For the quit: what was refused gets one more try now. Never rejects. */
  async flush(): Promise<void> {
    await this.queue;
    if (this.dirty) this.enqueue();
    await this.queue;
  }

  /** `run` (which reads and rewrites the file) as one step of the queue, with the file first saying what memory says; refused: `run` does not happen. */
  hold<T>(run: () => Promise<T>): Promise<T> {
    const result = this.queue.then(async () => { await this.now(); return run(); });
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  private enqueue(): void { this.queue = this.queue.then(() => this.now()).catch(() => { /* Kept dirty; tried again. */ }); }

  private async now(): Promise<void> {
    if (!this.dirty) return;
    const at = this.snapshot();
    if (!at) return;
    this.dirty = false; this.writing = true;
    const said = new Map(this.said());
    try { await this.write(at.file, at.data); }
    catch (error) {
      this.dirty = this.failed = true;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.enqueue(), this.wait);
      this.timer.unref?.();
      this.wait = Math.min(MOST_MS, this.wait * 2);
      throw error;
    } finally { this.writing = false; }
    this.failed = false; this.wait = FIRST_MS; this.onDisk = said;
    clearTimeout(this.timer);
  }
}
