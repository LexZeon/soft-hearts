import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { lastWrites, makeFolder } from '../foundation/at-once';
import { createAtomicFileWriter, type AtomicFileDependencies } from '../foundation/atomic-file';

/**
 * `<profile>/user-profiles/recording.json`: the user's last choice of 「允许记录」, for every character, and when it last flipped the switch (moved out of
 * user-profile.ts). Its own small queue and plain writer. `at` was added later (same version): a file without it reads as before, with no time.
 */
export class RecordingChoiceFile {
  private queue = Promise.resolve(true);
  constructor(private readonly directory: string, private readonly atomic?: AtomicFileDependencies) {}
  private file(): string { return path.join(this.directory, 'recording.json'); }
  /** No file: null, and the per-scope marker decides. There and cannot be read: off until chosen again (a marker may be older than the user's last "off"). */
  async read(): Promise<{ on: boolean | null; at: number | null }> {
    try {
      const raw = JSON.parse(await readFile(this.file(), 'utf8')) as { version?: unknown; on?: unknown; at?: unknown };
      if (!raw || raw.version !== 1 || typeof raw.on !== 'boolean') return { on: false, at: null };
      return { on: raw.on, at: Number.isSafeInteger(raw.at) && (raw.at as number) >= 0 ? raw.at as number : null };
    } catch (error) { return { on: (error as NodeJS.ErrnoException)?.code === 'ENOENT' ? null : false, at: null }; }
  }
  /** A click is written also when the app is quitting (quitting closes the profile store before it waits for this write). */
  save(on: boolean, at: number | null): Promise<boolean> {
    this.queue = this.queue.then(async () => {
      try {
        await makeFolder(this.directory, lastWrites, 0o700);
        await createAtomicFileWriter(this.atomic)(this.file(), JSON.stringify({ version: 1, on, ...(at === null ? {} : { at }) }) + '\n');
        return true;
      } catch { return false; }
    });
    return this.queue;
  }
  async settled(): Promise<void> { await this.queue; }
}
