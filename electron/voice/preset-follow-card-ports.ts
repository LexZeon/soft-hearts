// I-296: the card side of the preset follow's ports, over the real card store: what the cards say now, and a write that the store only applies to a
// card still holding the voice the plan saw (checked inside the store's own write lock, electron/cards/voices-apply.ts). Its own file so a test
// can run the whole follow over a real store; electron/wiring/cards-ready-wiring.ts only hands it the store.
import type { CharacterVoice } from '../../shared/foundation/character-voice';
import type { PresetFollowPorts } from './preset-instrument-follow-step';

/** The two things of the card store (electron/cards/character-cards.ts) the follow uses. */
export interface FollowCardStore {
  publicState(): { cards: readonly { id: string; voice?: unknown }[] };
  setVoicesCounted(voices: Map<string, CharacterVoice>, only?: ReadonlyMap<string, unknown>): Promise<{ applied: number }>;
}

export function followCardPorts(store: FollowCardStore): Pick<PresetFollowPorts, 'cards' | 'setVoices'> {
  return {
    cards: () => store.publicState().cards.map(card => ({ id: card.id, voice: card.voice })),
    setVoices: async (voices, only) => (await store.setVoicesCounted(voices, only)).applied,
  };
}
