// Wires 「解除这个模型绑定的声音」 (src/voice/bound-voice-unbind.ts) to this window's settings, card and save. Control window only.
import { setBoundVoiceActions } from '../foundation/bound-voice-actions';
import { cardWithOwed } from '../../shared/voice/card-voice-owed';
import { BoundVoiceUnbinder } from '../voice/bound-voice-unbind';
import { boundVoiceHub } from '../voice/bound-voice-hub';
import { characterState } from './cards-wiring';
import { save, settings } from './settings-wiring';
import { voiceContext } from './voice-wiring';

export function wireBoundVoiceActions(): void {
  setBoundVoiceActions(new BoundVoiceUnbinder({
    settings: () => settings,
    context: voiceContext,
    card: () => cardWithOwed(characterState?.cards.find(card => card.id === characterState?.activeId), characterState?.voiceOwed) ?? null,
    save: async tts => {
      const before = settings.tts;
      settings.tts = tts;
      if (await save()) return true;
      settings.tts = before;
      return false;
    },
    changed: () => boundVoiceHub.changed(),
  }));
}
