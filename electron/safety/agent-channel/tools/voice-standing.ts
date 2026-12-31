// The one rule for "is her voice still as this call saw it, or left it" (docs/claude/2026-12-29-voice-queue.md). A voice lives in two files that are written
// one after the other: the settings (with the numbered choice her card should take up, AppSettings.cardVoiceChoices) and her card. When the card could not
// be written the choice stays owed and the next save or start writes it (shared/voice/card-voice-owed.ts). So her card alone does not say what was chosen
// for her last: every voice tool reads the two together here, plans on what was chosen, and compares the two together before each write and each 撤回.
import type { AppSettings } from '../../../../shared/foundation/settings';
import type { CharacterCardState } from '../../../../shared/foundation/character-card';
import { normalizeCharacterVoice, type CharacterVoice } from '../../../../shared/foundation/character-voice';
import { equalValue } from '../../../../shared/foundation/equal-value';

/** What her card holds, and the choice made in the settings that it still has to take up (its number and voice). */
export interface VoiceStanding { card: CharacterVoice | null; owed?: { seq: number; voice: CharacterVoice } }
type Cards = Pick<CharacterCardState, 'cards' | 'voiceOwed'>;

export function voiceStanding(settings: AppSettings, cards: Cards, id: string): VoiceStanding {
  const card = normalizeCharacterVoice((cards.cards.find(item => item.id === id) as { voice?: unknown } | undefined)?.voice) ?? null;
  const voice = normalizeCharacterVoice(cards.voiceOwed?.find(row => row.id === id)?.voice);
  // Only a choice still owed can be lost. The number of a settled one goes at the next unrelated save and says nothing.
  return voice ? { card, owed: { seq: settings.cardVoiceChoices?.[id]?.seq ?? 0, voice } } : { card };
}
/** The voice chosen for her last, written on her card or not (null: she follows the default). */
export const chosenVoice = (standing: VoiceStanding): CharacterVoice | null => standing.owed ? standing.owed.voice : standing.card;
/** Her card with that voice on it, for what is worked out from a card (her pace: shared/voice/own-pace.ts). The card itself where nothing is owed. */
export function cardAsChosen(settings: AppSettings, cards: Cards, id: string): Cards['cards'][number] | null {
  const card = cards.cards.find(item => item.id === id) ?? null, { owed } = voiceStanding(settings, cards, id);
  return card && owed ? { ...card, voice: owed.voice } : card;
}
/**
 * What this call's own settings save leaves behind: her card as it was, owing the voice the save moves it to. The app writes it at once, so usually it is
 * paid already, and when that write failed it is still owed: `sameChoice` takes both. `saved`: the settings as that save left them, read in its own turn,
 * so the number is this call's and never one of a save that came after it.
 */
export const leftOwing = (before: VoiceStanding, voice: CharacterVoice | null, saved: AppSettings, id: string): VoiceStanding =>
  voice && !equalValue(voice, chosenVoice(before)) ? { card: before.card, owed: { seq: saved.cardVoiceChoices?.[id]?.seq ?? 0, voice } } : before;
/** Nobody chose for her since `then`: the same card owing the same choice, or that choice written on her card meanwhile. A newer number is a newer choice. */
export const sameChoice = (now: VoiceStanding, then: VoiceStanding): boolean => now.owed
  ? now.owed.seq === then.owed?.seq && equalValue(now.card, then.card)
  : equalValue(now.card, chosenVoice(then));
