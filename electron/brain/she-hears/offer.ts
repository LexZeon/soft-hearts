// I-316: what a complete reply leads to, for typed chat and a call alike: the block she wrote in this turn's own format (a sense the user
// asked for, I-137) becomes its card at once, unless it closes one
// sense and they name another open one beside it (also.ts); with only her mark, the user's words are read first (chat-settings.ts `hear`).
import type { ChatSettingProposals } from '../chat-settings';

export interface SettingOffer { ticket: number; owner: number; replyId: string; raw: string | null | undefined; wanted: boolean | undefined;
  /** She who was spoken to is still there (someone else on stage may have left while the words were being read). Absent: always. */
  still?(): boolean;
  /** A card that has had to wait is still wanted: the call it was said in goes on. Absent: always. */
  waits?(): boolean;
  /** Her reply as the user saw or heard it: they may agree on the next line to what she proposed (chat-settings.ts `replied`). */
  reply?: string;
  /** Whatever may have brought words that are not the user's into this turn: pictures, a shared screen or camera, computer sound. Any of it, or not told: no. */
  elsewhere?: readonly unknown[] }

/** `done` hears once whether a card is there (the page button of 带我去 waits for it). Never throws. */
export function offerSetting(cards: Pick<ChatSettingProposals, 'offer'> & Partial<Pick<ChatSettingProposals, 'hear' | 'replied' | 'alsoClosing' | 'offerRead'>>, turn: SettingOffer, done: (shown: boolean) => void): void {
  cards.replied?.(turn.ticket, turn.reply ?? '', !!turn.elsewhere && !turn.elsewhere.some(Boolean));
  const both = cards.alsoClosing?.(turn.ticket, turn.owner, turn.replyId, turn.raw, turn.still); // her block closes one, and they name another that is open
  const shown = (card: Promise<unknown>) => void card.then(card => !!card, () => false).then(done).catch(() => { /* the window may be gone */ });
  if (both) { shown(both); return; }
  const card = cards.offerRead ? cards.offerRead(turn.ticket, turn.owner, turn.replyId, turn.raw, () => turn.still?.() !== false && turn.waits?.() !== false) : cards.offer(turn.ticket, turn.owner, turn.replyId, turn.raw);
  if (card instanceof Promise) { shown(card); return; } // it would open something of theirs, and what they said is still read for danger
  if (card) { done(true); return; }
  if (!turn.wanted || !cards.hear) { done(false); return; }
  shown(cards.hear(turn.ticket, turn.owner, turn.replyId, turn.still, turn.waits));
}
