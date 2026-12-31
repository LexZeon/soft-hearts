// 她的一天 (I-287 step 1b, wired into the chat turn in step 1g): the "her day" lines for one chat turn, from what is stored and the ledger. Local string
// matching only (the pure code does it, shared/memory/her-day/chat-lines.ts); nothing calls a model, nothing is written (what is read stays as it is on
// the disk), and the total is capped by the knob so the first character does not wait for it. With 「允许记录」 or the master switch off, or when the
// character's card is not known here, there are no lines.
import { herDayChatLines } from '../../../shared/memory/her-day/chat-lines';
import { timelineFacts, timelineFactsText } from '../../../shared/memory/her-day/facts';
import { gapsToWrite } from '../../../shared/memory/her-day/timeline';
import { emptyWorld } from '../../../shared/memory/her-day/world';
import type { HerDayCalendar } from '../../../shared/memory/her-day/types';
import type { HerDayCore } from './core';
import type { HerDayLedger } from './ledger';

export interface ChatLinesRequest {
  characterId: string;
  /** What the user said this turn (what her older entries and world items are matched against). */
  userText: string;
  /**
   * When this turn began (the archive's time of the user's message, memory.turnStartedAt). Its own chat is noted after that moment (the mood's
   * chat event comes later in the same turn), so "the first chat today" is: no chat noted today before it.
   */
  turnStartedAt?: number | null;
  /** Given by a caller that knows better (tests); default: from turnStartedAt (see firstChatToday). */
  firstTurnToday?: boolean;
}

/**
 * Whether this turn is the first chat of the local day. With the turn's start known: no chat noted today before it. Without it (the archive did not
 * say): no chat today other than the latest one, which is this turn's own (its chat is noted before the lines are asked for).
 */
export function firstChatToday(ledger: Pick<HerDayLedger, 'interactions'>, calendar: HerDayCalendar, now: number, turnStartedAt?: number | null): boolean {
  const dayStart = calendar.dayStart(now);
  const chats = ledger.interactions.filter(i => i.kind === 'chat' && i.at >= dayStart && i.at <= now);
  if (typeof turnStartedAt === 'number' && Number.isFinite(turnStartedAt)) return !chats.some(i => i.at < turnStartedAt);
  return chats.length <= 1;
}

export function chatLines(core: HerDayCore, request: ChatLinesRequest): string {
  const { characterId } = request;
  if (!core.enabled()) return '';
  const card = core.options.card(characterId);
  if (!card) return '';
  const now = core.now(), calendar = core.calendar;
  const today = calendar.dateKey(now), yesterday = calendar.dateKey(calendar.dayStart(now) - 1);
  const days = core.store.days(characterId), ledger = core.ledger(characterId), view = core.gaps(characterId, now);
  const blocks = [...days.filter(d => d.date !== today).flatMap(d => d.blocks), ...core.blocksNow(characterId, now, now, view)];
  const lastInteraction = ledger.interactions[ledger.interactions.length - 1]?.at ?? null;
  const factsText = timelineFactsText(timelineFacts({ now, calendar, blocks, gaps: view.gaps, open: view.open, lastInteractionAt: lastInteraction, holes: view.holes }), card.language, calendar, now);
  const first = request.firstTurnToday ?? firstChatToday(ledger, calendar, now, request.turnStartedAt);
  // A stretch she was away that she has not written about yet: read only (the pointer and the gaps as they are; returnView would build and store days).
  const awayNames = gapsToWrite(view.gaps, ledger.writtenUntil, core.knobs).length > 0;
  return herDayChatLines({
    language: card.language, calendar, now, today: days.find(d => d.date === today) ?? null, yesterday: days.find(d => d.date === yesterday) ?? null,
    older: days, firstTurnToday: first, userText: request.userText, world: core.store.world(characterId) ?? emptyWorld(), factsText, awayNames,
  }, core.knobs);
}
