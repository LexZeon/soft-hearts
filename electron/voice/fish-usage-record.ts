import { copyFileSync, constants, readFileSync } from 'node:fs';

// The Drama 3 usage file as it is read at start (docs/claude/2026-12-24-spending-record-survives.md). Only "there is no file" means
// nothing was spent. A file that is there and cannot be opened, or does not hold a record, is never read as zero.

/** What is on disk. `unknownMonth`: that month's total cannot be known (its record was damaged and is kept beside). */
export interface FishUsageRecord { month: string; bytes: number; spentMicroUsd: number; noticedMonth: string | null; unknownMonth: string | null }
/** The latest month, with the months before it kept (the computer's clock may have been thrown forward and brought back). */
export interface FishUsageHistory extends FishUsageRecord { earlier: FishUsageRecord[] }

export type FishUsageFile =
  | { kind: 'record'; record: FishUsageHistory }
  /** No such file: the first use. */
  | { kind: 'none' }
  /** It could not be opened (held by another program, no access): try again later, write nothing over it. */
  | { kind: 'closed' }
  /** It was read and is not a record. */
  | { kind: 'damaged' };

const MONTH = /^\d{4}-\d{2}$/u;
const count = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

function month(value: unknown): FishUsageRecord | null {
  const raw = value as Record<string, unknown> | null;
  if (!raw || typeof raw.month !== 'string' || !MONTH.test(raw.month) || !count(raw.bytes) || !count(raw.spentMicroUsd)) return null;
  return { month: raw.month, bytes: raw.bytes, spentMicroUsd: raw.spentMicroUsd,
    noticedMonth: typeof raw.noticedMonth === 'string' ? raw.noticedMonth : null,
    unknownMonth: typeof raw.unknownMonth === 'string' ? raw.unknownMonth : null };
}

export function readFishUsage(file: string, read: (file: string) => string = name => readFileSync(name, 'utf8')): FishUsageFile {
  let text: string;
  try { text = read(file); }
  catch (error) { return (error as NodeJS.ErrnoException)?.code === 'ENOENT' ? { kind: 'none' } : { kind: 'closed' }; }
  try {
    const raw = JSON.parse(text) as { earlier?: unknown };
    const latest = month(raw), before: unknown = raw?.earlier ?? [];
    if (!latest || !Array.isArray(before)) return { kind: 'damaged' };
    const earlier = before.map(month);
    if (!earlier.every(entry => entry !== null)) return { kind: 'damaged' };
    return { kind: 'record', record: { ...latest, earlier: earlier as FishUsageRecord[] } };
  } catch { return { kind: 'damaged' }; }
}

const fields = ({ month: at, bytes, spentMicroUsd, noticedMonth, unknownMonth }: FishUsageRecord) =>
  ({ month: at, bytes, spentMicroUsd, noticedMonth, ...(unknownMonth ? { unknownMonth } : {}) });
/** The latest month stays at the top level, where earlier versions of the app read it. */
export function fishUsageText(record: FishUsageHistory): string {
  return JSON.stringify({ version: 1, ...fields(record), ...(record.earlier.length ? { earlier: record.earlier.map(fields) } : {}) }, null, 2);
}

/** A damaged file is copied beside itself (never over an earlier copy) before anything is written in its place. Throws when it cannot. */
export function keepDamagedUsage(file: string, at: Date = new Date()): void {
  copyFileSync(file, `${file}.unreadable-${at.toISOString().replace(/[:.]/gu, '-')}`, constants.COPYFILE_EXCL);
}
