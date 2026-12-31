// 她的一天: what the store holds of one character, read from her four files (store.ts uses it; nothing else should). Each file has its own part of what is
// held, and `readInto` reads one file into its part and leaves the other three as they are: the bin putting ONE file back must not take an edit of another
// file that is still held because the disk did not take it (docs/claude/2026-12-11-deepseek-c517.md item 2). No writing here.
import type { HerDayKnobs } from '../../../shared/behaviors/her-day/knobs';
import { readStore } from '../../../shared/memory/her-day/storage';
import type { HerDayRecord, HerWorldPage } from '../../../shared/memory/her-day/types';
import { emptyLedger, readLedger, type HerDayLedger } from './ledger';
import { defaultSettings, readSettings, type HerDaySettings } from './settings';
import { thrown } from './store-disk';
import type { Earlier } from './store-earlier';

/** Her four files. */
export type HerDayFileKind = 'days' | 'world' | 'ledger' | 'settings';
/**
 * Why one of her files cannot be used as it is (the page says which, and offers a different way out for each; page.ts):
 *  - 'damaged':    there and not readable as what it should be (for her days: not one day reads; a ledger reads as empty and is written over, see README);
 *  - 'too-large':  bigger than the store reads;
 *  - 'newer':      written by a newer app (only that app reads it: nothing here offers to start over);
 *  - 'unreadable': the disk did not give it (permissions, a lock).
 */
export type HerDayFileProblem = 'damaged' | 'too-large' | 'newer' | 'unreadable';
export interface Loaded {
  /** The days she no longer reads, once someone asked for them (store-earlier.ts); dropped when the days file is read again. */
  earlier?: Earlier;
  days: HerDayRecord[]; world: HerWorldPage | null; ledger: HerDayLedger; settings: HerDaySettings;
  blocked: Record<HerDayFileKind, boolean>;
  /** Why a file is blocked (or, for the ledger, read as empty), null when it is fine or missing. */
  problems: Record<HerDayFileKind, HerDayFileProblem | null>;
  /** Whether the file was there when it was read. */
  present: Record<HerDayFileKind, boolean>;
  /** What is held and not yet in its file (a write failed, or the world page was read from the old place). */
  dirty: { days: boolean; world: boolean; settings: boolean; ledger: boolean };
  /** A world page found as a line of the days file (an earlier build): carried on in the days file until it is in its own file. */
  legacyWorld: HerWorldPage | null;
  /** The "written until" pointer as the ledger file has it now (null: none, or no file). */
  pointerOnDisk: number | null;
}
/** The text of one of her files, null when it is not there; throws when it cannot be read. */
type TextOf = (kind: HerDayFileKind) => string | null;

function nothing(): Loaded {
  return { days: [], world: null, ledger: emptyLedger(), settings: defaultSettings(), blocked: { days: false, world: false, ledger: false, settings: false },
    problems: { days: null, world: null, ledger: null, settings: null }, present: { days: false, world: false, ledger: false, settings: false },
    dirty: { days: false, world: false, settings: false, ledger: false }, legacyWorld: null, pointerOnDisk: null };
}

/** Her four files as they are on the disk. */
export function readAll(textOf: TextOf, knobs: HerDayKnobs): Loaded {
  const loaded = nothing();
  readDays(loaded, textOf, knobs);
  readWorld(loaded, textOf, knobs, loaded.legacyWorld);
  readLedgerFile(loaded, textOf);
  readSettingsFile(loaded, textOf);
  return loaded;
}

/** One file read again into what is held; the other three, and their changes still waiting for the disk, stay. */
export function readInto(loaded: Loaded, kind: HerDayFileKind, textOf: TextOf, knobs: HerDayKnobs): void {
  if (kind === 'ledger') return readLedgerFile(loaded, textOf);
  if (kind === 'settings') return readSettingsFile(loaded, textOf);
  if (kind === 'world') return readWorld(loaded, textOf, knobs, lineInDays(textOf, knobs));
  const carried = loaded.legacyWorld, page = loaded.world;
  readDays(loaded, textOf, knobs);
  if (loaded.present.world && !loaded.blocked.world) loaded.legacyWorld = null; // her page has its own file: an old line in the days file says nothing
  else if (carried && page) loaded.legacyWorld = page; // the page only this copy still has: the days file goes on carrying it until it is in its own file
  else if (loaded.legacyWorld && !page && !loaded.blocked.world) { loaded.world = loaded.legacyWorld; loaded.dirty.world = true; }
}

function reset(loaded: Loaded, kind: HerDayFileKind): (problem: HerDayFileProblem) => void {
  loaded.blocked[kind] = false; loaded.problems[kind] = null; loaded.present[kind] = false;
  return problem => { loaded.blocked[kind] = true; loaded.problems[kind] = problem; };
}

function readDays(loaded: Loaded, textOf: TextOf, knobs: HerDayKnobs): void {
  const fail = reset(loaded, 'days');
  loaded.days = []; loaded.legacyWorld = null; loaded.dirty.days = false; loaded.earlier = undefined;
  try {
    const text = textOf('days');
    if (text === null) return;
    loaded.present.days = true;
    const read = readStore(text, knobs);
    loaded.days = read.days; loaded.legacyWorld = read.world;
    if (read.newer > 0) fail('newer'); // lines of a newer app: kept as they are, nothing is written over them
    // Lines are there and not one day could be read: not ours to write over either (a reader that is wrong would take every day she has).
    else if (read.dropped > 0 && read.days.length === 0) fail('damaged');
  } catch (error) { loaded.present.days = true; fail(thrown(error)); }
}

/** The world page an earlier build kept as a line of the days file, as the file has it now. */
function lineInDays(textOf: TextOf, knobs: HerDayKnobs): HerWorldPage | null {
  try { const text = textOf('days'); return text === null ? null : readStore(text, knobs).world; } catch { return null; }
}

function readWorld(loaded: Loaded, textOf: TextOf, knobs: HerDayKnobs, line: HerWorldPage | null): void {
  const fail = reset(loaded, 'world');
  loaded.world = null; loaded.legacyWorld = line; loaded.dirty.world = false;
  try {
    const text = textOf('world');
    if (text !== null) loaded.present.world = true;
    const read = text === null ? null : readStore(text, knobs);
    // A file that is there but holds only damaged lines, or a newer app's: not a page, and not ours to write over.
    if (read && (read.newer > 0 || (read.world === null && read.dropped > 0))) fail(read.newer > 0 ? 'newer' : 'damaged');
    else if (read?.world) { loaded.world = read.world; loaded.legacyWorld = null; }
    else if (line) { loaded.world = line; loaded.dirty.world = true; } // the old place: moved to its own file by the next write
  } catch (error) { loaded.present.world = true; fail(thrown(error)); }
}

function readLedgerFile(loaded: Loaded, textOf: TextOf): void {
  const fail = reset(loaded, 'ledger');
  loaded.ledger = emptyLedger(); loaded.pointerOnDisk = null; loaded.dirty.ledger = false;
  try {
    const text = textOf('ledger');
    if (text === null) return;
    loaded.present.ledger = true;
    const read = readLedger(text);
    loaded.ledger = read.ledger; loaded.pointerOnDisk = read.ledger.writtenUntil;
    if (read.newer) fail('newer');
    else if (read.damaged) loaded.problems.ledger = 'damaged'; // read as empty and written over by the next write: a lost ledger is only a bigger hole
  } catch (error) { loaded.present.ledger = true; fail(thrown(error)); }
}

function readSettingsFile(loaded: Loaded, textOf: TextOf): void {
  const fail = reset(loaded, 'settings');
  loaded.settings = defaultSettings(); loaded.dirty.settings = false;
  try {
    const text = textOf('settings');
    if (text === null) return;
    loaded.present.settings = true;
    const read = readSettings(text);
    loaded.settings = read.settings;
    // Not knowing the user's choice is not "on": she is off (dayOn) until the file is mended or the user starts it over.
    if (read.newer) fail('newer'); else if (read.damaged) fail('damaged');
  } catch (error) { loaded.present.settings = true; fail(thrown(error)); }
}
