// The pace one character is read at (I-316): where it is kept, who it is read from, and the one way a new number is written (the table in
// docs/claude/2026-12-29-card-that-works.md; every cell of it: tests/own-voice-pace-table.test.ts). Pure.
//  - Her own voice reads her (Bailian, Drama 3, the system voice): the number on her card (`voice.rate`); where the card names none, a paid voice takes
//    the inherited one.
//  - A paid voice that is not her card's reads her (she follows the default, or it stands in for hers): the inherited one: kept with her model
//    (tts.styleBindings), else the one for everyone (tts.rate).
// A new number goes to the one place it counts, and nothing else is written along: so it is written or it is not, it is put back by putting that
// one number back, and it never changes what she sounds like with another voice.
import { equalValue } from '../foundation/equal-value';
import { normalizeCharacterVoice, type CharacterVoice } from '../foundation/character-voice';
import type { TtsConfig, TtsProvider, TtsStyleBinding } from '../foundation/tts-config';
import { characterTtsConfig, inheritedPace, type VoiceSettings, type VoiceSubject } from './character-voice-resolver';
import { DEFAULT_TTS_CONFIG, MAX_TTS_STYLE_BINDINGS, isCloudTtsProvider, resolveStyleBinding } from './tts';

export interface OwnPace { provider: TtsProvider; /** 100 = her ordinary pace. */ percent: number; /** Where it is kept: on her card, or with the model of this path. */ at: 'card' | { model: string } }
/** One of the two is written: her card's voice, or the settings' tts. */
export type PaceWrite = { voice: CharacterVoice } | { tts: TtsConfig };
export interface PaceChange { write: PaceWrite; /** The number alone as it was, onto what is there now; null: it is no longer the one written here. */ back(settings: VoiceSettings, card: VoiceSubject | null | undefined): PaceWrite | null }

const ttsOf = (settings: VoiceSettings): TtsConfig => settings.tts ?? (DEFAULT_TTS_CONFIG as TtsConfig);
const readerOf = (settings: VoiceSettings, card: VoiceSubject, modelPath: string): TtsProvider => {
  const config = characterTtsConfig(settings, card, modelPath);
  return config.voicePlan?.used ?? config.provider;
};
const percentOf = (rate: number): number => Math.round(rate * 100);
const isOf = (id: string, model: string) => (binding: TtsStyleBinding): boolean => binding.characterId === id && binding.modelPath === model;

/** Her card's paid voice is the one a pace of hers is for: it reads her, or no paid voice does now. Not while another paid voice stands in: that has its own. */
export function paceIsCards(settings: VoiceSettings, card: VoiceSubject, modelPath: string): boolean {
  const own = normalizeCharacterVoice(card.voice)?.provider, used = readerOf(settings, card, modelPath);
  return !!own && isCloudTtsProvider(own) && (used === own || !isCloudTtsProvider(used));
}

/**
 * The voice that reads her now and its pace; null: there is no number of hers (her instrument voice; a system voice that is not her own; a paid voice
 * that is not her own with no model to keep one with). `modelPath`: '' for someone beside her, as she is read (electron/voice/stage-voices.ts).
 */
export function ownPace(settings: VoiceSettings, card: VoiceSubject | null | undefined, modelPath: string = settings.model?.path ?? ''): OwnPace | null {
  if (!card) return null;
  const own = normalizeCharacterVoice(card.voice), provider = readerOf(settings, card, modelPath), paid = isCloudTtsProvider(provider);
  if (provider !== 'instrument' && own?.provider === provider) return { provider, percent: percentOf(own.rate ?? (paid ? inheritedPace(settings, card.id, modelPath) : 1)), at: 'card' };
  const model = modelPath || resolveStyleBinding(ttsOf(settings), card.id, modelPath)?.modelPath;
  return paid && model ? { provider, percent: percentOf(inheritedPace(settings, card.id, modelPath)), at: { model } } : null;
}

/** What to write for this pace, and how it is taken back. Null where she has none (ownPace). */
export function withOwnPace(settings: VoiceSettings, card: VoiceSubject | null | undefined, percent: number, modelPath: string = settings.model?.path ?? ''): PaceChange | null {
  const pace = ownPace(settings, card, modelPath), rate = percent / 100;
  if (!pace || !card) return null;
  const { provider, at } = pace;
  if (at === 'card') {
    const own = normalizeCharacterVoice(card.voice)!;
    return { write: { voice: { ...own, rate } }, back: (_settings, then) => {
      const now = normalizeCharacterVoice(then?.voice), unnamed = isCloudTtsProvider(provider) ? NaN : 1; // the system voice's ordinary pace is stored as none
      return now?.provider === provider && percentOf(now.rate ?? unnamed) === percent ? { voice: { ...now, rate: own.rate } } : null;
    } };
  }
  const tts = ttsOf(settings), all = tts.styleBindings ?? [], hers = isOf(card.id, at.model), was = all.find(hers);
  // Nothing kept with this model yet: what she is read with now, at the new pace (a voice found for her is named, or the default's would take its place).
  const now: TtsStyleBinding = was ? { ...was, rate } : { voice: characterTtsConfig(settings, card, modelPath).voice, instruction: tts.instruction, emotion: tts.emotion,
    ...resolveStyleBinding(tts, card.id, at.model), characterId: card.id, modelPath: at.model, rate };
  return { write: { tts: { ...tts, styleBindings: was ? all.map(item => item === was ? now : item) : [...all, now].slice(-MAX_TTS_STYLE_BINDINGS) } }, back: then => {
    const tts = ttsOf(then), all = tts.styleBindings ?? [], kept = all.find(hers);
    if (!kept || percentOf(kept.rate) !== percent) return null;
    if (!was && equalValue(kept, now)) return { tts: { ...tts, styleBindings: all.filter(item => item !== kept) } };
    return { tts: { ...tts, styleBindings: all.map(item => item === kept ? { ...item, rate: was?.rate ?? pace.percent / 100 } : item) } };
  } };
}
