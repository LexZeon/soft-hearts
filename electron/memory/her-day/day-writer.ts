// 她的一天 (I-287 step 1j, docs/claude/2026-12-11-i287-step1j-unwitnessed-time.md): THE way a day record reaches the store. Whatever is written about a day
// (the time bar's own rebuild, her entries taken in, the evening wrap-up, the user's edit or deletion) comes through writeDays here, and here the time bar is
// rebuilt from what the ledger knows now; her entries, the marks of deleted ones (`removed`), the user's edits (`edited`) and "next" are kept as they are
// (days.ts dayWithBlocks; a block something of hers hangs on is kept as it is too). So no caller writes a time bar it read earlier back over a hole made
// since (the step 1n review, R3), and a caller added later cannot forget it: tests/her-day-one-writer.test.ts finds every call of the store's day writes in
// electron/ and shared/ and allows only this file and the store itself.
// The one write of a day that does not come here: store.putEntryBack, the bin putting one of her entries back. It is the user's own undo and is allowed
// with the gates closed, when a rebuild would write the closed time into her bar; and it changes no block: the entry goes back on the block its deletion
// mark kept (days.ts keepPinned), the rest of the record is what the store already holds, and the next write through here rebuilds it.
import type { HerDayCalendar, HerDayRecord, HerWorldPage } from '../../../shared/memory/her-day/types';
import type { HerDayCore } from './core';
import { dayWithBlocks } from './days';
import type { PutOutcome } from './store';

/** An instant inside a local date (the date's own key does not say which instant; the calendar does). */
export function instantOf(date: string, calendar: HerDayCalendar): number | null {
  const noon = Date.parse(`${date}T12:00:00Z`);
  if (!Number.isFinite(noon)) return null;
  for (let hours = 0; hours <= 14; hours++) for (const sign of [1, -1]) { const at = noon + sign * hours * 3_600_000; if (calendar.dateKey(at) === date) return at; }
  return null;
}

/** An empty record of a date (a day nothing has been written about yet). */
export const blankDay = (date: string): HerDayRecord => ({ date, blocks: [], entries: [], next: [] });

/**
 * Writes day records, each with its time bar rebuilt from what is known at `now` (and, when given, her world page with them). `records` are what the
 * caller wants kept of each day: its entries, removed marks and "next"; their blocks are only what the rebuild starts from (the kept ones, and a past
 * day's screen blocks once her own-life log has let that day go). 'off' without reading anything while her day is not recorded (the shared gate, or her
 * own switch). Returns the store's answer and the records as written.
 */
export async function writeDays(core: HerDayCore, characterId: string, records: readonly HerDayRecord[], world?: HerWorldPage, now = core.now()): Promise<{ outcome: PutOutcome; records: HerDayRecord[] }> {
  if (!core.enabled() || core.ownOff(characterId)) return { outcome: 'off', records: [] };
  const view = core.gaps(characterId, now);
  const ledger = core.ledger(characterId), lifeLog = core.options.lifeLog(characterId, now);
  const rebuilt = records.map(record => {
    const at = instantOf(record.date, core.calendar);
    // A day past the ones she reads is written as it is: the ledger no longer knows its time, and a rebuild would take its time bar away.
    return at === null || core.store.isEarlier(characterId, record.date) ? structuredClone(record) : dayWithBlocks({ record, at, calendar: core.calendar, lifeLog, ledger, view, now }, core.knobs);
  });
  return { outcome: await core.store.writeDays(characterId, rebuilt, world), records: rebuilt };
}
