/**
 * Reads a line of her own aloud in the small window, at the level the host marked it with: her answer to your touch at night or
 * drowsy is soft (`event.soft`, shared/behaviors/touch-response/night.ts), every other line is at your usual level.
 * One function so that the mark cannot be left out at the call (tests/night-touch.test.ts).
 */
import { lineVoice } from '../../shared/mood';
import { readingOwnLine } from './own-line-voice';

export function sayInitiative<V extends { readonly volume: number }, R>(
  speech: { speak(text: string, voice: V, context: { replyId: string }): R },
  voice: V,
  event: { readonly message: { readonly id: string; readonly text: string }; readonly soft?: true; readonly unbilled?: true },
): R {
  return readingOwnLine(event.unbilled === true, () => speech.speak(event.message.text, lineVoice(voice, event.soft === true), { replyId: event.message.id }));
}
