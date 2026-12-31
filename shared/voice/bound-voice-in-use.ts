// Whose Drama 3 voice reads her right now: her card's own id, or the id her model binding holds (I-173: switching back to a model brings its
// bound voice back, so the card can be empty and the voice still be one). Both voice pages ask this one function, which asks the resolver the
// read-aloud and the audition use, so what the pages say cannot drift from what plays (Codex T-1806, T-1807).
import type { BoundVoiceReading } from '../foundation/bound-voice-reading';
import { normalizeCharacterVoice } from '../foundation/character-voice';
import type { TtsConfig } from '../foundation/tts-config';
import { characterTtsConfig, newCharacterVoice, type VoiceSettings, type VoiceSubject } from './character-voice-resolver';

/** The Drama 3 voice id that reads her through her model binding while her card names none; null when her card's own id (or no Drama 3 voice) reads. */
export function boundVoiceInUse(settings: VoiceSettings, card: VoiceSubject | null | undefined, modelPath: string = settings.model?.path ?? ''): { id: string } | null {
  const config = characterTtsConfig(settings, card, modelPath);
  if (config.voicePlan?.used !== 'fish' || !config.fishVoiceId) return null;
  const wanted = normalizeCharacterVoice(card?.voice) ?? newCharacterVoice(settings);
  return wanted.provider === 'fish' && wanted.voiceId ? null : { id: config.fishVoiceId };
}

/**
 * What the two voice pages say about the bound voice (T-1836 group 7 step 5, T-1839): `id` is the bound voice; `pending` is present while a voice write is owed
 * and the bound voice only takes over once it lands, with `nowId` what plays until then (her card's own Drama 3 id, or null when no Drama 3 voice plays).
 * Both come from the one resolver: `now` reads the card as the host holds it, `after` as it will be once the host has written what it owes, so the page
 * holds no flag of its own and the two cannot disagree with the reading path.
 * `playing` is what the window reads with from idle (the budget fallback, `FishVoiceFallback.peek`): when it moves the voice off Drama 3 the note says the limit
 * is why, never that the bound voice plays (c609 3.1). Without it the config is read as the resolver gives it.
 * `limitChose` (DeepSeek c612 3): whether the voice `playing` answers is the limit's doing (a Drama 3 voice swapped for the instrument one). A reading under way that started on another voice
 * (her card's system voice) is then named as that voice, and the limit is only blamed when it really chose. Without it any non-Drama 3 answer is read as the limit (the older callers).
 */
export function boundVoiceReading(settings: VoiceSettings, now: VoiceSubject | null | undefined, after: VoiceSubject | null | undefined, modelPath: string = settings.model?.path ?? '', playing?: (config: TtsConfig) => TtsConfig, next?: (config: TtsConfig) => TtsConfig, limitChose?: (config: TtsConfig) => boolean): BoundVoiceReading | null {
  const bound = boundVoiceInUse(settings, after, modelPath);
  if (!bound) return null;
  // T-1911: while a voice write is owed her card's own voice plays, also once the limit is lifted: the note never promises the bound voice before the write lands.
  let pending: BoundVoiceReading['pending'];
  if (boundVoiceInUse(settings, now, modelPath)?.id !== bound.id) {
    const config = characterTtsConfig(settings, now, modelPath);
    pending = { nowId: config.voicePlan?.used === 'fish' && config.fishVoiceId ? config.fishVoiceId : null };
  }
  const afterConfig = characterTtsConfig(settings, after, modelPath);
  // DeepSeek c611 10: with a write owed and no Drama 3 voice playing now (her card's own system voice), the limit changes nothing about what plays NOW; `budget` then says what
  // the write will bring (the instrument voice while the limit is used up) and the note words it that way. Nothing is split there: this and the next reading both play the card's voice.
  const noDramaNow = pending?.nowId === null;
  let budget = noDramaNow ? !!(next ?? playing) && (next ?? playing!)(afterConfig).provider !== 'fish' : !!playing && playing(afterConfig).provider !== 'fish';
  // Codex T-1938/T-1940: `playing` is this reading, `next` the one that starts from idle. When they sit on different sides of the limit the note says both.
  const nextInstrument = !!next && next(afterConfig).provider !== 'fish';
  let nextDiffers = !!next && nextInstrument !== budget; // with no Drama 3 voice now, budget is next's answer, so nothing splits there
  // DeepSeek c611 3: a reading that started in another Drama 3 voice than the one the settings name now (the binding changed in the middle of it) continues in that voice.
  let thisId: string | undefined;
  let thisOther: BoundVoiceReading['thisOther'];
  if (!noDramaNow && playing) {
    const reading = playing(afterConfig);
    if (reading.provider === 'fish' && reading.fishVoiceId && reading.fishVoiceId !== afterConfig.fishVoiceId && reading.fishVoiceId !== pending?.nowId) { thisId = reading.fishVoiceId; nextDiffers = true; }
    else if (reading.provider !== 'fish' && limitChose && !limitChose(afterConfig)) { // DeepSeek c612 3: it started on another voice and the limit had nothing to do with it
      thisOther = reading.provider === 'bailian' || reading.provider === 'instrument' ? reading.provider : 'system';
      budget = false; nextDiffers = true;
    }
  }
  return { id: bound.id, ...(budget ? { budget: true as const } : {}), ...(pending ? { pending } : {}), ...(nextDiffers ? { nextDiffers: true as const } : {}),
    ...(thisId || thisOther ? { ...(thisId ? { thisId } : { thisOther }), ...(nextInstrument ? { nextBudget: true as const } : {}) } : {}) };
}
