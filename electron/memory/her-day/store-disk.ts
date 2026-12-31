// 她的一天: the store's own disk steps (store.ts uses them; nothing else should). Reading one of her files, and taking several of them away as one step.
//
// Taking away (step 1j): the user's deletions and the bin's restore remove two or four of her files. Removed one by one, a failure in the middle left
// some gone and some there, and the copy still held in memory was written back by the next write (the old came back). Now every file is first moved
// aside under a name nobody reads; only when all of them are aside are they deleted. A move that fails puts the ones already moved back and throws:
// either all of them are gone from their names or none is. Left-overs of a delete that failed after that are swept the next time.
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import path from 'node:path';

const MAX_BYTES = 4_000_000;
const TOO_LARGE = 'her-day file too large';
const ASIDE = '.taking';

export const missing = (error: unknown) => (error as NodeJS.ErrnoException)?.code === 'ENOENT';

/** The text of a file, null when it is not there; a file that cannot be read, or is too large, throws. */
export function readText(file: string, maxBytes = MAX_BYTES): string | null {
  try {
    const text = readFileSync(file, 'utf8');
    if (Buffer.byteLength(text) > maxBytes) throw Error(TOO_LARGE);
    return text;
  } catch (error) { if (missing(error)) return null; throw error; }
}

/** Why a read threw: too large, or the disk did not give it. */
export const thrown = (error: unknown): 'too-large' | 'unreadable' => (error instanceof Error && error.message === TOO_LARGE ? 'too-large' : 'unreadable');

/** Left-overs of earlier takes of these files (a delete that failed after everything was aside). */
function leftOvers(files: readonly string[]): string[] {
  const out: string[] = [];
  for (const folder of new Set(files.map(file => path.dirname(file)))) {
    let names: string[] = [];
    try { names = readdirSync(folder); } catch { continue; }
    for (const file of files.filter(f => path.dirname(f) === folder)) {
      const prefix = `${path.basename(file)}.`;
      for (const name of names) if (name.startsWith(prefix) && name.endsWith(ASIDE)) out.push(path.join(folder, name));
    }
  }
  return out;
}

/**
 * Removes these files as one step: all of them, or (when a move fails) none of them, and the error goes to the caller. A file that is not there counts
 * as taken. `move` is the rename to use (tests hand in one that fails).
 */
export async function takeFiles(files: readonly string[], move: typeof rename = rename): Promise<void> {
  const aside: Array<{ file: string; parked: string }> = [];
  try {
    for (const file of files) {
      const parked = `${file}.${randomUUID()}${ASIDE}`;
      try { await move(file, parked); } catch (error) { if (missing(error)) continue; throw error; }
      aside.push({ file, parked });
    }
  } catch (error) {
    for (const { file, parked } of aside.reverse()) { try { await move(parked, file); } catch { /* the rest still go back */ } }
    throw error;
  }
  const failed: unknown[] = [];
  for (const parked of new Set([...aside.map(a => a.parked), ...leftOvers(files)])) {
    try { await rm(parked, { recursive: true, force: true, maxRetries: 3 }); } catch (error) { failed.push(error); }
  }
  if (failed.length) throw failed[0];
}
