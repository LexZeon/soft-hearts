// The one judgement about a sentence nobody asked to pay for (her card's greeting, the receipt of a small control): 百炼 and Drama 3 bill by
// the character, so such a sentence goes to them only when that was agreed (its own knob: greeting-voice names the voices, command-receipt-voice is one yes or no). The free voices are never held back.
import { isCloudTtsProvider, type TtsConfig } from '../../shared/voice';
import { TtsError } from './tts';

export function spendsNothingUnasked(paidVoice: boolean, provider: TtsConfig['provider']): boolean {
  return paidVoice || !isCloudTtsProvider(provider);
}

/**
 * A line this computer worded itself (electron/initiative/inner-loop/reminder-anyway.ts) is never sent to a voice that bills, whoever asks.
 * The window reads such a line in her instrument voice (src/voice/own-line-voice.ts); this is the host's own hold. Quiet: nothing is reported.
 */
export function keepUnbilled(provider: TtsConfig['provider']): void {
  if (spendsNothingUnasked(false, provider)) return;
  const held = new TtsError('这一句不用收费声音念。');
  held.quiet = true;
  throw held;
}
