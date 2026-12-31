// I-162 step 1 (默认声音"包括服务商，也需要做兼容提示词-用于非默认服务商"):
// a character's own default voice, stored on her card (docs/claude/2026-11-19-character-voice-step1.md).
// Foundation: the card draft names this type, so it lives beside shared/foundation/character-card.ts. Pure, imports only foundation.
// What the voice part does with it (which voice really speaks, never the wrong gender): shared/voice/character-voice-resolver.ts.
import { normalizeReadingEntries, portableReadingEntries, type ReadingEntry } from './character-voice-reading';
import { cleanInstrumentPitch, isInstrumentName, type InstrumentName } from './instrument-voice';
import type { TtsProvider } from './tts-config';

/**
 * Her default voice: a provider and that provider's voice, her pace (and pitch, which only the system voice can change), and a 声音描述
 * (a short Chinese description: gender, age feel, timbre, pace, how she laughs). The description is the "compatible prompt": with another
 * provider it picks that provider's closest voice, and a provider that takes an instruction gets it as one.
 * It carries no key, no address and no path: keys and hosts stay global and encrypted in the host (electron/voice/tts.ts).
 */
export interface CharacterVoice {
  provider: TtsProvider;
  /** system: the voiceURI; bailian: the voice id; fish: Drama 3's reference_id. '' = pick one by the description. */
  voiceId: string;
  /**
   * 0.5…2; absent = nobody chose one: what is kept with her model, else the default's, speaks. 1 on a paid voice is a choice too (the slider pulled back to
   * 1.00×) and stays written, or that older pace would go on speaking. A version before 2026-12-29 reads such a card as one without a pace.
   */
  rate?: number;
  /** 0.5…2, the system voice only; absent = normal. */
  pitch?: number;
  /** 声音描述; absent or '' = none (the card's own text then decides gender and age). */
  description?: string;
  /** I-164 读法: what the voice reads instead of some shown texts (a name, a tic); absent = it reads the text as shown (shared/foundation/character-voice-reading.ts). */
  reading?: ReadingEntry[];
  /**
   * I-288: her own instrument and its pitch (semitones from the instrument's middle). Kept whatever the provider is: it is what she speaks with
   * when the instrument voice is hers or stands in for another one. Absent = the 8-bit square, and a pitch read from her 声音描述 and card.
   */
  instrument?: InstrumentName;
  instrumentPitch?: number;
  /**
   * What the providers that do not speak now were given for her (2026-12-12): trying another provider and coming back finds her voice id and pace
   * as they were, instead of an empty field. Never the provider above, never 'instrument' (its choice is the two fields above), never exported.
   */
  kept?: Partial<Record<TtsProvider, KeptVoice>>;
}
/** One provider's own part of her voice. */
export type KeptVoice = Pick<CharacterVoice, 'voiceId' | 'rate' | 'pitch'>;

export const CHARACTER_VOICE_DESCRIPTION_MAX = 300;
export const CHARACTER_VOICE_ID_MAX = 200;
const PROVIDERS: readonly TtsProvider[] = ['instrument', 'system', 'bailian', 'fish'];
const BAILIAN_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/u;
const FISH_ID = /^[A-Za-z0-9_-]{1,128}$/u;
const CONTROL = /[\u0000-\u001f\u007f]+/gu;

/** A voice id for its provider, or '' when it is not one (a path, a URL, a control character, the wrong shape). */
export function cleanVoiceId(provider: TtsProvider, value: unknown): string {
  if (typeof value !== 'string') return '';
  const id = value.trim();
  if (!id || id.length > CHARACTER_VOICE_ID_MAX || /[\u0000-\u001f\u007f]/u.test(id)) return '';
  if (provider === 'bailian') return BAILIAN_ID.test(id) ? id : '';
  if (provider === 'fish') return FISH_ID.test(id) ? id : '';
  if (provider === 'instrument') return ''; // I-288: the instrument is its own field, never an id
  // A system voiceURI is a name ("Microsoft Huihui - Chinese (Simplified, PRC)", "com.apple.voice.compact.zh-CN.Tingting"): never a path or a link.
  return /[\\/]/u.test(id) ? '' : id;
}

const pace = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.min(2, Math.max(0.5, value)) * 100) / 100 : undefined;

/** The description as kept: control characters become spaces, brackets go (Drama 3 reads brackets as directions), at most 300 characters. */
export function cleanVoiceDescription(value: unknown): string {
  if (typeof value !== 'string') return '';
  const text = value.replace(CONTROL, ' ').replace(/[\[\]<>{}]/gu, '').replace(/\s+/gu, ' ').trim();
  return Array.from(text).slice(0, CHARACTER_VOICE_DESCRIPTION_MAX).join('').trim();
}

/**
 * A stored or imported voice made safe, never throwing (a card must always load): an unknown provider drops the whole voice (undefined);
 * an unusable id becomes '' (picked by the description); fields it does not know are left out, so nothing unknown is ever stored or exported.
 */
export function normalizeCharacterVoice(value: unknown): CharacterVoice | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const input = value as Record<string, unknown>;
  const provider = PROVIDERS.find(item => item === input.provider);
  if (!provider) return undefined;
  const kept = keptVoices(provider, input.kept);
  const rate = pace(input.rate), pitch = pace(input.pitch), description = cleanVoiceDescription(input.description), reading = normalizeReadingEntries(input.reading);
  const instrumentPitch = cleanInstrumentPitch(input.instrumentPitch);
  return {
    provider,
    voiceId: cleanVoiceId(provider, input.voiceId),
    ...(rate !== undefined && (rate !== 1 || provider === 'bailian' || provider === 'fish') && provider !== 'instrument' ? { rate } : {}),
    ...(pitch !== undefined && pitch !== 1 && provider === 'system' ? { pitch } : {}),
    ...(description ? { description } : {}),
    ...(reading.length ? { reading } : {}),
    ...(isInstrumentName(input.instrument) ? { instrument: input.instrument } : {}),
    ...(instrumentPitch !== undefined ? { instrumentPitch } : {}),
    ...(kept ? { kept } : {}),
  };
}
/** The kept parts that say something, by the same rules as the voice itself; in one fixed order, so two equal voices read the same. */
function keptVoices(speaking: TtsProvider, value: unknown): CharacterVoice['kept'] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const out: NonNullable<CharacterVoice['kept']> = {};
  for (const provider of PROVIDERS) {
    const part = (value as Record<string, unknown>)[provider];
    if (provider === speaking || provider === 'instrument' || !part || typeof part !== 'object' || Array.isArray(part)) continue;
    const { voiceId, rate, pitch } = normalizeCharacterVoice({ ...part, provider, kept: undefined })!;
    if (voiceId || rate !== undefined || pitch !== undefined) out[provider] = { voiceId, ...(rate !== undefined ? { rate } : {}), ...(pitch !== undefined ? { pitch } : {}) };
  }
  return Object.keys(out).length ? out : undefined;
}
/**
 * `next` as it is stored in place of `before`: the provider she leaves keeps its voice id and pace, and what was kept already stays. Every save
 * goes through here (electron/cards/character-voice-save.ts for the page and the agent channel), so no writer has to know about it.
 */
export function withKeptVoices(before: CharacterVoice | undefined, next: CharacterVoice): CharacterVoice {
  const left = before && before.provider !== next.provider ? { [before.provider]: before } : {};
  return normalizeCharacterVoice({ ...next, kept: { ...before?.kept, ...left, ...next.kept } }) ?? next;
}
/** Her voice with another provider chosen: that provider's own voice id and pace as she last had them there (none: no voice id, the same pace). */
export function voiceOnProvider(voice: CharacterVoice | undefined, provider: TtsProvider): CharacterVoice {
  if (!voice) return { provider, voiceId: '' };
  if (voice.provider === provider) return voice;
  const own = voice.kept?.[provider];
  return withKeptVoices(voice, { ...voice, provider, voiceId: own?.voiceId ?? '', ...(own ? { rate: own.rate, pitch: own.pitch } : {}) });
}

// Key-like and path-like text never leaves in an exported card, even if someone typed it into the description.
const KEY_LIKE = /\b(?:sk|ak|pk|key|token|bearer)[-_ ]?[A-Za-z0-9_-]{12,}|\b[A-Za-z0-9_-]{32,}\b/giu;
const PATH_LIKE = /(?:[A-Za-z]:[\\/]|\\\\|~[\\/]|\/(?:Users|home|var|etc|tmp|mnt|opt)\/)[^\s，。；、]*/gu;
const LINK_LIKE = /\b(?:https?|file|mmd-asset):\/\/[^\s，。；、]*/giu;

/**
 * What a card export carries (the user's recommendation a, by default: provider, voice id and description, never a key): exactly the
 * normalized fields (not `kept`: a voice she does not use now stays on this computer), with anything that looks like a key, a path or a link cut out of the description. The voice id already cannot be a path.
 */
export function portableCharacterVoice(voice: unknown): CharacterVoice | undefined {
  const normal = normalizeCharacterVoice(voice);
  if (!normal) return undefined;
  const description = normal.description ? cleanVoiceDescription(normal.description.replace(LINK_LIKE, '').replace(PATH_LIKE, '').replace(KEY_LIKE, '')) : '';
  // A system voice is a readable name: one that looks like a key is not a voice name. Bailian and Drama 3 ids are their own fixed shapes.
  const voiceId = normal.provider === 'system' && new RegExp(KEY_LIKE.source, 'iu').test(normal.voiceId) ? '' : normal.voiceId;
  return { provider: normal.provider, voiceId, ...(normal.rate !== undefined ? { rate: normal.rate } : {}), ...(normal.pitch !== undefined ? { pitch: normal.pitch } : {}),
    ...(description ? { description } : {}), ...portableReading(normal.reading),
    ...(normal.instrument ? { instrument: normal.instrument } : {}), ...(normal.instrumentPitch !== undefined ? { instrumentPitch: normal.instrumentPitch } : {}) };
}
/** The export's reading map: entries without a key, a path or a link; none left = the field is left out. */
function portableReading(reading: ReadingEntry[] | undefined): { reading?: ReadingEntry[] } {
  const kept = portableReadingEntries(reading);
  return kept.length ? { reading: kept } : {};
}

/** Two voices are the same choice: what she speaks with. What is kept for other providers does not count. */
export function sameCharacterVoice(a: CharacterVoice | undefined, b: CharacterVoice | undefined): boolean {
  const choice = (voice: CharacterVoice | undefined) => { const normal = normalizeCharacterVoice(voice); return normal ? { ...normal, kept: undefined } : null; };
  return JSON.stringify(choice(a)) === JSON.stringify(choice(b));
}
/** Two voices are stored the same, the kept ones included: there is nothing to write. */
export function identicalCharacterVoice(a: CharacterVoice | undefined, b: CharacterVoice | undefined): boolean {
  return JSON.stringify(normalizeCharacterVoice(a) ?? null) === JSON.stringify(normalizeCharacterVoice(b) ?? null);
}
