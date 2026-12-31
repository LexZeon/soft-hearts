// I-162 / I-296: what CharacterCardStore.setVoices does to the card list, as a pure step (so it can be tested and the store stays small).
// `only` (I-296 follow, DeepSeek c593 item 7): a card whose voice is no longer the one in `only` is left alone, the user having chosen since the plan
// was made. The store calls this inside its write lock, so the check and the write cannot be split by another save.
// `settled` (Codex T-1773/T-1775): the settings voice choice this write deals with (CharacterCard.voiceSettled), written with the voice in the same
// write; a card `only` leaves alone is not marked either. A mark alone (the voice already right, or a choice set aside and shown) is a write too.
import { identicalCharacterVoice, normalizeCharacterVoice, type CharacterVoice } from '../../shared/foundation/character-voice';

export function applyVoices<C extends { id: string; voice?: CharacterVoice; voiceSettled?: number }>(cards: readonly C[], voices: ReadonlyMap<string, CharacterVoice | undefined>,
  only?: ReadonlyMap<string, unknown>, settled?: ReadonlyMap<string, number>): { cards: C[]; changed: boolean; applied: number } {
  let applied = 0, marked = 0; // c594: how many cards this really wrote (a skipped or already-identical card is not counted; a mark alone is not either)
  const next = cards.map(card => {
    if (only?.has(card.id) && !identicalCharacterVoice(card.voice, normalizeCharacterVoice(only.get(card.id)))) return card;
    const voice = normalizeCharacterVoice(voices.get(card.id)), mark = settled?.get(card.id);
    let out = card;
    if (voices.has(card.id) && !identicalCharacterVoice(card.voice, voice)) {
      applied++;
      const { voice: _before, ...rest } = card;
      out = (voice ? { ...rest, voice } : rest) as C;
    }
    if (mark !== undefined && mark > (card.voiceSettled ?? 0)) { marked++; out = { ...out, voiceSettled: mark }; }
    return out;
  });
  return { cards: next, changed: applied + marked > 0, applied };
}
