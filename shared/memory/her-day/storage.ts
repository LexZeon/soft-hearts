// 她的一天: the file format (I-287 step 1a). One JSON object per line; a line is a day or the world page; every line carries its format version.
// Reading is wide in, strict out: a line or a part that cannot be read is dropped (counted) and never takes the others with it; what is read is
// cleaned and bounded, so a hand-edited or damaged file cannot put an oversized or half-formed thing in front of her. Writing is one line per record.
// Pure: no disk. The host (electron/memory/her-day, step 1b) reads and writes the text.
import { HER_DAY_KNOBS, type HerDayKnobs } from '../../behaviors/her-day/knobs';
import { isHerLifeActivity } from '../../stage';
import { cleanLine, clipLine, latinLineMax } from './text';
import type { HerDayBlock, HerDayEntry, HerDayRecord, HerDayRemoved, HerWorldPage } from './types';
import { isEntrySource, isEntryTell, isUnseenReason } from './types';
import { readWorldPage } from './world';

/** The format version written on every line. A line with a higher number is from a newer app: it is kept out (counted as `newer`), not guessed at. */
export const HER_DAY_FORMAT = 1;
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const int = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value);
const count = (value: unknown) => (int(value) && value >= 0 ? value : 0);

function readBlock(value: unknown): HerDayBlock | null {
  if (!isObject(value) || typeof value.id !== 'string' || !value.id || !int(value.from) || !int(value.to) || value.to <= value.from) return null;
  const base = { id: value.id, from: value.from, to: value.to };
  if (value.kind === 'seen' && isHerLifeActivity(value.activity)) return { kind: 'seen', ...base, activity: value.activity };
  if (value.kind === 'with-you') return { kind: 'with-you', ...base, chats: count(value.chats), pats: count(value.pats), feeds: count(value.feeds) };
  if (value.kind === 'unseen' && isUnseenReason(value.reason)) return { kind: 'unseen', ...base, reason: value.reason };
  return null;
}

function readEntry(value: unknown, knobs: HerDayKnobs): HerDayEntry | null {
  if (!isObject(value) || typeof value.id !== 'string' || !/^e\d+$/u.test(value.id) || !int(value.at) || !isEntrySource(value.source)) return null;
  const text = cleanLine(value.text);
  if (!text || Array.from(text).length > Math.max(knobs.entry.charsZh, knobs.entry.charsEn) * 2) return null;
  const entry: HerDayEntry = {
    id: value.id, block: typeof value.block === 'string' ? value.block : '', at: value.at, text, source: value.source,
    keep: value.keep === true, tell: isEntryTell(value.tell) ? value.tell : 'private',
    uses: Array.isArray(value.uses) ? value.uses.filter((id): id is string => typeof id === 'string' && /^w\d+$/u.test(id)) : [],
  };
  const adds = value.adds;
  if (isObject(adds) && (adds.kind === 'place' || adds.kind === 'being') && cleanLine(adds.name)) entry.adds = { kind: adds.kind, name: cleanLine(adds.name), note: cleanLine(adds.note) };
  if (int(value.edited) && value.edited >= 0) entry.edited = value.edited;
  return entry;
}
/** One entry as the file would read it (the recycle bin checks what it puts back with this), or null. */
export const readHerDayEntry = (value: unknown, knobs: HerDayKnobs = HER_DAY_KNOBS): HerDayEntry | null => readEntry(value, knobs);
/** How many marks of deleted entries a day keeps (the oldest go first). */
export const REMOVED_KEPT = 200;
function readRemoved(value: unknown): HerDayRemoved[] {
  const seen = new Set<string>();
  return (Array.isArray(value) ? value : []).flatMap(mark => {
    if (!isObject(mark) || typeof mark.id !== 'string' || !/^e\d+$/u.test(mark.id) || typeof mark.block !== 'string' || mark.block.length > 64 || seen.has(mark.id)) return [];
    seen.add(mark.id); return [{ id: mark.id, block: mark.block }];
  }).slice(-REMOVED_KEPT);
}

export function readDayRecord(value: unknown, knobs: HerDayKnobs = HER_DAY_KNOBS): HerDayRecord | null {
  if (!isObject(value) || typeof value.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value.date)) return null;
  const blocks = (Array.isArray(value.blocks) ? value.blocks : []).flatMap(b => { const x = readBlock(b); return x ? [x] : []; }).slice(0, knobs.store.maxBlocksPerDay);
  const seen = new Set<string>();
  const entries = (Array.isArray(value.entries) ? value.entries : []).flatMap(e => {
    const x = readEntry(e, knobs);
    if (!x || seen.has(x.id)) return [];
    seen.add(x.id); return [x];
  }).slice(0, knobs.day.entriesPerDay);
  const next = (Array.isArray(value.next) ? value.next : []).map(cleanLine).filter(Boolean)
    .map(line => clipLine(line, latinLineMax(knobs.day.nextChars))).filter(Boolean).slice(0, knobs.day.nextItems);
  const removed = readRemoved(value.removed);
  return { date: value.date, blocks, entries, next, ...(removed.length ? { removed } : {}) };
}

export const serializeDay = (record: HerDayRecord): string => JSON.stringify({ v: HER_DAY_FORMAT, type: 'day', ...record });
export const serializeWorld = (page: HerWorldPage): string => JSON.stringify({ v: HER_DAY_FORMAT, type: 'world', items: page.items, ...(page.top ? { top: page.top } : {}), ...(page.banned && page.bannedBy ? { banned: page.banned, bannedBy: page.bannedBy } : {}) });

export interface ReadStore { days: HerDayRecord[]; world: HerWorldPage | null; dropped: number; newer: number }

/** A whole file. A later line for the same day (or the world) replaces the earlier one, so an update can be appended. Days come back oldest first. */
export function readStore(text: unknown, knobs: HerDayKnobs = HER_DAY_KNOBS): ReadStore {
  const days = new Map<string, HerDayRecord>();
  let world: HerWorldPage | null = null, dropped = 0, newer = 0;
  for (const line of typeof text === 'string' ? text.split(/\r?\n/u) : []) {
    if (!line.trim()) continue;
    let data: unknown;
    try { data = JSON.parse(line); } catch { dropped++; continue; }
    if (!isObject(data) || !int(data.v) || data.v < 1) { dropped++; continue; }
    if (data.v > HER_DAY_FORMAT) { newer++; continue; }
    // A line whose parts are not even arrays is a broken line, not an empty record: it must not replace
    // the good line for that day (or the good world page) that came before it.
    if (data.type === 'day' && (!Array.isArray(data.blocks) || !Array.isArray(data.entries))) { dropped++; continue; }
    if (data.type === 'world' && !Array.isArray(data.items)) { dropped++; continue; }
    // A line of the right shape with something in it and not one part readable is damaged too (hand-edited, cut): the same rule. A line the user
    // emptied on purpose holds empty arrays, which is valid and takes effect.
    if (data.type === 'day') {
      const record = readDayRecord(data, knobs), given = (data.blocks as unknown[]).length + (data.entries as unknown[]).length;
      if (record && !(given > 0 && record.blocks.length + record.entries.length === 0)) days.set(record.date, record); else dropped++;
    } else if (data.type === 'world') {
      const page = readWorldPage(data, knobs);
      if ((data.items as unknown[]).length > 0 && page.items.length === 0) dropped++; else world = page;
    } else dropped++;
  }
  return { days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)), world, dropped, newer };
}

/** The records a file keeps: the newest knobs.store.daysKept days. */
export const pruneDays = (days: readonly HerDayRecord[], knobs: HerDayKnobs = HER_DAY_KNOBS): HerDayRecord[] =>
  days.slice().sort((a, b) => a.date.localeCompare(b.date)).slice(-knobs.store.daysKept);

const DAY_MS = 86_400_000;
const keyMs = (key: string) => Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10)));
/** Whole calendar days from `from` to `to` (both 'YYYY-MM-DD'). */
export const daysBetween = (from: string, to: string): number => Math.round((keyMs(to) - keyMs(from)) / DAY_MS);

/**
 * Entries of days older than knobs.memory.keepDays that she marked "keep": what goes on into the chat notes (step 3 does the going on; the
 * rest stays in the diary). Entries she let go of (`tell` 'let-go') do not go on whatever their mark.
 */
export function agedKeepers(days: readonly HerDayRecord[], today: string, knobs: HerDayKnobs = HER_DAY_KNOBS): Array<{ date: string; entry: HerDayEntry }> {
  return days.filter(d => daysBetween(d.date, today) > knobs.memory.keepDays).flatMap(d => d.entries.filter(e => e.keep && e.tell !== 'let-go').map(entry => ({ date: d.date, entry })));
}
