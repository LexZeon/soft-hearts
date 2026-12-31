// I-134 step 3: where her note about the user lives. One file per character and connection beside the profile files:
// `her-note-<scopeId>.json` ({ version: 1, scopeId, versions }), the scope id being the user profile's own. Newest version first, the last
// MAX_VERSIONS kept so she can be rolled back (I-133: low visibility, a way back). Rules, as for the other stores beside the profile:
// written with the atomic writer; read tolerantly (a file that does not read counts as no note and is never written over until the user
// clears it); never exported with a character card, never part of diagnostics, never logged. `current()` is synchronous on purpose: the
// chat session asks for it when a conversation starts and must not wait.
import path from 'node:path';
import { mkdirSync, readFileSync } from 'node:fs';
import { readdir, rm } from 'node:fs/promises';
import { createAtomicFileWriter, type AtomicFileDependencies } from '../../foundation/atomic-file';
import { userProfileScopeId, type UserProfileScope } from '../user-profile';

export const HER_NOTE_MAX_VERSIONS = 5;
export const HER_NOTE_MAX_CHARS = 3000;
const MAX_BYTES = 200_000;
const HER_NOTE_FILE = /^her-note-([a-f0-9]{64})\.json$/u;

/** `cutoffAt`: the createdAt of the last message this version covered; the next rewrite reads what came after it. */
/**
 * `form` (I-139, only written under the switch): 'relaxed' = written in the "我注意到……" form from her previous page and the new chat;
 * 'raw' = written again from the whole raw chat archive. Absent: the I-134 form. The writer reads it to decide the next write.
 */
export type HerNoteForm = 'relaxed' | 'raw';
/**
 * `by: 'user'`: this version is the user's own edit (the 用户画像 page); the next rewrite starts from it. `userBase`: this page grew out of
 * such an edit; every later rewrite keeps starting from the page before it, so what the user wrote is never written over from the raw chat.
 */
export interface HerNoteVersion { text: string; writtenAt: number; cutoffAt: number; form?: HerNoteForm; by?: 'user'; userBase?: true }

const copyVersion = (v: HerNoteVersion): HerNoteVersion =>
  ({ text: v.text, writtenAt: v.writtenAt, cutoffAt: v.cutoffAt, ...(v.form === 'relaxed' || v.form === 'raw' ? { form: v.form } : {}), ...(v.by === 'user' ? { by: 'user' as const } : {}), ...(v.userBase === true ? { userBase: true as const } : {}) });

function validVersion(value: unknown): value is HerNoteVersion {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return typeof v.text === 'string' && v.text.trim() !== '' && v.text.length <= HER_NOTE_MAX_CHARS
    && Number.isFinite(v.writtenAt) && Number.isFinite(v.cutoffAt);
}

export class HerNoteStore {
  private readonly cache = new Map<string, HerNoteVersion[]>();
  /** Scopes whose file did not read: nothing is written over it. */
  private readonly unreadable = new Set<string>();
  /** Scopes being forgotten (how many times asked): nothing is read of them, whatever a save under way still writes, until it is done. */
  private readonly going = new Map<string, number>();
  /** The same for every scope (clearAll). */
  private allGoing = 0;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(readonly directory: string, private readonly atomic?: AtomicFileDependencies) {
    if (!path.isAbsolute(directory) || directory.includes('\0')) throw Error('笔记目录须由宿主提供。');
  }

  file(scope: UserProfileScope): string { return path.join(this.directory, `her-note-${userProfileScopeId(scope)}.json`); }

  private load(scope: UserProfileScope): HerNoteVersion[] {
    const id = userProfileScopeId(scope), hit = this.going.has(id) || this.allGoing ? [] : this.cache.get(id);
    if (hit) return hit;
    let versions: HerNoteVersion[] = [];
    try {
      const bytes = readFileSync(this.file(scope), 'utf8');
      if (Buffer.byteLength(bytes) > MAX_BYTES) throw Error('too large');
      const data = JSON.parse(bytes) as { version?: unknown; scopeId?: unknown; versions?: unknown };
      if (!data || data.version !== 1 || data.scopeId !== id || !Array.isArray(data.versions)) throw Error('wrong file');
      versions = data.versions.filter(validVersion).slice(0, HER_NOTE_MAX_VERSIONS).map(copyVersion);
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') this.unreadable.add(id);
    }
    this.cache.set(id, versions);
    return versions;
  }

  private serial<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation, operation);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private async persist(scope: UserProfileScope, versions: HerNoteVersion[]): Promise<void> {
    const id = userProfileScopeId(scope);
    if (!versions.length) { await (this.atomic?.rm ?? rm)(this.file(scope), { force: true }); this.unreadable.delete(id); this.cache.set(id, []); return; }
    mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    await createAtomicFileWriter({ ...this.atomic })(this.file(scope), JSON.stringify({ version: 1, scopeId: id, versions }) + '\n');
    this.unreadable.delete(id);
    this.cache.set(id, versions);
  }

  /** The note she reads at the start of a conversation, or null. */
  current(scope: UserProfileScope): HerNoteVersion | null { return this.load(scope)[0] ?? null; }
  /** Newest first; index 0 is the current one. */
  versions(scope: UserProfileScope): readonly HerNoteVersion[] { return this.load(scope).map(copyVersion); }

  /**
   * A new current version; older ones beyond the last five fall away. Resolves false when the file is unreadable (kept as it is) or the text is not usable.
   * `over` (the writer's own): the version it was written from (null: none). Something else there now (the user edited or deleted it meanwhile): false.
   */
  add(scope: UserProfileScope, version: HerNoteVersion, over?: HerNoteVersion | null): Promise<boolean> {
    return this.serial(async () => {
      const id = userProfileScopeId(scope);
      if (!validVersion(version)) return false;
      const existing = this.load(scope);
      if (this.unreadable.has(id)) return false;
      if (over !== undefined && (existing[0]?.writtenAt ?? null) !== (over?.writtenAt ?? null)) return false;
      await this.persist(scope, [copyVersion(version), ...existing].slice(0, HER_NOTE_MAX_VERSIONS));
      return true;
    });
  }

  /** The user's edit of the version written at `writtenAt`, as a new one on top. 'stale': that one is not the current page any more. */
  edit(scope: UserProfileScope, writtenAt: number, text: string, now: number): Promise<'saved' | 'stale' | 'invalid'> {
    return this.serial(async () => {
      const existing = this.load(scope), head = existing[0];
      if (!head || head.writtenAt !== writtenAt) return 'stale';
      if (text.trim() === head.text) return 'saved'; // Nothing changed: still her own words, not the user's.
      const next: HerNoteVersion = { ...copyVersion(head), text: text.trim(), writtenAt: Math.max(now, head.writtenAt + 1), by: 'user', userBase: true };
      if (!validVersion(next)) return 'invalid';
      await this.persist(scope, [next, ...existing].slice(0, HER_NOTE_MAX_VERSIONS));
      return 'saved';
    });
  }

  /** Go back to version `index` (as in versions()): the newer ones are dropped, so the next rewrite reads the chat after that one's cutoff again. */
  rollback(scope: UserProfileScope, index: number): Promise<boolean> {
    return this.serial(async () => {
      const existing = this.load(scope);
      if (!Number.isInteger(index) || index < 0 || index >= existing.length) return false;
      if (index === 0) return true;
      await this.persist(scope, existing.slice(index));
      return true;
    });
  }

  /**
   * 回收站 (electron/memory/recycle/one-step.ts): `run` looks at this scope's file and may replace it, as one step of the queue: a change is either before it (in
   * the file `run` sees) or after it (made on the file it left). Nothing is held here that is not in the file (the cache follows the write).
   */
  oneStep<R extends { touched: boolean }>(scope: UserProfileScope, run: () => Promise<R>): Promise<R> {
    const id = userProfileScopeId(scope);
    return this.serial(async () => { const result = await run(); if (result.touched) { this.cache.delete(id); this.unreadable.delete(id); } return result; });
  }
  /**
   * 「把已经记下的也删掉」: every character's pages, every version. Nothing is read of any of them from this moment on: the switch turned on again before the
   * files are gone, or a save that was under way, does not bring one back.
   */
  clearAll(): Promise<void> {
    this.allGoing++;
    return this.serial(async () => {
      const kept: string[] = [];
      try {
        let names: string[] = [];
        try { names = await readdir(this.directory); } catch { /* no folder: none */ }
        for (const name of names) {
          const id = HER_NOTE_FILE.exec(name)?.[1], file = path.join(this.directory, name);
          if (!id) continue;
          try { await (this.atomic?.rm ?? rm)(file, { force: true }); }
          catch { // held open by something else: an empty page is written over it if it can be
            await createAtomicFileWriter({ ...this.atomic })(file, JSON.stringify({ version: 1, scopeId: id, versions: [] }) + '\n').catch(() => { kept.push(id); });
          }
        }
      } finally {
        this.cache.clear(); this.unreadable.clear(); this.allGoing--;
        for (const id of kept) this.cache.set(id, []); // the ones that could not go: not read in this run
      }
      if (kept.length) throw Error('那一页的文件暂时删不掉，已不再读取。');
    });
  }
  /**
   * Forget the note and every version of it. Nothing is read of it from this moment on: a save that was under way does not bring it back.
   */
  clear(scope: UserProfileScope): Promise<void> {
    const id = userProfileScopeId(scope);
    this.going.set(id, (this.going.get(id) ?? 0) + 1);
    return this.serial(async () => {
      try { await this.persist(scope, []); }
      catch (error) {
        // Held open by something else: an empty page is written over it if it can be, and either way nothing is read of it in this run.
        await createAtomicFileWriter({ ...this.atomic })(this.file(scope), JSON.stringify({ version: 1, scopeId: id, versions: [] }) + '\n').catch(() => undefined);
        throw Error('那一页的文件暂时删不掉，已不再读取。', { cause: (error as NodeJS.ErrnoException)?.code });
      } finally {
        this.cache.set(id, []);
        const left = this.going.get(id)! - 1;
        if (left) this.going.set(id, left); else this.going.delete(id);
      }
    });
  }
  /** Every change asked for so far has been written (quitting). */
  settled(): Promise<void> { return this.queue.then(() => undefined); }
  /** As clear, only while the current page is still the one written at `writtenAt` (what the bin has a copy of). */
  clearIf(scope: UserProfileScope, writtenAt: number): Promise<boolean> {
    return this.serial(async () => {
      if (this.load(scope)[0]?.writtenAt !== writtenAt) return false;
      await this.persist(scope, []);
      return true;
    });
  }
}
