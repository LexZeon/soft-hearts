// I-288 batch 3 (review round): the voice she really speaks with, for the home card. Read from the resolved plan (instrument / paid / system), not from
// the system voice list, so a character on her instrument voice no longer reads "系统默认中文声音" there.
import { voiceInUseLine } from '../../shared/voice/voice-in-use';
import { uiText } from '../foundation/ui-language';
import { currentTtsConfig } from './voice-wiring';

export function herVoiceLine(): string | null {
  const select = document.getElementById('voice-select') as HTMLSelectElement | null;
  const picked = select && select.value ? select.selectedOptions[0]?.textContent?.trim() ?? '' : ''; // the list's first line ("系统默认中文声音") is no voice name
  return voiceInUseLine(currentTtsConfig().voicePlan, picked, uiText);
}
