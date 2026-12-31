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

/** What her own tail reads of her day (I-287): the field offered with the turn and what she put in it. */
export type HerDayTail = Pick<SpeakOnlyJudge, 'herDayOwnField' | 'herDaySaid'>;

/** The emoji as a turn uses them (SpeakOnlyJudge holds the stage's port). */
export type EmojiSender = Pick<SpeakOnlyJudge, 'emojiOffered' | 'emojiManner' | 'tailEmoji' | 'emojiTurn' | 'emojiLine' | 'dropEmoji' | 'superseded'>;

/**
 * What this turn may offer: her small actions only for the desktop companion's own turn (they play on her stage); emoji for whoever answers; her day's
 * field for the desktop companion's own turn (I-287; null while her day is off, and then not a word about it). `options` goes to the reply protocol as it is.
 */
export function tailOffers(own: boolean, chatActions: ChatActionPort | null, judge: (EmojiSender & HerDayTail) | null, characterId: string):
  { actions: readonly ChatActionWord[]; options: { actions?: readonly ChatActionWord[]; emoji?: readonly EmojiChoice[]; emojiManner?: EmojiManner; herDay?: { key: string; sentence: string } } } {
  let actions: readonly ChatActionWord[] = [];
  try { actions = own ? chatActions?.offered() ?? [] : []; } catch { actions = []; }
  const emoji = judge?.emojiOffered() ?? [], herDay = own ? judge?.herDayOwnField(characterId) ?? null : null;
  return { actions, options: { ...(actions.length ? { actions } : {}), ...(emoji.length ? { emoji, emojiManner: judge?.emojiManner(characterId) ?? PLAIN_EMOJI_MANNER } : {}), ...(herDay ? { herDay } : {}) } };
}

/** What was read of an accepted tail (electron/mood/mood-chat.ts MoodReplyProtocol). */
interface AcceptedTail { chatAction(): ChatActionWord | null; emojiChoice(): EmojiId | null; userState(): UserStateJudgment | null; herDayChoice?(): unknown }

/**
 * An accepted tail's extras, once, while the turn is still current, and its mood-book line in the journal (I-098, for comparison; I-266: with
 * haiku's yes or no about her emoji, when it was asked). `delivered`: the reply reached the archive and the windows. Once a newer line to her
 * has been accepted, this one brings no small action and no emoji (no playful question either); what she said of her day is kept.
 */
export function applyTailExtras(turn: { id: string; own: boolean; characterId: string; expressionToken: string; delivered: boolean; appraisal: Pick<MoodAppraisal, 'context' | 'delta'>; tail: AcceptedTail;
  user: string; reply: string; current(): boolean },
  ports: { mood: MoodHost; chatActions: ChatActionPort | null; emoji: (EmojiSender & HerDayTail) | null; note?: ((input: JournalInput) => void) | null }): void {
  // I-287: her own words about her day from her own tail, only for a reply that reached the user and is still the current one.
  const said = turn.tail.herDayChoice?.();
  if (said !== undefined && turn.own && turn.delivered && turn.current()) ports.emoji?.herDaySaid({ characterId: turn.characterId, userText: turn.user, reply: turn.reply }, said);
  const late = ports.emoji?.superseded(turn.characterId, turn.id) === true;
  const action = turn.own ? turn.tail.chatAction() : null, emoji = turn.tail.emojiChoice(), { chatActions } = ports, view = ports.mood.get();
  const book = (playful?: boolean | null) => { try { ports.note?.(tailBookInput(turn.characterId, turn.appraisal, turn.tail.userState(), turn.id, emoji, playful)); } catch { /* the journal never changes her mood */ } };
  // A small action she picked goes to the stage as one cue (it plays only if it can); her mood gates as for the talking gesture.
  if (action && !late && turn.delivered && view.token === turn.expressionToken && chatActionAllowed(action, { expressions: view.expressions, snapshot: view.snapshot }))
    try { chatActions?.request(action, true, turn.id); } catch { /* the stage simply does not get it */ } // the reply's id: one owner per wrist within it (Codex T-1738)
  else if (action) { try { chatActions?.noted?.(action, 'held'); } catch { /* journal only */ } }
  else { try { chatActions?.noted?.(null, null); } catch { /* journal only */ } }
  // I-265: beside whoever said it (the token is the desktop companion's own; someone else on stage has no part in it).
  const still = () => !turn.own || ports.mood.get().token === turn.expressionToken;
  let asked: Promise<boolean | null> | null = null;
  if (ports.emoji?.emojiOffered().length) ports.emoji.emojiLine(turn.id, turn.characterId); // I-266
  if (emoji && !late && turn.delivered && still()) try { asked = ports.emoji?.tailEmoji(turn.id, emoji, { user: turn.user, reply: turn.reply, characterId: turn.characterId }, () => turn.current() && still()) ?? null; } catch { /* cosmetic only */ }
  else if (emoji) ports.emoji?.dropEmoji?.(emoji); // 2026-12-01: the journal says it was too late
  if (asked) void asked.then(book, () => book(null)); else book();
}
