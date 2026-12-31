// 她的一天 (I-287 step 1g): what she said in a chat about her own day is written into her day. The small model that keeps her mood book after an
// ordinary reply (electron/brain/speak-only/) is asked one optional field more, only while her day is on for the shown character (the shared gate
// and her own switch, switch.ts: a character whose 「她的一天」 is off is not asked, so her turns cost nothing more) and today's count
// is not reached (`field`); a judged answer of a turn that is still the current one hands the field over (`said`). Nothing else calls a model here.
//
// What is kept is decided here, never by the small model (the pure checks: shared/memory/her-day/said-now.ts): the piece must be in her shown reply,
// not in the user's message of the turn, not longer than an entry; at most knobs.chat.saidPerDay a local day per character; then the same door every
// entry goes through (host.accept, source 'chat', one at most). "away" with a stretch she has not written about yet hangs the entry on the latest such
// stretch (so the call when she comes back finds it there); anything else is an entry on no block, at the moment the answer came back.
// The experience record gets the counts and the closed reasons only (the her-day line), never the words.
import { readSaid, saidFieldSentence, saidProblem, SAID_FIELD } from '../../../shared/memory/her-day/said-now';
import type { DropReason } from '../../../shared/memory/her-day/filter';
import { gapsToWrite } from '../../../shared/memory/her-day/timeline';
import { emptyWorld } from '../../../shared/memory/her-day/world';
import type { HerDayCore } from './core';
import type { HerDayHost } from './host';

export interface SaidTurn {
  characterId: string;
  /** The user's message of this turn. */
  userText: string;
  /** Her reply as it was shown (after the opening marker and the draft filter). */
  reply: string;
}

export interface SaidResult {
  kept: boolean;
  /** Why nothing was kept: the switch is off, she is not the shown character (or has no card here), the field did not read, a check, or the door. */
  reason?: DropReason | 'off' | 'not-shown' | 'unreadable' | 'refused';
  /** The block it hangs on ('date/id'), '' for none. */
  block?: string;
}

export interface HerDaySaidPort {
  /** The optional field for this character's turn, or null: not asked, and the small model's prompt is byte for byte as before. */
  field(characterId: string | undefined, own?: boolean): { key: string; sentence: string } | null;
  /** A judged answer of a turn that is still the current one: the field as the small model gave it (read and checked here). Never throws. */
  said(turn: SaidTurn, value: unknown): void;
}

const shownWithCard = (core: HerDayCore, characterId: string | undefined) => {
  if (typeof characterId !== 'string' || !characterId || !core.enabled() || core.ownOff(characterId)) return null;
  try { return core.options.currentCharacter() === characterId ? core.options.card(characterId) : null; } catch { return null; }
};

/** Her words from chats already kept today (local date of when they were kept), across the records they hang on. */
export function saidToday(core: HerDayCore, characterId: string, now = core.now()): number {
  const today = core.calendar.dateKey(now);
  let count = 0;
  for (const day of core.store.days(characterId)) for (const entry of day.entries) if (entry.source === 'chat' && core.calendar.dateKey(entry.at) === today) count++;
  return count;
}

/** The latest stretch she was not on the screen and has not written about, as 'date/blockId' of the block it lies in; null when there is none. Read only. */
export function latestAwayBlock(core: HerDayCore, characterId: string, now = core.now()): string | null {
  const view = core.gaps(characterId, now);
  const todo = gapsToWrite(view.gaps, core.ledger(characterId).writtenUntil, core.knobs);
  const last = todo.reduce<typeof todo[number] | null>((best, gap) => (!best || gap.to > best.to ? gap : best), null);
  if (!last) return null;
  const at = last.to - 1;
  const record = core.dayNow(characterId, at, now, view);
  const block = record.blocks.find(b => b.kind === 'unseen' && b.from <= at && at < b.to);
  return block ? `${record.date}/${block.id}` : null;
}

export function createSaidNow(host: Pick<HerDayHost, 'core' | 'accept'>): HerDaySaidPort & { record(turn: SaidTurn, value: unknown): Promise<SaidResult>; settled(): Promise<void> } {
  const { core } = host;
  let chain: Promise<unknown> = Promise.resolve();
  const journal = (characterId: string, reason: DropReason) => {
    try { core.options.journal?.({ characterId, source: 'chat', kept: 0, dropped: { [reason]: 1 }, worldItems: (core.store.world(characterId) ?? emptyWorld()).items.length }); }
    catch { /* the journal never changes what she wrote */ }
  };

  async function record(turn: SaidTurn, value: unknown): Promise<SaidResult> {
    const id = turn.characterId;
    if (!core.enabled() || core.ownOff(id)) return { kept: false, reason: 'off' }; // her own switch too: said before any other reason
    const card = shownWithCard(core, id);
    if (!card) return { kept: false, reason: 'not-shown' };
    const draft = readSaid(value);
    if (!draft) return { kept: false, reason: 'unreadable' };
    const problem = saidProblem(draft, { reply: turn.reply, userText: turn.userText, language: card.language }, core.knobs)
      ?? (saidToday(core, id) >= core.knobs.chat.saidPerDay ? 'over-day' : null);
    if (problem) { journal(id, problem); return { kept: false, reason: problem }; }
    const block = draft.when === 'away' ? latestAwayBlock(core, id) : null;
    const outcome = await host.accept({ characterId: id, source: 'chat', drafts: [{ text: draft.text, ...(block ? { block } : {}), ...(draft.when === 'away' ? { away: true } : {}) }], limit: 1 });
    if (outcome.refused) return { kept: false, reason: 'refused' };
    return outcome.kept.length ? { kept: true, block: block ?? '' } : { kept: false, reason: outcome.dropped[0]?.reason ?? 'refused' };
  }

  return {
    field(characterId, own) {
      try {
        const card = shownWithCard(core, characterId);
        if (!card || saidToday(core, characterId!) >= core.knobs.chat.saidPerDay) return null;
        return { key: SAID_FIELD, sentence: saidFieldSentence(card.language, core.knobs, own) };
      } catch { return null; }
    },
    said(turn, value) {
      // One at a time, so the day's count is read after the one before was kept.
      const next = chain.then(() => record(turn, value)).catch(() => ({ kept: false, reason: 'refused' as const }));
      chain = next;
    },
    record,
    settled: () => chain.then(() => undefined, () => undefined),
  };
}
