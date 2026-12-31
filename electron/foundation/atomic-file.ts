import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { open, rename, rm, writeFile } from 'node:fs/promises';
import { lastWrites, replaceAtOnce, type LastWrites } from './at-once';

export type AtomicFileWriter = (file: string, data: string) => Promise<void>;
/** The same for a file that is not text (a picture). */
export type AtomicBytesWriter = (file: string, data: string | Uint8Array) => Promise<void>;
export interface AtomicFileDependencies {
  platform?: NodeJS.Platform;
  rename?: typeof rename;
  writeFile?: typeof writeFile;
  rm?: typeof rm;
  wait?: (ms: number) => Promise<void>;
  /** Flushes the written temporary to the disk before the rename (default: flushFile). */
  flush?: (file: string) => Promise<unknown>;
  /** Whether Windows is ending the session: then the file is written at once (at-once.ts). */
  last?: LastWrites;
  /** For a write the caller may still call off (its `rename` refuses it then): asked before the file is written at once. */
  stillWanted?: () => boolean;
}

const renameDelays = [25, 50, 100, 200, 400] as const;
function errorCode(error: unknown): unknown {
  return error && typeof error === 'object' && 'code' in error ? error.code : undefined;
}

/**
 * L-02 (docs/claude/2026-11-26-l02-power-cut.md): a temporary file plus a rename survives a killed process, not a power cut.
 * NTFS journals the rename but writes the new file's data lazily, so after a cut the name can point at an empty or zero-filled
 * file while the old good copy is already gone. Every writer that renames a temporary over user data flushes it first, through
 * this one place. Tests replace `run` to see which files were flushed (tests/l02-power-cut-flush.test.ts).
 */
export const fileFlush: { run(file: string): Promise<void> } = {
  run: async file => {
    const handle = await open(file, 'r+');
    try { await handle.sync(); } finally { await handle.close(); }
  },
};

/**
 * Flushes a just-written file to the disk (best effort): true when it was flushed. A flush that cannot run (the file cannot be
 * opened for writing, the disk refuses) leaves the save as it was before L-02 and the rename still happens, so durability never
 * costs a save. It runs on libuv's thread pool, never on the main thread (measured in the L-02 record).
 */
export async function flushFile(file: string): Promise<boolean> {
  try { await fileFlush.run(file); return true; } catch { return false; }
}

/** Write once beside the destination; Windows sharing locks may delay only rename. */
export function createAtomicFileWriter(dependencies: AtomicFileDependencies = {}): AtomicBytesWriter {
  const platform = dependencies.platform ?? process.platform;
  const write = dependencies.writeFile ?? writeFile;
  const move = dependencies.rename ?? rename;
  const remove = dependencies.rm ?? rm;
  const flush = dependencies.flush ?? flushFile;
  const wait: (ms: number) => Promise<void> = dependencies.wait ?? (ms => new Promise<void>(resolve => setTimeout(resolve, ms)));
  const last = dependencies.last ?? lastWrites;
  return (file, data) => {
    const temporary = `${file}.${randomUUID()}.tmp`;
    let written = false, moving = false;
    return last.run(async () => {
      try {
        await write(temporary, data, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
        written = true;
        await flush(temporary); // L-02: on the disk before its name can replace the good copy
        for (let attempt = 0; ; attempt++) {
          if (last.ending) { await remove(temporary, { force: true }); return; } // written at once instead; this older copy must not land on it
          try {
            moving = true;
            await move(temporary, file);
            return;
          } catch (error) {
            moving = false;
            const code = errorCode(error);
            if (platform !== 'win32' || (code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY')
              || attempt >= renameDelays.length) throw error;
            await wait(renameDelays[attempt]);
          }
        }
      } catch (error) {
        // A failed write may leave partial bytes. An exclusive-open collision,
        // however, never grants ownership of an already existing temporary file.
        if (written || errorCode(error) !== 'EEXIST') {
          try { await remove(temporary, { force: true }); }
          catch { /* Cleanup must not replace the original persistence error. */ }
        }
        throw error;
      }
    }, () => {
      if (!moving && dependencies.stillWanted?.() === false) {
        try { rmSync(temporary, { force: true }); } catch { /* still held by the write that was cut off */ }
        throw new Error('This write was called off.');
      }
      replaceAtOnce(file, data, { temporary, moving });
    });
  };
}

export const atomicWriteFile = createAtomicFileWriter();
