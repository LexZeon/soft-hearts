// 她的一天 (I-287 step 1i, docs/claude/2026-12-10-i287-step1i-switch-page-model.md): the user's own changes to her entries, from the page (a later batch
// shows them). Her entries are her data: a deletion goes into the recycle bin first and comes back whole (electron/memory/recycle/her-day-items-wiring.ts), an edit
// is the user's own words (cleaned and bounded, never her filter) and is marked as the user's (`edited`), and she never writes over either:
//  - an edited entry keeps the user's words (nothing of hers rewrites an entry's text; the evening wrap-up only marks what she keeps);
//  - a deleted entry leaves a mark of where it was, without its words (`removed`: its id and its block, storage.ts): the id is not given again, and
//    the block it hung on is not offered to her again nor taken from her (views.ts would offer a seen block with no entry; host.ts asks
//    `blockRemoved` first; filter.ts drops a draft on it), so she is not asked about the same stretch again.
// Every change goes through core.exclusive (the queue her other read-then-write changes take) and answers in the shape of outcomes.ts. Refused while her
// day is not recorded for her ('off': the shared gate, or her own switch) or her days file cannot be written ('blocked').
import type { HerDayEntry, HerDayRecord } from '../../../shared/memory/her-day/types';
import { cleanLine } from '../../../shared/memory/her-day/text';
import { REMOVED_KEPT } from '../../../shared/memory/her-day/storage';
import type { HerDayCore } from './core';
import { refused, savedFrom, type Saved } from './outcomes';
import { writeDays } from './day-writer';

const validId = (id: unknown): id is string => typeof id === 'string' && id.trim() !== '' && id.length <= 256 && !id.includes('\0');
const same = (a: HerDayEntry, b: HerDayEntry) => JSON.stringify(a) === JSON.stringify(b);
/** The longest text an entry may hold on the disk (storage.ts readEntry): an edit longer than this is refused, never cut. */
export const entryTextLimit = (core: HerDayCore) => Math.max(core.knobs.entry.charsZh, core.knobs.entry.charsEn) * 2;

/** Whether the user deleted an entry that hung on this block of this day (she is not asked about it again). */
export function blockRemoved(core: HerDayCore, characterId: string, date: string, block: string): boolean {
  return !!block && !!core.store.day(characterId, date)?.removed?.some(mark => mark.block === block);
}

async function change(core: HerDayCore, characterId: string, date: string, entryId: string, expected: HerDayEntry | null,
  edit: (record: HerDayRecord, entry: HerDayEntry) => HerDayRecord | 'too-long' | 'unchanged'): Promise<Saved<HerDayEntry | null>> {
  return core.exclusive(async () => {
    if (!core.enabled() || core.ownOff(characterId)) return refused('off');
    if (!validId(characterId) || !core.options.characterExists(characterId)) return refused('no-card');
    if (core.store.fileStates(characterId).days.blocked) return refused('blocked');
    const record = core.store.day(characterId, date);
    if (!record) return refused('no-day');
    const entry = record.entries.find(e => e.id === entryId);
    // What the page showed is not what is there now (she or another window changed it): nothing is done to what the user did not see.
    if (!entry || (expected && !same(entry, expected))) return refused('unchanged');
    const updated = edit(record, entry);
    if (updated === 'too-long' || updated === 'unchanged') return refused(updated);
    // Through the one writer of days: the time bar is rebuilt from what the ledger knows now; her entries, the marks and the user's words stay as they are.
    const { outcome } = await writeDays(core, characterId, [updated]);
    return savedFrom(outcome, updated.entries.find(e => e.id === entryId) ?? null);
  });
}

/**
 * The user deletes one of her entries (`expected`: the entry as the page showed it). Called by the bin's single deletion (recycle-wiring.ts `recycled`:
 * the entry is copied into the bin first, then this removes it). Leaves a mark of its id and block, without its words.
 */
export function removeEntry(core: HerDayCore, characterId: string, date: string, entryId: string, expected: HerDayEntry | null): Promise<Saved<HerDayEntry | null>> {
  return change(core, characterId, date, entryId, expected, (record, entry) => {
    const removed = [...(record.removed ?? []).filter(mark => mark.id !== entry.id), { id: entry.id, block: entry.block }].slice(-REMOVED_KEPT);
    return { ...record, entries: record.entries.filter(e => e.id !== entry.id), removed };
  }).then(saved => (saved.ok ? { ...saved, value: null } : saved));
}

/** The user changes the words of one of her entries: cleaned (one line), bounded (refused when too long, never cut), marked as the user's. */
export function editEntryText(core: HerDayCore, characterId: string, date: string, entryId: string, text: unknown, expected: HerDayEntry | null): Promise<Saved<HerDayEntry | null>> {
  const words = cleanLine(text);
  return change(core, characterId, date, entryId, expected, (record, entry) => {
    if (!words || words === entry.text) return 'unchanged';
    if (Array.from(words).length > entryTextLimit(core)) return 'too-long';
    const edited: HerDayEntry = { ...entry, text: words, edited: Math.floor(core.now()) };
    return { ...record, entries: record.entries.map(e => (e.id === entry.id ? edited : e)) };
  });
}
