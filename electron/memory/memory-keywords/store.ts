// I-049 step 1: the keyword index on disk, one file per character, in its own folder under the directory it is given (the caller
// passes the character's profile folder; tests pass a temporary one). The note files are never touched. Writes go through the
// repo's atomic writer and are done one after another, so two updates cannot overwrite each other. A file that is there but cannot be used
// is never written over (foundation/unreadable-file.ts): set aside before the next write, or, when it cannot be opened, not written at all.

import { makeFolder } from '../../foundation/at-once';
import type { ForgetAround } from '../../foundation/keyed-part';
import { createHash } from 'node:crypto';
import { readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile, type AtomicFileWriter } from '../../foundation/atomic-file';
import { readSidecar, removeUnreadable, setUnreadableAside, type SidecarRead } from '../../foundation/unreadable-file';
import { KeywordIndex } from '../../../shared/memory/memory-keywords/keyword-index';
import { MEMORY_KEYWORDS_KNOBS, type KeywordSource, type MemoryKeywordsKnobs } from '../../../shared/memory/memory-keywords/knobs';

export const KEYWORD_FOLDER = 'memory-keywords';

/** A folder or file name for a character id: readable part plus a hash, so two ids never share one and no id can leave the folder. */
export function characterKey(characterId: string): string {
  if (typeof characterId !== 'string' || !characterId.trim()) throw new Error('character id is empty');
  const slug = characterId.normalize('NFKC').replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 24) || 'c';
  return `${slug}-${createHash('sha256').update(characterId).digest('hex').slice(0, 10)}`;
}

export class KeywordIndexStore {
  private chain: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly root: string,
    private readonly write: AtomicFileWriter = atomicWriteFile,
    private readonly knobs: MemoryKeywordsKnobs = MEMORY_KEYWORDS_KNOBS,
  ) {}

  private file(characterId: string): string { return path.join(this.root, KEYWORD_FOLDER, `${characterKey(characterId)}.json`); }
  private serial<T>(job: () => Promise<T>): Promise<T> {
    const run = this.chain.then(job, job);
    this.chain = run.catch(() => undefined);
    return run;
  }

  private read(file: string): Promise<SidecarRead<KeywordIndex>> {
    return readSidecar(file, value => KeywordIndex.readable(value) ? KeywordIndex.fromFile(value, this.knobs) : null);
  }
  private async save(characterId: string, index: KeywordIndex): Promise<void> {
    await makeFolder(path.join(this.root, KEYWORD_FOLDER));
    await this.write(this.file(characterId), JSON.stringify(index.toFile()));
  }

  /** The character's index (empty when there is no file or it cannot be read). */
  load(characterId: string): Promise<KeywordIndex> {
    return this.serial(async () => { const read = await this.read(this.file(characterId)); return read.state === 'read' ? read.value : new KeywordIndex(this.knobs); });
  }

  /** Read, change, write back. Returns what `change` returned. Rejects (nothing written) when the file is there and cannot be opened or moved aside. */
  update<T>(characterId: string, change: (index: KeywordIndex) => T): Promise<T> {
    return this.serial(async () => {
      const read = await this.read(this.file(characterId));
      if (read.state === 'locked') throw new Error('the keyword index cannot be opened now; nothing is written over it');
      if (read.state === 'damaged') await setUnreadableAside(this.file(characterId));
      const index = read.state === 'read' ? read.value : new KeywordIndex(this.knobs);
      const result = change(index);
      await this.save(characterId, index);
      return result;
    });
  }

  /** A note was deleted or forgotten: its keywords go too. */
  removeNote(characterId: string, noteId: string): Promise<boolean> { return this.update(characterId, index => index.remove(noteId)); }
  removeSource(characterId: string, source: KeywordSource): Promise<number> { return this.update(characterId, index => index.removeSource(source)); }

  /**
   * A memory was deleted and the caller does not know whose index held it: every character's file is checked and rewritten only when
   * it held one of the ids. Returns how many keyword records went.
   */
  removeFromAll(noteIds: readonly string[]): Promise<number> {
    return this.serial(async () => {
      let names: string[];
      try { names = await readdir(path.join(this.root, KEYWORD_FOLDER)); } catch { return 0; }
      let removed = 0;
      for (const name of names) {
        if (!name.endsWith('.json')) continue;
        const file = path.join(this.root, KEYWORD_FOLDER, name);
        const read = await this.read(file);
        if (read.state !== 'read') continue;
        const index = read.value;
        let here = 0;
        for (const id of noteIds) if (index.remove(id)) here++;
        if (!here) continue;
        await this.write(file, JSON.stringify(index.toFile()));
        removed += here;
      }
      return removed;
    });
  }

  /** Forget the character's whole index file, and any of hers that was set aside (it holds words from her notes). */
  forgetCharacter(characterId: string, around?: ForgetAround): Promise<void> {
    return this.serial(async () => { await around?.before?.(); await rm(this.file(characterId), { force: true }); await removeUnreadable(this.file(characterId)); await around?.after?.(); });
  }
}
