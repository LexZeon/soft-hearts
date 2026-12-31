/**
 * Her current conversation as the chat window shows it (CompanionService.recentChat): the words from her archive, the line of a reply that was
 * only a performance, and the marker where her words were cut short. Only reads.
 */
import type { MemoryScope, RecentChat } from '../../shared/memory';
import type { MemoryStore } from '../memory';
import type { CardLanguage } from '../../shared/foundation/character-card';
import { getPromptSwitches } from '../../shared/brain/prompt-switches';
import { VISITOR_MARK_RELAXED, i139Text } from '../../shared/foundation/i139-texts';
import { greyLineForUi, type SpeechBeatsHost } from './speech-beats/host';

const LINES = 24;
/** What was said before a restart, on the chat page: as many rounds (12) as a switch of character brings back (LINES). */
const LAST_TURNS = LINES / 2;

export function recentChatOf(memory: MemoryStore, speechBeats: SpeechBeatsHost, scope: MemoryScope, conversation: string, language: () => CardLanguage, past = false): RecentChat {
  // I-139: a visitor's line reads with the relaxed mark (the window built from her archive uses the same one).
  const mark = getPromptSwitches().relaxed === true ? i139Text(VISITOR_MARK_RELAXED, language()) : undefined;
  // 边说边演: the grey line of a reply that was only a performance (it has no words in the archive) is shown again; her history stays clean.
  const performedLine = (turnId: string) => { const entry = speechBeats.archive.get(scope, turnId); return entry?.performanceOnly && entry.line ? greyLineForUi(entry) : null; };
  const cut = (turnId: string, length: number) => speechBeats.archive.cutShown(scope, turnId, length, language());
  const cutOf = (turnId: string, content: string) => { const marker = cut(turnId, content.length); return marker ? { cut: marker } : {}; };
  const shown = memory.recentShown(scope, conversation, LINES, mark, performedLine, cut); // the quiet marker where her words were cut
  const opened = memory.hasOpened(scope.characterId); // the window shows her greeting only when she never opened with the user
  const messages = memory.recentConversation(scope, conversation, LINES, mark);
  // Nothing said here yet (the app just started): what was said last, for the page to show as past. Never part of `messages`, so it
  // reaches neither the window's history nor whatever reads this as "what you two just said". `past`: only the chat page asks for it,
  // and only while 「允许记录」 is on (electron/wiring/brain-wiring.ts).
  const earlier = !past || messages.length || shown.length ? [] : memory.lastTalk(scope, mark, performedLine);
  const rows = earlier.slice(-LAST_TURNS).flatMap(turn => [{ ...turn.user, at: turn.at }, ...(!turn.reply ? [] : [{ ...turn.reply, at: turn.at,
    ...(turn.performed ? { performed: true as const } : cutOf(turn.turn, turn.reply.content)) }])]);
  // Asked without the past (「允许记录」 is off): whether there was a talk at all, for the page's own line. Nothing of it goes along.
  const hidden = !past && !messages.length && !shown.length && memory.lastTalk(scope, mark, performedLine).length > 0;
  return { characterId: scope.characterId, messages, ...(hidden ? { hidden: true as const } : {}), ...(opened === null ? {} : { opened }),
    ...(shown.some(row => row.performed || row.cut) ? { shown } : {}), ...(rows.length ? { last: { rows, more: earlier.length > LAST_TURNS } } : {}) };
}
