// 她的一天 (I-287 step 1c): what the inner loop's one call carries about her day, and what becomes of her answer. The loop (electron/initiative/inner-loop/her-day.ts
// defines the shape) asks `begin` before the call it makes anyway and calls `settle` with the extra fields when the answer is in and its usual decision is valid.
// No call is added. Rules, in order:
//  - the switch (knobs.live.writing, off until her day is whole) and 「允许记录」 decide first; off: nothing is added and nothing is kept;
//  - she writes about one thing per call: a stretch nobody saw her comes first (the oldest one; the rest wait for the next call), else the stretch of her own
//    screen time that just ended (each only once, and not past the day's limit for screen entries);
//  - a stretch nobody saw is asked about only while her world page exists (without it the days off screen have nothing to go on: she would make up people and places);
//  - entries already on a stretch's pieces (a line she said in a chat about it, or any other way) count towards its plan: the call lists them and asks for the rest only;
//    when nothing is left the stretch counts as written about and the pointer goes on without a call (shared/memory/her-day/return-existing.ts);
//  - the pointer "written until" moves when the answer had an "away" list (an empty one, or one the filter emptied, counts: not repaired, not asked again; except when every entry was dropped for having the user there, 'user-present': that stretch is asked again, within the same bound). It does not move
//    when the call failed, timed out, was cancelled, its answer was void, the field was missing, or the host refused to take the entries in (the switch, the card, her files cannot be written); after knobs.live.returnAttempts
//    asks of the same stretch without success it moves anyway (the ask must end). A call that was cancelled (the user spoke over it, she was switched away) is
//    not one of those asks: nothing was learnt about her answer, and the moment she comes back is the moment the user is most likely to speak;
//  - a disk that did not take the write is not a refusal: the entries are held in memory and follow with the next write (store.ts), so the pointer moves and
//    she is not asked again (a second answer would only be dropped as a repeat);
//  - what is stored is stored for the character the call was made for, and only while she is still the one shown; one answer is taken once.
import type { HerDayKnobs } from '../../../shared/behaviors/her-day/knobs';
import { readAwayEntries, readEntryDraft } from '../../../shared/memory/her-day/answers';
import { innerLoopDayPrompt, joinPrompt, returnPrompt } from '../../../shared/memory/her-day/prompts';
import { entriesWanted } from '../../../shared/memory/her-day/return-existing';
import type { HerDayLanguage } from '../../../shared/memory/her-day/types';
import type { HerDayHost } from './host';

/** The fields the loop hands over (same shape as electron/initiative/inner-loop/her-day.ts InnerLoopDayFields). */
export interface HerDayInnerFields { day?: unknown; away?: unknown; hasAway: boolean }
export interface HerDayInnerCall { text: string; settle(fields: HerDayInnerFields): Promise<void>; cancelled?(): void }
export interface HerDayInnerSource {
  begin(characterId: string): Promise<HerDayInnerCall | null>;
  waitMs(): number;
}

const MAX_REMEMBERED = 256;
function remember<K>(set: Set<K>, key: K): void { set.add(key); while (set.size > MAX_REMEMBERED) set.delete(set.values().next().value as K); }

export function createInnerLoopSource(host: HerDayHost): HerDayInnerSource {
  const { core } = host;
  const knobs: HerDayKnobs = core.knobs;
  /** How many times each stretch nobody saw has been asked about without success. */
  const attempts = new Map<string, number>();
  /** The screen stretches already asked about (one ask each, whatever she answered). */
  const asked = new Set<string>();
  const stillShown = (characterId: string): boolean => { try { return core.options.currentCharacter() === characterId; } catch { return false; } };
  /** What she wrote may be kept: 「允许记录」 is on and the character the call was made for is still the one shown (the host and the card check both again). */
  const open = (characterId: string): boolean => host.enabled() && stillShown(characterId);

  async function returnCall(characterId: string, language: HerDayLanguage): Promise<HerDayInnerCall | null> {
    const world = host.world(characterId);
    if (!world || world.items.length === 0) return null;
    const view = await host.returnView(characterId);
    if (!view) return null;
    for (const item of view.items) {
      const key = `${characterId}|${item.gap.from}|${item.gap.to}`;
      const tries = attempts.get(key) ?? 0;
      if (tries >= knobs.live.returnAttempts) { attempts.delete(key); await host.markReturnWritten(characterId, item.gap.to); continue; }
      // Entries already on the stretch's pieces count towards the plan: she is asked for the rest, and when there is no rest it counts as written about (the pointer goes on).
      const wanted = entriesWanted(item.plan, item.existing);
      if (wanted <= 0) { attempts.delete(key); await host.markReturnWritten(characterId, item.gap.to); continue; }
      attempts.set(key, tries + 1);
      while (attempts.size > MAX_REMEMBERED) attempts.delete(attempts.keys().next().value as string);
      const text = joinPrompt(returnPrompt({ language, gap: item.gap, plan: { ...item.plan, count: wanted }, existing: item.existing, calendar: core.calendar, next: view.next, world: view.world }, knobs));
      let done = false;
      return {
        text,
        async settle(fields) {
          if (done) return;
          done = true;
          if (!open(characterId) || !fields.hasAway) return;
          const outcome = await host.accept({ characterId, source: 'return', drafts: readAwayEntries(fields.away), limit: wanted });
          if (outcome.refused) return; // nothing was taken in (the switch, the card, her files cannot be written): the pointer stays. A disk that did not take the write is not a refusal (memory keeps, disk follows) and is not asked about again
          // Everything she answered had the user there (user-presence.ts): the stretch is still hers to write, asked again up to the same bound as a failed call.
          if (!outcome.kept.length && outcome.dropped.length > 0 && outcome.dropped.every(d => d.reason === 'user-present')) return;
          attempts.delete(key);
          await host.markReturnWritten(characterId, item.gap.to);
        },
        cancelled() { // the user spoke over the call, or she was switched away: nothing was learnt about her answer, so this was not one of the asks
          if (done) return;
          done = true;
          const counted = attempts.get(key) ?? 0;
          if (counted <= 1) attempts.delete(key); else attempts.set(key, counted - 1);
        },
      };
    }
    return null;
  }

  function screenCall(characterId: string, language: HerDayLanguage): HerDayInnerCall | null {
    const view = host.innerLoopView(characterId);
    if (!view?.block || view.entriesToday >= knobs.day.seenPerDay) return null;
    if (core.now() - view.block.to > knobs.live.screenMaxAgeMinutes * 60_000) return null; // the text says "just ended": a stretch from hours ago is not asked about
    const key = `${characterId}|${view.date}|${view.block.id}`;
    if (asked.has(key)) return null;
    const text = joinPrompt(innerLoopDayPrompt({ language, block: view.block, entriesToday: view.entriesToday, calendar: core.calendar, world: view.world }, knobs));
    let done = false;
    return {
      text,
      async settle(fields) {
        if (done) return;
        done = true;
        if (!open(characterId)) return;
        remember(asked, key);
        const draft = readEntryDraft(fields.day);
        if (draft) await host.accept({ characterId, source: 'inner-loop', drafts: [draft] });
      },
    };
  }

  return {
    waitMs: () => knobs.live.beginWaitMs,
    async begin(characterId) {
      if (!knobs.live.writing) return null;
      if (!host.enabled()) return null;
      const card = core.options.card(characterId);
      if (!card) return null;
      return (await returnCall(characterId, card.language)) ?? screenCall(characterId, card.language);
    },
  };
}
