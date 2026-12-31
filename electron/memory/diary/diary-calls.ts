import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { makeFolder } from '../../foundation/at-once';
import { atomicWriteFile, type AtomicFileWriter } from '../../foundation/atomic-file';
import { DIARY_LIMITS } from './diary-data';

/**
 * How many diary calls one local day may make, whatever became of them. A call that fails (offline, quota, login) uses up none of a diary day's
 * three tries (diary-writer.ts), so this is what keeps a long outage, a crash or many restarts from asking without end. The number is what three
 * tries for each of the three backfilled days already came to. Kept in a small file of its own (a date and a count, nothing else).
 */
export const DIARY_CALLS_PER_DAY = DIARY_LIMITS.attemptsPerDay * DIARY_LIMITS.backfillDays;

export interface DiaryCallBudget {
  /** Counts one call of local day `day`, before it is made. False: no call (the day's are used up, or the count cannot be kept). */
  take(day: string): Promise<boolean>;
}

/** `file` null: kept in memory only. */
export function createDiaryCalls(file: string | null = null, write: AtomicFileWriter = atomicWriteFile): DiaryCallBudget {
  let kept: { day: string; count: number } | null = null;
  const load = async (): Promise<{ day: string; count: number } | null> => {
    if (file === null) return { day: '', count: 0 };
    let text: string;
    try { text = await readFile(file, 'utf8'); } catch (error) { return (error as NodeJS.ErrnoException)?.code === 'ENOENT' ? { day: '', count: 0 } : null; }
    try {
      const value = JSON.parse(text) as { day?: unknown; count?: unknown };
      if (typeof value.day === 'string' && Number.isSafeInteger(value.count) && (value.count as number) >= 0) return { day: value.day, count: value.count as number };
    } catch { /* Damaged: counted from nothing again. */ }
    return { day: '', count: 0 };
  };
  return {
    async take(day) {
      kept ??= await load();
      if (!kept) return false; // There, and not readable: opened again next time.
      const count = kept.day === day ? kept.count : 0;
      if (count >= DIARY_CALLS_PER_DAY) return false;
      const next = { day, count: count + 1 };
      if (file !== null) {
        try { await makeFolder(path.dirname(file)); await write(file, JSON.stringify(next)); } catch { return false; }
      }
      kept = next;
      return true;
    },
  };
}
