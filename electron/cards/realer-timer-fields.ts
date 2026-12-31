// Moved out of character-cards.ts (the file was at its size limit when the voice revision came in).
import type { CharacterCard } from '../../shared/foundation/character-card';

/** I-112 B: the local timer state of "更真实的情绪" travels with the stored card and the public card, never with a draft or an export. */
export const realerTimerFields = (card: Pick<CharacterCard, 'realerEmotions' | 'realerEmotionsUntil' | 'realerEmotionsExpired'>): Pick<CharacterCard, 'realerEmotionsUntil' | 'realerEmotionsExpired'> => ({
  ...(card.realerEmotions === true && typeof card.realerEmotionsUntil === 'number' && Number.isFinite(card.realerEmotionsUntil) && card.realerEmotionsUntil > 0 ? { realerEmotionsUntil: card.realerEmotionsUntil } : {}),
  ...(card.realerEmotions !== true && card.realerEmotionsExpired === true ? { realerEmotionsExpired: true as const } : {}),
});
