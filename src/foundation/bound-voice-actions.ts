// The two actions under the bound-voice note (src/foundation/bound-voice-note.ts): take the model's voice off, and take that back. The pages only draw
// them; what they do is registered by the window (src/voice/bound-voice-unbind.ts through src/wiring/bound-voice-wiring.ts). None registered: no buttons.
import type { TtsProvider } from '../../shared/foundation/tts-config';

export interface BoundVoiceActions {
  /** What taking it off would bring, for this character (undefined: the active one); null when there is nothing to take off here. */
  offer(characterId?: string): { after: TtsProvider; borrowed: boolean } | null;
  /** Taken off on this model and not yet changed again: who reads her now; null otherwise. */
  undone(characterId?: string): { after: TtsProvider } | null;
  remove(): Promise<void>;
  undo(): Promise<void>;
}
let current: BoundVoiceActions | null = null;
export const setBoundVoiceActions = (actions: BoundVoiceActions | null): void => { current = actions; };
export const boundVoiceActions = (): BoundVoiceActions | null => current;
