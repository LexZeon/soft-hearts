// The lower audition button in the voice panel saves the form first and then plays. These two functions are the one place where
// "what the form says" turns into "what her settings become" and "which voice then speaks", so the button's label and the press use
// the same resolution (shared/voice/character-voice-resolver.ts characterTtsConfig, then Drama 3's monthly fallback) and never a copy of it.
// Found by the DeepSeek c603 review (finding 1): the label named the wanted voice while playback fell back to another.
import type { TtsConfig, TtsProvider, TtsStyleBinding } from '../../shared/foundation/tts-config';
import { normalizeCharacterVoice, type CharacterVoice } from '../../shared/foundation/character-voice';
import { characterTtsConfig, type VoiceSettings, type VoiceSubject } from '../../shared/voice/character-voice-resolver';
import { followedVoice } from '../../shared/voice/character-voice-settle';
import { activeCardOwed, CARD_VOICE_OWED_MESSAGE } from '../../shared/voice/card-voice-owed';
import { DEFAULT_TTS_CONFIG, resolveStyleBinding } from '../../shared/voice/tts';
import { boundVoiceInUse } from '../../shared/voice/bound-voice-in-use';

/**
 * The settings `tts` after the voice panel saves `draft` for this character and model (what the panel's onChange stores).
 * `keepBound`: the Drama 3 id her model binding supplies while her card names none (boundVoiceInUse). An empty id box then means "leave it", not "clear it":
 * saving the page without touching the box must not drop the voice that reads her (Codex T-1807; dropping it is not a thing this box can say).
 */
export function applyVoiceDraft(current: TtsConfig | undefined, draft: TtsConfig, context: { characterId: string; modelPath: string }, keepBound?: string): TtsConfig {
  const base = current ?? structuredClone(DEFAULT_TTS_CONFIG) as TtsConfig;
  const { voice, instruction, emotion, rate, fishActingStyle, ownProvider } = draft;
  const fishVoiceId = keepBound && !draft.fishVoiceId?.trim() ? keepBound : draft.fishVoiceId; // ownProvider = her own read-aloud provider (absent = follow global)
  // 2026-12-22: the id taken off this binding stays recorded across a save of the form (「撤回」 needs it).
  // A model that borrows the voice from another binding gets one of its own here, so it takes the mark of the binding it was reading.
  const fishVoiceRemoved = resolveStyleBinding(base, context.characterId, context.modelPath)?.fishVoiceRemoved;
  const next: TtsConfig = {
    ...base, provider: draft.provider, apiHost: draft.apiHost, region: draft.region,
    model: draft.model, apiKey: draft.apiKey, introduced: draft.introduced,
    fishApiKey: draft.fishApiKey, fishMonthlyCapUsd: draft.fishMonthlyCapUsd,
    ...(context.characterId && context.modelPath ? { styleBindings: [
      ...(base.styleBindings ?? []).filter(binding => binding.characterId !== context.characterId || binding.modelPath !== context.modelPath),
      { ...context, voice, instruction, emotion, rate, fishVoiceId, ...(fishActingStyle ? { fishActingStyle } : {}), ...(ownProvider ? { provider: ownProvider } : {}), ...(fishVoiceRemoved ? { fishVoiceRemoved } : {}) },
    ].slice(-64) } : { voice, instruction, emotion, rate, fishVoiceId, ...(fishActingStyle ? { fishActingStyle } : {}) }),
  };
  if (!fishActingStyle && !(context.characterId && context.modelPath)) delete next.fishActingStyle;
  return next;
}

/**
 * The voice that will speak after the press saves `draft`: the resolver on the saved-to-be settings and on the card as the save will leave it, then
 * the same Drama 3 month check the player uses. 2026-12-20 (Codex T-1697, T-1703): the host's save moves her card's voice along with her binding
 * (followedVoice, as electron/wiring/cards-ready-wiring.ts runs it), and the resolver puts the card's own voice id first, so a cleared id field
 * resolves as cleared only when the card is read the way the save will leave it, not as the card stands before the press.
 */
export function providerAfterSave(input: {
  settings: VoiceSettings; draft: TtsConfig; context: { characterId: string; modelPath: string };
  card: VoiceSubject | null | undefined; fallback: (config: TtsConfig) => TtsConfig;
  /** What the form showed before the draft (voicePick): a choice the host's save cannot tell from her model's old binding is written after it too. */
  shown?: TtsConfig;
}): TtsProvider {
  const settings: VoiceSettings = { ...input.settings, tts: applyVoiceDraft(input.settings.tts, input.draft, input.context, boundVoiceInUse(input.settings, input.card, input.context.modelPath)?.id) };
  const card = input.card ?? (input.context.characterId ? { id: input.context.characterId } : null);
  const saved = card && cardAfterSave(input.settings, settings, card);
  const late = saved && input.shown ? pickLeftBehind(voicePick(input.settings.tts, input.draft, input.shown, input.context), saved.voice) : null;
  return input.fallback(characterTtsConfig(settings, saved && late ? { ...saved, voice: late } : saved, input.context.modelPath)).provider;
}

/** Her card as the save leaves it: the voice her binding moves along (nothing else on the card changes). */
export function cardAfterSave<Card extends VoiceSubject>(before: VoiceSettings, after: VoiceSettings, card: Card): Card {
  const moved = followedVoice(before, after, card);
  return moved ? { ...card, voice: moved } : card;
}

/**
 * 2026-12-26: what the user changed on the form. The host's save sees a choice as a change of her model's binding (followedVoice). Her card's own voice comes
 * first and the binding may be an old one (her voice was changed on the character page since): the form then shows the card's voice, and picking exactly
 * the one the old binding still names changes nothing in the binding, so the host moved nothing and the choice was lost without a word.
 */
export interface VoicePick { characterId: string; draft: TtsConfig; shown: TtsConfig; binding: TtsStyleBinding | undefined }
/** Taken before the save (afterwards the binding is the draft itself). */
export function voicePick(tts: TtsConfig | undefined, draft: TtsConfig, shown: TtsConfig, context: { characterId: string; modelPath: string }): VoicePick {
  return { characterId: context.characterId, draft, shown, binding: context.characterId && context.modelPath ? resolveStyleBinding(tts ?? DEFAULT_TTS_CONFIG, context.characterId, context.modelPath) : undefined };
}
/** Her voice with the choice the save left behind; null when nothing was: not changed on the form, already on her card, or not what the old binding says. */
export function pickLeftBehind({ draft, shown, binding }: VoicePick, card: CharacterVoice | undefined): CharacterVoice | null {
  const own = normalizeCharacterVoice(card);
  if (!own || !binding || (own.provider !== 'bailian' && own.provider !== 'fish')) return null;
  const id = (config: Pick<TtsConfig, 'voice' | 'fishVoiceId'>) => (own.provider === 'bailian' ? config.voice : config.fishVoiceId) ?? '';
  const voiceId = id(draft), lostId = voiceId !== id(shown) && voiceId === id(binding) && voiceId !== own.voiceId && (own.provider === 'fish' || !!voiceId);
  const lostRate = draft.rate !== shown.rate && draft.rate === binding.rate && draft.rate !== own.rate;
  return lostId || lostRate ? normalizeCharacterVoice({ ...own, ...(lostId ? { voiceId } : {}), ...(lostRate ? { rate: draft.rate } : {}) }) ?? null : null;
}
/** After the save, with her card read again: a choice left behind goes onto her card the way the character page writes it. */
export async function landVoicePick(pick: VoicePick, card: VoiceSubject | null | undefined, write: (id: string, voice: CharacterVoice) => Promise<void>): Promise<void> {
  const voice = card && card.id === pick.characterId ? pickLeftBehind(pick, card.voice) : null;
  if (voice) await write(pick.characterId, voice);
}

/** What saving the voice panel's form needs from the window (src/wiring/control-window-wiring.ts). */
export interface VoicePanelSave {
  tts: TtsConfig | undefined; shown: TtsConfig; context: { characterId: string; modelPath: string };
  /** Stores the draft (applyVoiceDraft) and saves; throws when it was not saved. */
  save(draft: TtsConfig): Promise<void>;
  readCards(): Promise<void>; refuse(): void;
  card(id: string): VoiceSubject | null | undefined; write(id: string, voice: CharacterVoice): Promise<void>;
}
/** The panel's save, in its order: the choice is noted, the settings are saved, her card is read again (a failed read is not a failed save), a card that is behind stops it, a choice left behind lands. */
export async function saveVoicePanel(draft: TtsConfig, ports: VoicePanelSave): Promise<void> {
  const pick = voicePick(ports.tts, draft, ports.shown, ports.context);
  await ports.save(draft);
  await ports.readCards().catch(() => {});
  ports.refuse();
  await landVoicePick(pick, ports.card(pick.characterId), ports.write);
}

/** The audition plays from the cards as the host holds them now: they are read first, and when they cannot be read nothing plays (Codex T-1697, T-1703). */
export async function playFromSavedCards(readCards: () => Promise<void>, play: () => Promise<void>, refuse?: () => void): Promise<void> {
  await readCards();
  refuse?.(); // c605: her card may still be behind the settings: nothing plays from a card that disagrees
  await play();
}
/** c605 / T-1720: her card owes the voice the settings hold (the host could not write it): the press stops here, with the reason itself as the message (translated by the caller). */
export function refuseWhileOwed(state: Parameters<typeof activeCardOwed>[0], translate: (message: string) => string): void {
  if (activeCardOwed(state)) throw new Error(translate(CARD_VOICE_OWED_MESSAGE));
}
