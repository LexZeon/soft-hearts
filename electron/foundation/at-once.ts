// The last writes when Windows ends the session: shut down, restart, sign out (docs/claude/2026-12-25-audit-c642-643-quit.md).
// Electron tells the windows ('session-end') and the process is gone as soon as the listeners return: the event loop never turns again, so a
// write handed to the disk's threads is cut off where it stands. What still runs are the listeners and the promise continuations they leave.
// So from begin() on, every write that goes through here is done inside the call that asks for it, and one under way is done over at once
// (so is what a save asks of the disk before it writes: its folder, the day file's size):
// then the stores' own flush() chains (their queues, their order) run to their end without one turn of the loop.
// Not back on again: nothing starts begin() but the end of the session.
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync, appendFileSync, existsSync, type Dirent } from 'node:fs';
import { appendFile, mkdir, open, readFile, readdir, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { runMs } from '../../shared/foundation/run-clock';

/** How long one call may stand still for the disk (a file someone else holds, a rename already handed over). Windows gives the whole app about 5 s. */
const STAND_STILL_MS = 300;
const standStill = (ms: number): void => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };
/** Asks again until `done` says so; false when it did not within STAND_STILL_MS, the time the asking itself takes included (a refused rm takes over 100 ms). */
export function within(done: () => boolean): boolean {
  for (const started = runMs(); ; standStill(10)) {
    if (done()) return true;
    if (runMs() - started >= STAND_STILL_MS) return false;
  }
}

export class LastWrites {
  private ended = false;
  private readonly underWay = new Map<() => void, Promise<unknown>>();
  /** The session is ending: nothing asked of the disk's threads from here on would come back. */
  get ending(): boolean { return this.ended; }

  /** The session is ending: every write under way is finished here, in the order they were asked; those after it are done as they are asked. */
  begin(): void {
    if (this.ended) return;
    this.ended = true;
    for (const finish of [...this.underWay.keys()]) finish();
  }

  /** `write` as always; once the session is ending `atOnce` in its place, the same write without waiting. `write` then has to leave the file alone. */
  run<T>(write: () => Promise<T>, atOnce: () => T): Promise<T> {
    let resolve!: (value: T) => void, reject!: (error: unknown) => void;
    const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
    const finish = () => { this.underWay.delete(finish); try { resolve(atOnce()); } catch (error) { reject(error); } };
    if (this.ended) { finish(); return promise; }
    this.underWay.set(finish, promise);
    write().then(resolve, reject).finally(() => { this.underWay.delete(finish); });
    return promise;
  }

  /** Resolves once nothing is being written and no store had a next write waiting for the one before it (the quit). */
  async settled(): Promise<void> {
    while (this.underWay.size) {
      await Promise.allSettled(this.underWay.values());
      await new Promise(resolve => { setImmediate(resolve); }); // a store's next write starts now
    }
  }
}
/** The app's one. */
export const lastWrites = new LastWrites();

/** A whole file at once: a temporary beside it, on the disk, then its name. `started`: the temporary the usual write had made of the same data; `moving`: its rename was already handed to the system. */
export function replaceAtOnce(file: string, data: string | Uint8Array, started?: { readonly temporary: string; readonly moving: boolean }): void {
  if (started?.moving && within(() => !existsSync(started.temporary))) return;
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    const handle = openSync(temporary, 'wx', 0o600);
    try { writeFileSync(handle, data, 'utf8'); fsyncSync(handle); } finally { closeSync(handle); }
    let refused: unknown;
    if (!within(() => { try { renameSync(temporary, file); return true; } catch (error) { refused = error; return false; } })) throw refused;
  } catch (error) { rmSync(temporary, { force: true }); throw error; }
  if (started) { try { rmSync(started.temporary, { force: true }); } catch { /* still held by the write that was cut off */ } }
}

/** Appends `data` whole: nobody else appends to this file meanwhile (each file has one store, which asks one line at a time). */
export function appendWhole(file: string, data: string | Buffer, last: LastWrites = lastWrites): Promise<void> {
  const bytes = Buffer.from(data as Buffer);
  /** How long the file is once the bytes handed to the system are in it; null while none were. */
  let whole: number | null = null;
  return last.run(async () => {
    const handle = await open(file, 'a', 0o600);
    try {
      const { size } = await handle.stat();
      if (last.ending) return; // written at once instead
      whole = size + bytes.length;
      await appendFile(handle, bytes);
    } finally { await handle.close(); }
  }, () => {
    if (whole === null) appendFileSync(file, bytes, { mode: 0o600 });
    else if (!within(() => statSync(file).size >= whole!)) throw new Error('The last line was not written.');
  });
}

/** As long as a rename over a held file is asked again (atomic-file.ts). */
const removeDelays = [25, 50, 100, 200, 400] as const;

/** Takes a file away (missing is fine): what the user turned off or deleted is not there again at the next start. */
export function removeWhole(file: string, last: LastWrites = lastWrites): Promise<void> {
  return last.run(async () => {
    for (let attempt = 0; !last.ending; attempt++) {
      try { await rm(file, { force: true }); return; } catch (error) {
        const code = (error as NodeJS.ErrnoException).code; // another program holds it for a moment
        if ((code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY') || attempt >= removeDelays.length) throw error;
        await new Promise(resolve => { setTimeout(resolve, removeDelays[attempt]); });
      }
    }
  }, () => {
    let refused: unknown;
    // unlinkSync: a held file is refused at once; rmSync goes on asking by itself for longer.
    if (!within(() => { try { unlinkSync(file); return true; } catch (error) { refused = error; return (error as NodeJS.ErrnoException).code === 'ENOENT'; } })) throw refused;
  });
}

/** What a change has to read before it writes. Only for a change that is to be finished when the session ends; any other reading may be cut off. */
export function readFirst(file: string, last: LastWrites = lastWrites): Promise<string> {
  return last.run(() => readFile(file, 'utf8'), () => readFileSync(file, 'utf8'));
}

/** The same for what is in a folder. */
export function namesFirst(directory: string, last: LastWrites = lastWrites): Promise<Dirent[]> {
  return last.run(() => readdir(directory, { withFileTypes: true }), () => readdirSync(directory, { withFileTypes: true }));
}

/** The folder a file goes into, made when it is not there. */
export function makeFolder(directory: string, last: LastWrites = lastWrites, mode?: number): Promise<void> {
  return last.run(async () => { await mkdir(directory, { recursive: true, mode }); }, () => { mkdirSync(directory, { recursive: true, mode }); });
}
