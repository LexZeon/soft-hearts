// The types of a card's voice debt as the windows get them with the cards (the behaviour is in shared/voice/card-voice-owed.ts).
// Since Codex T-1773/T-1775 the host works them out from the settings' voice choices (shared/foundation/card-voice-choice.ts) and the cards; no
// file of their own holds them any more.
import type { CharacterVoice } from './character-voice';

export interface VoiceOwed {
  id: string;
  /** What her card should hold. */
  voice: CharacterVoice;
  /** What her card holds now (null: no voice). */
  cardWas: CharacterVoice | null;
  /** Her card's voice revision now (absent = 0): a window holding an older list sees that the card was written since. */
  cardRev?: number;
}

/**
 * Why a voice chosen in the settings was not written to her card after all (the card keeps its own voice):
 * 'card-changed': her card's voice was changed since by something other than a voice choice (a card file update, a preset follow);
 * 'unknown': a record from an older version that cannot prove it is still the latest choice (Codex T-1770).
 */
export type VoiceSetAsideReason = 'card-changed' | 'unknown';
/** One choice set aside that the owner has not been shown yet: the control window shows it once it can be read, then says so (`key`). */
export interface VoiceSetAside { key: string; id: string; reason: VoiceSetAsideReason }
