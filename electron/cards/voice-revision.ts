// Codex T-1752, DeepSeek c606 2.1: the card's voice revision (CharacterCard.voiceRev in shared/foundation/character-card.ts), pure so the card store stays small.
// Every write of a card goes through the store's one door (persist), which asks this for the cards it is about to keep: a card whose voice differs from
// the one stored gets its revision one higher, whichever path changed it (editor, setVoices, preset follow, her voice editor, update from a card file).
// Codex T-1773/T-1775: the same door keeps CharacterCard.voiceSettled (the highest settings voice choice the card has dealt with, shared/voice/card-voice-owed.ts):
// it only ever grows, so a path that rebuilds a card without it can never bring an old choice back.
import { identicalCharacterVoice, type CharacterVoice } from '../../shared/foundation/character-voice';

type Revised = { id: string; voice?: CharacterVoice; voiceRev?: number; voiceSettled?: number };

const counted = (value: unknown): number | undefined => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
/** The bookkeeping a stored or public card carries: each absent (0) or a positive whole number; anything else reads as absent. */
export const voiceRevField = (card: { voiceRev?: unknown; voiceSettled?: unknown }): { voiceRev?: number; voiceSettled?: number } => {
  const rev = counted(card.voiceRev), settled = counted(card.voiceSettled);
  return { ...(rev ? { voiceRev: rev } : {}), ...(settled ? { voiceSettled: settled } : {}) };
};

/** The cards about to be stored, each with the revision it has now (a new card starts at 0; the field is written only above 0) and the settled mark it had or got. */
export function withVoiceRevisions<Card extends Revised>(before: readonly Revised[], cards: readonly Card[]): Card[] {
  return cards.map(card => {
    const was = before.find(item => item.id === card.id);
    if (!was) return card;
    const rev = (was.voiceRev ?? 0) + (identicalCharacterVoice(was.voice, card.voice) ? 0 : 1), { voiceRev: _kept, voiceSettled: _mark, ...rest } = card;
    const settled = Math.max(counted(was.voiceSettled) ?? 0, counted(card.voiceSettled) ?? 0);
    return { ...rest, ...(rev > 0 ? { voiceRev: rev } : {}), ...(settled > 0 ? { voiceSettled: settled } : {}) } as Card;
  });
}
