// 她的一天: the days past the ones she reads (docs/claude/2026-12-25-kept-memory.md). The store keeps the newest knobs.store.daysKept days in her
// days file, which is what she reads; older ones are not deleted any more, they move to `<key>.earlier.jsonl` beside it. Only the user's side
// reads that file (the page, an edit or deletion there, the recycle bin), and only when asked: never while a turn is being made for a day she has.
// It is never written over when it cannot be read, and past its size nothing moves into it (the older days then stay in the days file, still
// not read by her); the page says so from EARLIER_NEARLY on. store.ts uses this; nothing else should.
import path from 'node:path';
import type { HerDayKnobs } from '../../../shared/behaviors/her-day/knobs';
import { readStore, serializeDay } from '../../../shared/memory/her-day/storage';
import type { HerDayRecord } from '../../../shared/memory/her-day/types';
import { characterKey } from '../memory-keywords/store';
import { readText, thrown } from './store-disk';
import { earlierName } from './store-files';

export const EARLIER_MAX_BYTES = 32_000_000;
export const EARLIER_NEARLY = 0.8;

export interface Earlier {
  /** Oldest first. */
  days: HerDayRecord[];
  /** The file is there and cannot be used: nothing is written to it. */
  problem: 'damaged' | 'too-large' | 'newer' | 'unreadable' | null;
  bytes: number;
}

export const byDate = (days: readonly HerDayRecord[]): HerDayRecord[] => days.slice().sort((a, b) => a.date.localeCompare(b.date));

export function readEarlier(file: string, knobs: HerDayKnobs, maxBytes: number): Earlier {
  try {
    const text = readText(file, maxBytes);
    if (text === null) return { days: [], problem: null, bytes: 0 };
    const read = readStore(text, knobs);
    const problem = read.newer > 0 ? 'newer' as const : read.dropped > 0 && read.days.length === 0 ? 'damaged' as const : null;
    return { days: read.days, problem, bytes: Buffer.byteLength(text) };
  } catch (error) { return { days: [], problem: thrown(error), bytes: 0 }; }
}

/** `incoming` over `older`, by date. An entry only the older record has stays, unless the newer one marks it as deleted by the user. */
export function mergeDays(older: readonly HerDayRecord[], incoming: readonly HerDayRecord[]): HerDayRecord[] {
  const out = new Map(older.map(day => [day.date, day]));
  for (const day of incoming) {
    const before = out.get(day.date);
    const gone = new Set([...day.entries, ...(day.removed ?? [])].map(entry => entry.id));
    const only = before?.entries.filter(entry => !gone.has(entry.id)) ?? [];
    out.set(day.date, only.length ? { ...day, entries: [...only, ...day.entries] } : day);
  }
  return byDate([...out.values()]);
}

/** The earlier file with `days` in it: its new content, or null when it must not be written (unreadable, or it would pass its size). */
export function withMoved(earlier: Earlier, days: readonly HerDayRecord[], maxBytes: number): { text: string; next: Earlier } | null {
  if (earlier.problem) return null;
  const merged = mergeDays(earlier.days, days);
  const text = `${merged.map(serializeDay).join('\n')}\n`;
  const bytes = Buffer.byteLength(text);
  return bytes > maxBytes ? null : { text, next: { days: merged, problem: null, bytes } };
}

/** The part of what is held of her that this needs (store-read.ts Loaded). */
interface Held { days: HerDayRecord[]; earlier?: Earlier }

/** What the store asks about the days on either side of the ones she reads. */
export class EarlierDays {
  private readonly max: number;
  constructor(private readonly folder: string, private readonly knobs: HerDayKnobs, private readonly write: (file: string, text: string) => Promise<void>, maxBytes = EARLIER_MAX_BYTES) { this.max = maxBytes; }
  file(characterId: string): string { return path.join(this.folder, earlierName(characterKey(characterId))); }
  private of(characterId: string, held: Held): Earlier { return held.earlier ??= readEarlier(this.file(characterId), this.knobs, this.max); }
  /** The days she reads: the newest ones. */
  window(held: Held): HerDayRecord[] { return byDate(held.days).slice(-this.knobs.store.daysKept); }
  /** A day she has, from her days file or, for a date older than the ones she reads (or with no days file), from the earlier one. */
  find(characterId: string, held: Held, date: string): HerDayRecord | undefined {
    const first = this.window(held)[0]?.date;
    return held.days.find(day => day.date === date) ?? (first === undefined || date < first ? this.older(characterId, held, date) : undefined);
  }
  /** A day she has and no longer reads. A date there is no record of yet is not one. */
  putAway(characterId: string, held: Held, date: string): boolean { return !!this.find(characterId, held, date) && !this.window(held).some(day => day.date === date); }
  /** One she had before these (the bin putting an entry back). */
  older(characterId: string, held: Held, date: string): HerDayRecord | undefined { return this.of(characterId, held).days.find(day => day.date === date); }
  all(characterId: string, held: Held): HerDayRecord[] { return mergeDays(this.of(characterId, held).days, held.days); }
  state(characterId: string, held: Held): { count: number; nearlyFull: boolean; problem: Earlier['problem'] } {
    const earlier = this.of(characterId, held), read = new Set(this.window(held).map(day => day.date));
    // The ones the page lists once unfolded: those with something written.
    const older = this.all(characterId, held).filter(day => !read.has(day.date) && (day.entries.length || day.next.length));
    return { count: older.length, nearlyFull: earlier.bytes > this.max * EARLIER_NEARLY, problem: earlier.problem };
  }
  /** The days past the ones she reads go into their own file first; only then do they leave the days file. When they cannot, they stay in it. */
  async move(characterId: string, held: Held): Promise<void> {
    held.days = byDate(held.days);
    const over = held.days.length - this.knobs.store.daysKept;
    if (over <= 0) return;
    const moved = withMoved(this.of(characterId, held), held.days.slice(0, over), this.max);
    if (!moved) return;
    try { await this.write(this.file(characterId), moved.text); } catch { return; }
    held.earlier = moved.next; held.days = held.days.slice(over);
  }
}
