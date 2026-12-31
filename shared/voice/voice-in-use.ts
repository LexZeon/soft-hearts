// I-288 batch 3 (review round): the voice she really speaks with now, in one short phrase, read from the resolved plan (VoicePlan.used), never
// from "no paid voice, so the system voice". The home card, the status tool and anything else that names her voice use this one reading.
// Pure; Chinese source words (the window translates them with uiText), the English forms are in ui-copy.instrument.en.ts.
import type { InstrumentName } from '../foundation/instrument-voice';
import { DEFAULT_INSTRUMENT } from '../foundation/instrument-voice';
import type { VoicePlan } from '../foundation/tts-config';

const INSTRUMENT_WORD: Readonly<Record<InstrumentName, string>> = Object.freeze({ square: '方波', hum: '哼哼', ocarina: '陶笛', cello: '大提琴' });
export const INSTRUMENT_VOICE_WORD = '她自己的乐器声';

/**
 * Chinese source phrase for the voice in use: instrument voice names the instrument ("她自己的乐器声 · 方波"), a paid voice names its provider,
 * the system voice names the one picked (systemName) or just "系统声音". Null when there is no plan yet (the caller keeps its own words).
 */
export function voiceInUseWords(plan: Pick<VoicePlan, 'used' | 'instrument'> | undefined, systemName = ''): { words: string; instrument?: InstrumentName } | null {
  if (!plan) return null;
  if (plan.used === 'instrument') { const instrument = plan.instrument ?? DEFAULT_INSTRUMENT; return { words: INSTRUMENT_VOICE_WORD, instrument }; }
  if (plan.used === 'bailian') return { words: '百炼' };
  if (plan.used === 'fish') return { words: 'Drama 3' };
  return { words: systemName || '系统声音' };
}
/** The instrument's own word ("方波"), for the part after the dot. */
export const instrumentWord = (instrument: InstrumentName): string => INSTRUMENT_WORD[instrument];
/** The phrase the home card shows: "她自己的乐器声 · 方波", "Drama 3", the picked system voice. `tr` turns the Chinese source words into the interface language. */
export function voiceInUseLine(plan: Pick<VoicePlan, 'used' | 'instrument'> | undefined, systemName: string, tr: (zh: string) => string): string | null {
  const voice = voiceInUseWords(plan, systemName);
  if (!voice) return null;
  return voice.instrument ? `${tr(voice.words)} · ${tr(instrumentWord(voice.instrument))}` : tr(voice.words);
}
