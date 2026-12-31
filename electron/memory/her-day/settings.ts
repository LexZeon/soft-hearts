// 她的一天 (I-287 step 1i): the fourth file of a character, `<key>.settings.json`: the user's own switch of 「她的一天」 for this character, and how many
// automatic calls for 「她的世界」 were made on each local date (so a card that always fails is not asked again at every start; world-writer.ts).
// Why a file of its own: it follows the character (her key, her folder, the bin's 'her-day' row takes it with her other files and brings it back with
// them), it is the user's choice and not her memory (deleting "画像" takes her days and the ledger, never this, like her world page), and it is not in
// the card (an exported card never carries it).
// Reading is strict about what it cannot know: a file that is there and cannot be read says nothing about the user's choice, so the store treats it as
// OFF and never writes over it (store.ts); only a missing file is the default (on). Pure: no disk, no clock.

export const SETTINGS_FORMAT = 1;
/** How many dates of world-page calls are kept (the newest; older dates are never asked about again). */
export const WORLD_TRIES_KEPT = 14;
const MAX_COUNT = 1000;

export interface WorldTry { date: string; count: number; lastAt: number }

export interface HerDaySettings {
  /** 「她的一天」 for this character: on (the default) or off. */
  on: boolean;
  /** When it last flipped (null: never, the default). */
  at: number | null;
  /**
   * Where the hole of the last off stretch begins: while off, the start of the hole that is still open (when it went off, or earlier when what was
   * waiting to be written was dropped then); after it came back on, the start of the hole that ended at `at` (the safety net reads it when the ledger
   * write of that hole never landed). Null: not known (the hole then begins at the last thing her ledger knows).
   */
  from: number | null;
  /** Automatic calls for her world page, per local date, oldest first (the user's own "regenerate" is never counted). */
  worldTries: WorldTry[];
}

export const defaultSettings = (): HerDaySettings => ({ on: true, at: null, from: null, worldTries: [] });
export const cloneSettings = (settings: HerDaySettings): HerDaySettings => ({ ...settings, worldTries: settings.worldTries.map(t => ({ ...t })) });

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const time = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const DATE = /^\d{4}-\d{2}-\d{2}$/u;

export interface ReadSettings {
  settings: HerDaySettings;
  /** The text was there and could not be read as settings (the store then treats her as off and never writes over it). */
  damaged: boolean;
  /** Written by a newer app (the same). */
  newer: boolean;
}

/** One file. Missing (null or blank): the default. A row of the counts that cannot be read is dropped; the switch itself must read, or the file is damaged. */
export function readSettings(text: unknown): ReadSettings {
  const out: ReadSettings = { settings: defaultSettings(), damaged: false, newer: false };
  if (typeof text !== 'string' || !text.trim()) return out;
  let data: unknown;
  try { data = JSON.parse(text); } catch { return { ...out, damaged: true }; }
  if (!isObject(data) || !Number.isSafeInteger(data.v) || (data.v as number) < 1) return { ...out, damaged: true };
  if ((data.v as number) > SETTINGS_FORMAT) return { ...out, newer: true };
  if (typeof data.on !== 'boolean' || (data.at !== null && data.at !== undefined && !time(data.at)) || (data.from !== null && data.from !== undefined && !time(data.from))) return { ...out, damaged: true };
  const tries: WorldTry[] = [];
  for (const row of Array.isArray(data.worldTries) ? data.worldTries : []) {
    if (!isObject(row) || typeof row.date !== 'string' || !DATE.test(row.date) || !Number.isSafeInteger(row.count) || (row.count as number) < 1 || !time(row.lastAt)) continue;
    if (tries.some(t => t.date === row.date)) continue;
    tries.push({ date: row.date, count: Math.min(MAX_COUNT, row.count as number), lastAt: row.lastAt });
  }
  out.settings = { on: data.on, at: time(data.at) ? data.at : null, from: time(data.from) ? data.from : null,
    worldTries: tries.sort((a, b) => a.date.localeCompare(b.date)).slice(-WORLD_TRIES_KEPT) };
  return out;
}

export const serializeSettings = (settings: HerDaySettings): string =>
  JSON.stringify({ v: SETTINGS_FORMAT, on: settings.on, at: settings.at, from: settings.from, worldTries: settings.worldTries });

/** How many automatic world-page calls were made on `date`. */
export const worldTriesOn = (settings: HerDaySettings, date: string): number => settings.worldTries.find(t => t.date === date)?.count ?? 0;

/**
 * One more automatic call on `date` at `at` (counted before the call goes out). The newest dates are kept, and always `date` itself (a clock set back
 * must not drop the count it is about to be asked for).
 */
export function withWorldTry(settings: HerDaySettings, date: string, at: number): HerDaySettings {
  const previous = worldTriesOn(settings, date);
  const others = settings.worldTries.filter(t => t.date !== date).sort((a, b) => a.date.localeCompare(b.date)).slice(-(WORLD_TRIES_KEPT - 1));
  const tries = [...others.map(t => ({ ...t })), { date, count: Math.min(MAX_COUNT, previous + 1), lastAt: Math.max(0, Math.floor(at)) }];
  return { ...cloneSettings(settings), worldTries: tries.sort((a, b) => a.date.localeCompare(b.date)) };
}
