// 只有你们懂的暗号 (docs/claude/2026-12-23-secret-signal.md): what the two of you agreed, per character, local only, in `<profile>/secret-signals.json`
// (one file; a dozen short lines at most). It holds what the signal means and the line she answers with, both in her own few words. Never exported
// with her card, never in diagnostics. Deleting a character with her memories puts hers into the recycle bin
// (electron/memory/recycle/character-files.ts); the page deletes one, into the recycle bin first. An unreadable file is left as it is and nothing is
// added this session (fail closed).
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { atomicWriteFile, type AtomicFileWriter } from '../../foundation/atomic-file';
import type { HeldFile } from '../../foundation/held-file';
import { readSignal, SECRET_SIGNAL_KNOBS, type SecretSignal, type SignalMarker } from '../../../shared/mood';

const CHARACTER = /^[A-Za-z0-9_-]{1,200}$/u;
/** One character's row as read: at most three, one for each knock. */
function readRow(list: readonly unknown[]): SecretSignal[] {
  const kept = list.map(readSignal).filter((one): one is SecretSignal => one !== null);
  return kept.filter((one, i) => kept.findIndex(other => other.input === one.input) === i).slice(0, SECRET_SIGNAL_KNOBS.max);
}

export class SecretSignalStore {
  private rows = new Map<string, SecretSignal[]>();
  private state: 'unloaded' | 'loading' | 'ready' | 'blocked' = 'unloaded';
  private queue: Promise<void> = Promise.resolve();
  private loading: Promise<void> = Promise.resolve();
  constructor(private readonly file: () => string | null, private readonly write: AtomicFileWriter = atomicWriteFile, private readonly newId: () => string = randomUUID) {}

  /** Read (or known to be unreadable): what `list` says is what there is. */
  get known(): boolean { return this.state === 'ready' || this.state === 'blocked'; }
  /** There is a file and it cannot be read: nothing agreed now would be kept. */
  get broken(): boolean { return this.state === 'blocked'; }
  /** Reads the file once; asked again while the profile folder is not known yet (the wiring runs before it is), it tries again. */
  load(): Promise<void> {
    const file = this.file();
    if (this.state !== 'unloaded' || !file) return this.loading;
    this.state = 'loading';
    return this.loading = this.queue = this.queue.then(() => this.read(file));
  }
  private async read(file: string): Promise<void> {
    try {
      const raw = JSON.parse(await readFile(file, 'utf8')) as { version?: unknown; characters?: unknown };
      if (raw?.version !== 1 || !raw.characters || typeof raw.characters !== 'object' || Array.isArray(raw.characters)) throw new Error('bad file');
      for (const [id, list] of Object.entries(raw.characters)) {
        if (!CHARACTER.test(id) || !Array.isArray(list)) continue;
        this.rows.set(id, readRow(list));
      }
      this.state = 'ready';
    } catch (error) { this.state = (error as NodeJS.ErrnoException)?.code === 'ENOENT' ? 'ready' : 'blocked'; }
  }

  list(characterId: string): readonly SecretSignal[] { return this.rows.get(characterId) ?? []; }

  /** Agreed: the same knock agreed again takes the old one's place; a fourth is not kept (her list shows it is not there). */
  add(characterId: string, spec: Extract<SignalMarker, { kind: 'set' }>['spec'], at: number): SecretSignal | null {
    if (this.state !== 'ready' || !CHARACTER.test(characterId)) return null;
    const rest = this.list(characterId).filter(one => one.input !== spec.input);
    if (rest.length >= SECRET_SIGNAL_KNOBS.max) return null;
    const signal = readSignal({ ...spec, id: this.newId(), at, used: 0, lastAt: 0 });
    if (!signal) return null;
    this.rows.set(characterId, [...rest, signal].sort((a, b) => a.input.localeCompare(b.input)));
    this.persist();
    return signal;
  }
  remove(characterId: string, id: string): boolean {
    const list = this.list(characterId), rest = list.filter(one => one.id !== id);
    if (rest.length === list.length) return false;
    this.rows.set(characterId, rest); this.persist();
    return true;
  }
  /** Found back from the recycle bin: it takes the place of whatever has its knock now. Resolves once it is on disk. */
  put(characterId: string, signal: SecretSignal): Promise<void> {
    const file = this.file();
    if (this.state !== 'ready' || !file || !CHARACTER.test(characterId)) return Promise.reject(new Error('暗号还没准备好，回收站里还留着，稍后再试。'));
    this.rows.set(characterId, [...this.list(characterId).filter(one => one.input !== signal.input), signal].sort((a, b) => a.input.localeCompare(b.input)));
    const done = this.queue.then(() => this.write(file, this.text()));
    this.queue = done.catch(() => { /* the caller hears it */ });
    return done;
  }
  used(characterId: string, id: string, at: number): void {
    const list = this.list(characterId);
    if (!list.some(one => one.id === id)) return;
    this.rows.set(characterId, list.map(one => one.id === id ? { ...one, used: one.used + 1, lastAt: at } : one)); this.persist();
  }
  /** Deleting her with her memories, and finding her again (foundation/held-file.ts): her row leaves the file and comes back with her. */
  get recyclable(): HeldFile {
    return {
      hold: run => { const result = this.queue.then(run); this.queue = result.then(() => undefined, () => undefined); return result; },
      held: (id, value) => { if (Array.isArray(value)) this.rows.set(id, readRow(value)); else this.rows.delete(id); },
    };
  }

  private text(): string { return JSON.stringify({ version: 1, characters: Object.fromEntries([...this.rows].filter(([, list]) => list.length)) }); }
  private persist(): void {
    const file = this.file();
    if (!file || this.state !== 'ready') return;
    // Made at its turn in the queue: a character taken out meanwhile (the recycle bin) is not written back.
    this.queue = this.queue.then(() => this.write(file, this.text())).catch(() => { /* the next change writes the whole list again */ });
  }
  flush(): Promise<void> { return this.queue; }
}
