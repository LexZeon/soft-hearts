// What a typed reply brings once it counts (moved out of companion.ts for the settlement rule, docs/claude/2026-12-11-codex-c514-settlement.md):
// her mood from its tail, her small action and emoji, her read of the user, the day's familiarity, the care she asked about, the memory she
// recalled. CompanionService.begin's finish calls this once, and only after the archive kept the reply as complete and while its character and
// conversation are still the ones it was written in (electron/memory/turn-settlement.ts); a stopped, failed or late reply never gets here.
import { memoryRecallMatch, type JournalInput, type MemoryRecall } from '../../shared/memory';
import type { CareAskedTracker } from '../../shared/senses';
import type { DayReadStore, RelationshipHost } from '../memory';
import type { MoodAppraisal, MoodHost, MoodReplyProtocol, WorryTurn } from '../mood';
import type { UserStateStore } from '../senses';
import type { ChatActionPort, CompanionSafetyPort } from './companion';
import type { SpeakOnlyJudge } from './speak-only/judge-host';
import { secondLook } from './speak-only/second-read';
import { applyTailExtras } from './speak-only/tail-extras';

/** CompanionService's own parts this touches. */
export interface ReplyCountedPorts {
  mood: MoodHost;
  chatActions: ChatActionPort | null;
  judge: SpeakOnlyJudge | null;
  note: (input: JournalInput) => void;
  userState: UserStateStore;
  dayRead: DayReadStore;
  relationship: RelationshipHost;
  /** I-117: the private line this reply was written with is used up only here. */
  safety?: CompanionSafetyPort | null;
  careAsked: CareAskedTracker;
  nicknameRoute: ((requestId: string, characterId: string, userText?: string) => void) | null;
  /** The one memory this reply spoke of, or null. */
  recalled(id: string | null): void;
}

export interface CountedReply {
  id: string; characterId: string; conversationId: string; own: boolean; expressionToken: string;
  /** Her tail's appraisal, null when the reply had none that could be used. */
  appraisal: MoodAppraisal | null;
  protocol: MoodReplyProtocol;
  user: string; reply: string;
  /** When the user last did something with her, as her mood took this message in (second-read.ts); null: unknown. */
  heardAt: number | null;
  /** The windows got all of it. */
  delivered: boolean;
  persona: string;
  /** F4: nothing of the reply was left, so the reply is one short line of her own. */
  filled: boolean;
  /** I-098: no tail was asked of this turn; the judge reads it afterwards. */
  judged: boolean;
  memories: readonly MemoryRecall[];
  /**
   * I-135: the user's line was someone else's (the camera said clearly not them). She lives the turn as any other (her mood, her gesture, her emoji), but
   * nothing of it is between her and the user: no familiarity, no read of how they are or of their day, no name for them, no care she has asked them.
   */
  visitor: boolean;
  /** I-313: whom she is worried about, as this message found her (worry-host.ts). */
  worry: Pick<WorryTurn, 'said'>;
  current(): boolean;
}

/** True when the judge gives this message's mood after the reply (I-098 B). */
export function replyCounted(ports: ReplyCountedPorts, turn: CountedReply): boolean {
  const { mood } = ports, { id, characterId, protocol, appraisal, delivered } = turn;
  let judgeLater = false;
  // What she was told once, for this reply: the help card's line, today's milestone. One short filler line of the app's choosing is no reply to it, nor is one that no window got.
  if (!turn.filled) try { if (delivered) ports.safety?.done?.(id, turn.reply); if (!turn.visitor) ports.relationship.milestoneTold(characterId); } catch { /* never blocks her */ }
  if (appraisal) {
    mood.event({ type: 'appraisal', id: `appraisal-${id}`, responseTo: id, ...appraisal }, characterId,
      { expressions: turn.own && turn.expressionToken === mood.get().token });
    if (delivered) turn.worry.said(protocol.worryChoice());
    if (delivered) mood.requestChatGesture(id, appraisal, turn.expressionToken);
    else mood.cancelChatGesture(id);
    // Skeleton step 5, I-265: her small action, her emoji, the mood-book line (speak-only/tail-extras.ts); seam: the actions of someone else on stage (step 4).
    applyTailExtras({ id, own: turn.own, characterId, expressionToken: turn.expressionToken, delivered, appraisal, tail: protocol, user: turn.user, reply: turn.reply, current: turn.current },
      { mood, chatActions: ports.chatActions, emoji: ports.judge, note: ports.note });
    if (!turn.visitor) {
      // Only with an accepted tail, in the still-current scope; replaces her previous read of him.
      const read = protocol.userState();
      ports.userState.note(characterId, read);
      ports.dayRead.noteSaid(read?.state);
      // 熟悉度: a quality moment (she read the user's state, or answered with concern / support); and the nickname question, if she asked it.
      if ((read && read.state !== 'calm' && read.state !== 'unknown') || appraisal.context === 'concern' || appraisal.context === 'support')
        void ports.relationship.noteQuality(characterId);
      const asked = protocol.nickname();
      if (asked && delivered) ports.relationship.captureNicknameAsk(characterId, turn.conversationId, asked, id);
    }
  } else if (turn.judged && !turn.filled && delivered) {
    // I-098 B: no tail was asked; the judge gives this message's mood after the reply. The talking gesture waits for it.
    judgeLater = true;
  } else {
    mood.cancelChatGesture(id);
    // 心情第二批: no usable tail (missing, malformed, unconfident): a tiny lift by her label stands in for Opus's share, so a
    // message never leaves her mood untouched (one per message; never with a tail). A draft-only reply she filled (F4) keeps
    // its rule: no mood.
    if (delivered && !turn.filled) mood.moments.tailless(characterId, id);
  }
  if (delivered && !turn.visitor && !turn.filled && !judgeLater) void ports.judge?.waitOnly({ id, characterId, current: turn.current }, { userText: turn.user, reply: turn.reply, persona: turn.persona }, // I-304: her own tail kept the note
    secondLook(mood, turn, appraisal)); // I-263: and may add the hurt it missed
  if (delivered && !turn.visitor) { void ports.relationship.noteRound(characterId); try { ports.nicknameRoute?.(id, characterId, turn.user); } catch { /* never blocks a reply */ } }
  if (!turn.filled && !turn.visitor) ports.careAsked.note(turn.conversationId, turn.reply); // I-017: which kinds of care this reply asked (categories only)
  const mentioned = turn.memories.filter(record => memoryRecallMatch(turn.reply, record).score >= 4);
  ports.recalled(mentioned.length === 1 ? mentioned[0].id : null);
  return judgeLater;
}
