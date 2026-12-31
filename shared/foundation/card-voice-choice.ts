// A voice the user chose for a character in the settings (the voice panel, the system voice list, the agent channel's voice tools), kept in
// settings.json (AppSettings.cardVoiceChoices) by the same write that saved the choice. Codex T-1773, T-1775 (2026-12-20): the record that proves
// "this is the user's latest explicit voice choice for this card" lives in the store whose write succeeded together with the choice, so no third
// file can disagree with it. The host owns it like instrumentVoiceMigration: SettingsStore.load reads it, validateSettings carries the stored one,
// keepHostRecords keeps it, and a window's save never sets it. The rule that reads it: shared/voice/card-voice-owed.ts.
import { normalizeCharacterVoice, type CharacterVoice } from './character-voice';

/** As many characters as a profile can hold (shared/cards/character-cards.ts MAX_CHARACTER_CARDS). */
export const CARD_VOICE_CHOICES_MAX = 64;

export interface CardVoiceChoice {
  /**
   * The number of this choice for this card: one more than any choice the settings or the card had seen (shared/voice/card-voice-owed.ts
   * nextChoiceSeq). The card keeps the highest number it has dealt with (CharacterCard.voiceSettled): written with the voice when it took the
   * choice up, with a voice chosen on the card itself, or once the owner was told that it was set aside.
   */
  seq: number;
  /** What her card should hold. */
  voice: CharacterVoice;
  /** Her card's voice when the choice was made (null: none) ... */
  cardWas: CharacterVoice | null;
  /** ... and its voice revision then (CharacterCard.voiceRev, absent = 0). A card whose voice was written since is no longer what the choice was made over. */
  cardRev: number;
}
/** By card id: the latest choice per card (a newer one replaces the older in the same write). */
export type CardVoiceChoices = Record<string, CardVoiceChoice>;

const count = (value: unknown, least: number): number | undefined => typeof value === 'number' && Number.isSafeInteger(value) && value >= least ? value : undefined;

/** The stored record as this version reads it: anything that is not a whole choice is left out; undefined when nothing is left. */
export function cleanCardVoiceChoices(value: unknown): CardVoiceChoices | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const out: CardVoiceChoices = {};
  for (const [id, raw] of Object.entries(value as Record<string, unknown>).slice(0, CARD_VOICE_CHOICES_MAX)) {
    const entry = raw as Partial<Record<keyof CardVoiceChoice, unknown>> | null;
    const seq = count(entry?.seq, 1), cardRev = count(entry?.cardRev, 0), voice = normalizeCharacterVoice(entry?.voice);
    const cardWas = entry?.cardWas === null ? null : normalizeCharacterVoice(entry?.cardWas);
    if (!id || id.length > 100 || seq === undefined || cardRev === undefined || !voice || cardWas === undefined) continue;
    out[id] = { seq, voice, cardWas, cardRev };
  }
  return Object.keys(out).length ? out : undefined;
}
