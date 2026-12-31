// I-162 step 2: the character page's 「她的声音」 saves here. It writes one card's voice through the same store the resolver's input comes from
// (CharacterCardStore.setVoices), and nothing else: it starts no voice, spends nothing, and never touches a key. What is stored is only what
// normalizeCharacterVoice lets through (provider, voice id of that provider's shape, pace, pitch, 声音描述), and what the provider she leaves was
// given for her stays on the card (withKeptVoices): choosing it again finds it.
// Codex T-1773/T-1775: a voice chosen here is the user's latest choice for her, so it overrules any voice chosen for her in the settings that the card
// has not taken up yet: `settled` (the number of that choice, shared/voice/card-voice-owed.ts) is written in the same card write, also when the voice
// chosen is the one she already has.
import type { CharacterCardState } from '../../shared/foundation/character-card';
import { normalizeCharacterVoice, withKeptVoices, type CharacterVoice } from '../../shared/foundation/character-voice';
import type { CharacterCardStore } from './character-cards';

/**
 * Sets her voice (a voice), or takes it away (null: she speaks with the default voice for new characters again). Throws for a card that does not
 * exist or for a voice that is not one (an unknown provider): a card keeps what it had in that case.
 */
export async function saveCharacterVoice(store: Pick<CharacterCardStore, 'publicState' | 'setVoices'>, id: unknown, voice: unknown, settled?: number): Promise<CharacterCardState> {
  if (typeof id !== 'string' || !store.publicState().cards.some(card => card.id === id)) throw new Error('角色卡不存在。');
  // A voice chosen here is the user's choice whichever page it came from: with no settings choice to deal with it still leaves the "handled" mark (at least 1),
  // so no start step (the instrument move, the preset follow) replaces it later (the gate, electron/settings/card-voice-owed-host.ts voicesNotChosen). A card never chosen for keeps 0.
  const mark = new Map([[id, settled || Math.max(1, store.publicState().cards.find(card => card.id === id)?.voiceSettled ?? 0)]]);
  if (voice === null) return store.setVoices(new Map([[id, undefined]]), undefined, mark);
  const normal = normalizeCharacterVoice(voice);
  if (!normal) throw new Error('这个声音选项不能用：服务商不认识。');
  const before = normalizeCharacterVoice(store.publicState().cards.find(card => card.id === id)?.voice);
  return store.setVoices(new Map<string, CharacterVoice | undefined>([[id, withKeptVoices(before, normal)]]), undefined, mark);
}
