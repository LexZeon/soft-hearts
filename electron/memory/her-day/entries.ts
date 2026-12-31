// 她的一天 (I-287 step 1b): the one door entries come in through, and the evening wrap-up. The model's answer has been read into drafts by the pure code
// (shared/memory/her-day/answers.ts); here the drafts go through the local filter (filter.ts: language and forbidden words from the character's card, the
// chat's own "note to herself" test, her world's ids, how many new people a day) and what passes is stored. What does not pass is dropped and counted by
// reason, never repaired. With 「允许记录」 off nothing is accepted, nothing is rebuilt and nothing is written.
import { markKept, type EveningAnswer } from '../../../shared/memory/her-day/answers';
import { acceptEntries, splitBlockRef, textProblem, type Dropped, type DropReason, type EntryFilterContext } from '../../../shared/memory/her-day/filter';
import { emptyWorld } from '../../../shared/memory/her-day/world';
import type { HerDayEntry, HerDayEntryDraft, HerDayEntrySource, HerDayRecord } from '../../../shared/memory/her-day/types';
import type { HerDayCard, HerDayCore } from './core';
import { refused, savedFrom, type Saved } from './outcomes';
import { instantOf, writeDays } from './day-writer';

export { instantOf };

export interface AcceptRequest {
  characterId: string;
  source: HerDayEntrySource;
  drafts: readonly HerDayEntryDraft[];
  /** The day she is writing in (default: today). An away entry may name another date in its block ('2026-12-09/u2200'). */
  defaultDate?: string;
  /** At most this many entries in this call (the return plan's count). */
  limit?: number;
}
export interface AcceptOutcome {
  /** The entries that passed and were taken in. Empty when nothing passed, or when the call was refused (`refused`). */
  kept: Array<{ date: string; entry: HerDayEntry }>;
  dropped: Dropped[];
  /**
   * False only when `kept` holds entries the disk does not have yet: the disk did not take the write, the entries are held in memory and the next write
   * that succeeds carries them. The caller does not ask the model for them again (a second try would find them as duplicates) and does not call them saved.
   * True otherwise: they are on the disk, or nothing was kept.
   */
  stored: boolean;
  /** Why nothing was done at all: the switch is off, the character has no card here, or her files cannot be written (a newer app's lines, a damaged or too large file). */
  refused?: 'off' | 'no-card' | 'blocked';
}

export const filterContext = (core: HerDayCore, card: HerDayCard, at: number): EntryFilterContext =>
  ({ language: card.language, bannedPhrases: card.bannedPhrases, addressTerms: [card.text], userNames: card.userNames, looksLikeNote: core.options.looksLikeNote, at });

const countDropped = (dropped: readonly Dropped[]): Partial<Record<DropReason, number>> => {
  const counts: Partial<Record<DropReason, number>> = {};
  for (const item of dropped) counts[item.reason] = (counts[item.reason] ?? 0) + 1;
  return counts;
};

export function acceptDrafts(core: HerDayCore, request: AcceptRequest): Promise<AcceptOutcome> {
  return core.exclusive(async () => {
    const { characterId, source } = request;
    const refuse = (refused: NonNullable<AcceptOutcome['refused']>): AcceptOutcome => ({ kept: [], dropped: [], stored: true, refused });
    if (!core.enabled()) return refuse('off');
    const card = core.options.card(characterId);
    if (!card) return refuse('no-card');
    const now = core.now(), calendar = core.calendar;
    const defaultDate = request.defaultDate ?? calendar.dateKey(now);

    // The days the drafts name. Today is rebuilt every time (it is live); another day only when it is not there or lacks a block a draft names.
    const wanted = new Map<string, string[]>([[defaultDate, []]]);
    for (const draft of request.drafts) { const ref = splitBlockRef(draft?.block, defaultDate); wanted.set(ref.date, [...(wanted.get(ref.date) ?? []), ref.id]); }
    const rebuild: number[] = [];
    for (const [date, ids] of wanted) {
      const at = date === calendar.dateKey(now) ? now : instantOf(date, calendar);
      if (at === null) continue;
      const record = core.store.day(characterId, date);
      if (date === calendar.dateKey(now) || !record || ids.some(id => id && !record.blocks.some(b => b.id === id))) rebuild.push(at);
    }
    // A disk that did not take the rebuilt days is not a refusal: they are held, the entries hang on them, and the write below (or the next one) carries them.
    if (rebuild.length && !await core.ensureDays(characterId, rebuild, now)) return refuse(core.enabled() ? 'blocked' : 'off');

    const records = [...wanted.keys()].flatMap(date => { const record = core.store.day(characterId, date); return record ? [record] : []; });
    const world = core.store.world(characterId) ?? emptyWorld();
    const result = acceptEntries({ records, world, drafts: request.drafts, source, context: filterContext(core, card, now), defaultDate, limit: request.limit }, core.knobs);
    const line = (kept: number, worldItems: number, unsaved = 0) => { try { core.options.journal?.({ characterId, source, kept, dropped: countDropped(result.dropped), worldItems, ...(unsaved > 0 ? { unsaved } : {}) }); } catch { /* a line in the journal never changes what she wrote */ } };
    if (!result.kept.length) { line(0, world.items.length); return { kept: [], dropped: result.dropped, stored: true }; }

    const touched = new Set(result.kept.map(k => k.date));
    const added = result.kept.some(k => k.entry.adds);
    const { outcome } = await writeDays(core, characterId, result.records.filter(r => touched.has(r.date)), added ? result.world : undefined, now);
    if (outcome === 'off' || outcome === 'blocked') { line(0, world.items.length); return { ...refuse(outcome), dropped: result.dropped }; }
    // 'kept': taken in and held; the disk will follow. Counted as kept, and counted again as not on the disk.
    line(result.kept.length, result.world.items.length, outcome === 'stored' ? 0 : result.kept.length);
    return { kept: result.kept, dropped: result.dropped, stored: outcome === 'stored' };
  });
}

/**
 * The evening wrap-up (it rides on the diary call): "接下来想做的" and the entries to remember are stored on that day's record. Checked first, cut after
 * (step 1j, R5): an item of "next" goes through the same text checks an entry does and only then is cut to the day's count; an id in `keep` that the day
 * does not have is dropped before the day's limit is counted, so an invented id never takes the place of one she really wrote. The record goes through
 * the one writer of days (its time bar rebuilt from what the ledger knows now). Refused ('off', 'no-card', 'no-day', 'blocked') changes nothing.
 * `stored` false: the evening is held in memory and the disk did not take it yet.
 */
export function saveEvening(core: HerDayCore, characterId: string, date: string, answer: EveningAnswer): Promise<Saved<void>> {
  return core.exclusive(async () => {
    if (!core.enabled()) return refused('off');
    const card = core.options.card(characterId), record = core.store.day(characterId, date);
    if (!card) return refused('no-card');
    if (!record) return refused('no-day');
    const context = filterContext(core, card, core.now()), world = core.store.world(characterId) ?? emptyWorld();
    const next = answer.next.filter(text => textProblem(text, context, world, core.knobs) === null).slice(0, core.knobs.day.nextItems);
    // markKept passes over ids the day does not have without counting them, then stops at the day's count: checked first, cut after.
    const updated: HerDayRecord = { ...record, next, entries: markKept(record.entries, answer.keep, core.knobs.day.keepPerDay) };
    return savedFrom((await writeDays(core, characterId, [updated])).outcome, undefined);
  });
}
