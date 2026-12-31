// How a card is written (DeepSeek review c638 item 1, docs/claude/2026-12-24-audit-c637-638-cards.md). Every path that writes a character's
// draft fields (the editor, the understanding talk, an update from a card file, a new card, a converted one) goes through here: what the
// change names is set, what it does not name stays. Pure; the store (character-cards.ts) does the queue and the file.
import { CARD_DRAFT_FIELDS, CARD_OPTIONAL_FIELDS, cardDraftOf, type CharacterCardChange } from '../../shared/cards/card-fields';
import { defaultCharacterMoodTemplate, validateCharacterDraft, type CharacterDraft } from '../../shared/cards/character-cards';
import { normalizeCharacterVoice } from '../../shared/foundation/character-voice';

/** `current` with the change applied, checked as one whole card (so its persona still has to fit). Throws for a field it does not know. */
export function changedDraft(current: Partial<CharacterDraft>, change: CharacterCardChange): CharacterDraft {
  if (!change || typeof change !== 'object' || Array.isArray(change)) throw new Error('角色卡格式不正确。');
  const next: Record<string, unknown> = { ...cardDraftOf(current) };
  for (const [key, value] of Object.entries(change)) {
    if (value === undefined) continue; // not mentioned
    if (key === 'realerEmotions') continue; // F6: only the user's own yes turns it on or off (setRealerEmotions), never a draft
    if (key === 'voice' && value !== null && !normalizeCharacterVoice(value)) continue; // a voice that is none never takes hers away
    if (value === null && (CARD_OPTIONAL_FIELDS as readonly string[]).includes(key)) delete next[key];
    else next[key] = value;
  }
  return validateCharacterDraft(next);
}

/** The stored card after the change: its id, model link and local bookkeeping stay, and so does every field the change does not name. */
export function changedCard<Card extends CharacterDraft>(card: Card, change: CharacterCardChange): Card {
  const draft = changedDraft(card, change) as unknown as Record<string, unknown>, next = { ...card } as unknown as Record<string, unknown>;
  for (const key of CARD_DRAFT_FIELDS) if (draft[key] === undefined) delete next[key]; else next[key] = draft[key];
  return next as unknown as Card;
}

/** The draft of a new card: only what was given, the balanced mood when it names none. "更真实的情绪" starts off (it needs the user's yes on this card). */
export function newCardDraft(draft: CharacterCardChange): CharacterDraft {
  const made = changedDraft({}, draft);
  return { ...made, mood: made.mood ?? defaultCharacterMoodTemplate() };
}
