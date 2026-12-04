// What a typed turn's own state tail carries besides the mood (moved out of companion.ts for I-265, which needed the room there): the small
// actions this model can do now (skeleton step 5) and the standalone emoji she may send (I-265: whoever keeps the turn's mood book decides,
// her own tail here, the haiku in judgment.ts). Both are extras: anything wrong with them never costs the reply or its mood.
import { chatActionAllowed, type ChatActionWord } from '../../../shared/brain/chat-actions';
import type { JournalInput } from '../../../shared/memory';
import type { UserStateJudgment } from '../../../shared/senses';
import { PLAIN_EMOJI_MANNER, type EmojiChoice, type EmojiId, type EmojiManner } from '../../../shared/stage';
import type { MoodAppraisal, MoodHost } from '../../mood';
import type { ChatActionPort } from '../companion';
import { tailBookInput } from './book-journal';
import type { SpeakOnlyJudge } from './judge-host';

/** The emoji as a turn uses them (SpeakOnlyJudge holds the stage's port). */
export type EmojiSender = Pick<SpeakOnlyJudge, 'emojiOffered' | 'emojiManner' | 'tailEmoji' | 'emojiTurn' | 'emojiLine' | 'dropEmoji'>;

/** What this turn may offer: her small actions only for the desktop companion's own turn (they play on her stage); emoji for whoever answers. */
export function tailOffers(own: boolean, chatActions: ChatActionPort | null, emoji: EmojiSender | null, characterId: string): { actions: readonly ChatActionWord[]; emoji: readonly EmojiChoice[]; emojiManner: EmojiManner } {
  let actions: readonly ChatActionWord[] = [];
  try { actions = own ? chatActions?.offered() ?? [] : []; } catch { actions = []; }
  return { actions, emoji: emoji?.emojiOffered() ?? [], emojiManner: emoji?.emojiManner(characterId) ?? PLAIN_EMOJI_MANNER };
}

/** What was read of an accepted tail (electron/mood/mood-chat.ts MoodReplyProtocol). */
interface AcceptedTail { chatAction(): ChatActionWord | null; emojiChoice(): EmojiId | null; userState(): UserStateJudgment | null }

/**
 * An accepted tail's extras, once, while the turn is still current, and its mood-book line in the journal (I-098, for comparison; I-266: with
 * haiku's yes or no about her emoji, when it was asked). `delivered`: the reply reached the archive and the windows.
 */
export function applyTailExtras(turn: { id: string; own: boolean; characterId: string; expressionToken: string; delivered: boolean; appraisal: Pick<MoodAppraisal, 'context' | 'delta'>; tail: AcceptedTail;
  user: string; reply: string; current(): boolean },
  ports: { mood: MoodHost; chatActions: ChatActionPort | null; emoji: EmojiSender | null; note?: ((input: JournalInput) => void) | null }): void {
  const action = turn.own ? turn.tail.chatAction() : null, emoji = turn.tail.emojiChoice(), { chatActions } = ports, view = ports.mood.get();
  const book = (playful?: boolean | null) => { try { ports.note?.(tailBookInput(turn.characterId, turn.appraisal, turn.tail.userState(), turn.id, emoji, playful)); } catch { /* the journal never changes her mood */ } };
  // A small action she picked goes to the stage as one cue (it plays only if it can); her mood gates as for the talking gesture.
  if (action && turn.delivered && view.token === turn.expressionToken && chatActionAllowed(action, { expressions: view.expressions, snapshot: view.snapshot }))
    try { chatActions?.request(action); } catch { /* the stage simply does not get it */ }
  else if (action) { try { chatActions?.noted?.(action, 'held'); } catch { /* journal only */ } }
  else { try { chatActions?.noted?.(null, null); } catch { /* journal only */ } }
  // I-265: beside whoever said it (the token is the desktop companion's own; someone else on stage has no part in it).
  const still = () => !turn.own || ports.mood.get().token === turn.expressionToken;
  let asked: Promise<boolean | null> | null = null;
  if (ports.emoji?.emojiOffered().length) ports.emoji.emojiLine(turn.id, turn.characterId); // I-266
  if (emoji && turn.delivered && still()) try { asked = ports.emoji?.tailEmoji(turn.id, emoji, { user: turn.user, reply: turn.reply }, () => turn.current() && still()) ?? null; } catch { /* cosmetic only */ }
  else if (emoji) ports.emoji?.dropEmoji?.(emoji); // 2026-12-01: the journal says it was too late
  if (asked) void asked.then(book, () => book(null)); else book();
}
