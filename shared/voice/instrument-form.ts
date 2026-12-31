// I-288 batch 3 (docs/claude/2026-12-11-i288-batch3-voice-ui.md): what the character page's 「她的声音」 shows and does for her instrument voice:
// which instrument, which pitch (her own, or the one read from her 声音描述), and the temporary values a preview plays. Pure: the window's
// controls (src/cards/CharacterVoiceInstrument.ts) read and change the form only through these, so the page, the tests and the mutation checks
// hold the same rules. Nothing here writes a card; a preview takes values out of the form and never puts anything back.
//
// - Instrument: what the form has; a card that names none speaks in the 8-bit square (DEFAULT_INSTRUMENT), so that is what is shown.
// - Pitch: what the form has, else the pitch her traits give (shared/voice/instrument-pitch.ts: the same reading the resolver uses). Back to
//   "auto" removes the field; it never stores 0 (a stored 0 would be her own choice and stop following her description).
// - Speed, pause and strength are not here: they follow her mood (src/voice/instrument/mood.ts), never a slider.
import { DEFAULT_INSTRUMENT, INSTRUMENT_PITCH_LIMIT, cleanInstrumentPitch, type InstrumentName } from '../foundation/instrument-voice';
import type { TtsProvider } from '../foundation/tts-config';
import { speechToneFor, type SpeechTone } from './speech-mood-tone';
import { instrumentPitchFor } from './instrument-pitch';
import type { VoiceForm } from './character-voice-form';
import { voiceTraits, type VoiceTraits } from './voice-traits';

/** The choices, in the order shown (the 8-bit square first: the default). Chinese; the window translates the labels. */
export const INSTRUMENT_CHOICES: readonly { readonly id: InstrumentName; readonly label: string }[] = Object.freeze([
  { id: 'square', label: '方波（8bit）' }, { id: 'hum', label: '哼哼' }, { id: 'ocarina', label: '陶笛' }, { id: 'cello', label: '大提琴' },
]);
export const INSTRUMENT_PITCH_RANGE = Object.freeze({ min: -INSTRUMENT_PITCH_LIMIT, max: INSTRUMENT_PITCH_LIMIT, step: 1 });

/** The instrument she would speak with now. */
export const instrumentShown = (form: Pick<VoiceForm, 'instrument'>): InstrumentName => form.instrument ?? DEFAULT_INSTRUMENT;

/** The traits her pitch is read from: her 声音描述 as it is in the form now, and her card's text. */
export const traitsOfForm = (form: Pick<VoiceForm, 'description'>, cardText: string): VoiceTraits => voiceTraits(form.description, cardText);

/** The pitch shown, in semitones, and whether it is the automatic one (nothing stored: it follows her 声音描述). */
export function pitchShown(form: Pick<VoiceForm, 'instrumentPitch' | 'description'>, cardText: string): { semitones: number; auto: boolean } {
  const own = cleanInstrumentPitch(form.instrumentPitch);
  return own === undefined ? { semitones: instrumentPitchFor(traitsOfForm(form, cardText)), auto: true } : { semitones: own, auto: false };
}

/** The form with her instrument chosen. */
export const withInstrument = (form: VoiceForm, instrument: InstrumentName): VoiceForm => ({ ...form, instrument });
/** The form with her own pitch; a number that is not a whole pitch in range is made one. */
export function withPitch(form: VoiceForm, semitones: number): VoiceForm {
  const instrumentPitch = cleanInstrumentPitch(semitones);
  return instrumentPitch === undefined ? form : { ...form, instrumentPitch };
}
/** Back to automatic: the field is removed (not set to 0), so saving stores no pitch and she follows her 声音描述 again. */
export function withAutoPitch(form: VoiceForm): VoiceForm {
  const { instrumentPitch: _removed, ...rest } = form;
  return rest;
}

/** The two moods a preview plays: the same line, the calm one and the happy one (the tones her replies take from the same table). */
export type TrialMood = 'calm' | 'happy';
export const TRIAL_MOODS: readonly TrialMood[] = Object.freeze(['calm', 'happy'] as const);
const TRIAL_TONES: Readonly<Record<TrialMood, SpeechTone | null>> = Object.freeze({
  calm: null,
  happy: speechToneFor({ primary: 'happy', context: 'positive' }),
});
/** What a preview plays: the form's own values (saved or not) and a mood; read from the form, never written to a card. */
export interface InstrumentTrial { instrument: InstrumentName; pitch: number; tone: SpeechTone | null }
export function trialOf(form: VoiceForm, cardText: string, mood: TrialMood): InstrumentTrial {
  return { instrument: instrumentShown(form), pitch: pitchShown(form, cardText).semitones, tone: TRIAL_TONES[mood] };
}

/**
 * Whether her paid voice, not usable now (its key is not saved), is replaced by her instrument: the resolver goes to the default voice
 * for new characters when that one can speak (the system voice always can), and to her instrument when it cannot or is her own provider.
 * Only then does the page say "先用她自己的乐器声" and offer her instrument; otherwise the old line (another voice reads) stands.
 */
export function fallsBackToInstrument(newDefaultProvider: TtsProvider | undefined, defaultReady: boolean, wanted: TtsProvider): boolean {
  return !newDefaultProvider || newDefaultProvider === 'instrument' || newDefaultProvider === wanted || !defaultReady;
}
