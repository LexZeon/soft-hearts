// Taking a model's bound Drama 3 voice off (2026-12-22; docs/claude/2026-12-20-deepseek-c604-fixes.md left it open): the card names no voice id, the
// binding does (shared/voice/bound-voice-in-use.ts), and no box can say "drop it". This empties the id on the ONE binding that supplies the voice and
// touches nothing else; the receipt puts exactly that id back. Pure: the window saves what comes out (src/voice/bound-voice-unbind.ts).
import type { TtsConfig, TtsProvider, TtsStyleBinding } from '../foundation/tts-config';
import { boundVoiceInUse } from './bound-voice-in-use';
import { characterTtsConfig, type VoiceSettings, type VoiceSubject } from './character-voice-resolver';
import { resolveStyleBinding } from './tts';

/** What was taken off, enough to put it back: whose binding, on which model, and the id it held. */
export interface UnboundReceipt { characterId: string; bindingModel: string; voiceId: string;
  /** Her other models whose binding already marked this id as taken off (an earlier removal): 「撤回」 leaves those alone. */
  earlier?: string[] }
export interface UnbindPlan {
  /** The settings' `tts` with that one id empty. */
  tts: TtsConfig;
  receipt: UnboundReceipt;
  /** Who reads her once it is saved. */
  after: TtsProvider;
  /** The voice is held by her binding on another model (this one has none): dropping it drops it there too. */
  borrowed: boolean;
}

/** The settings' tts with this one binding changed, the others as they are. */
const ttsWith = (tts: TtsConfig, binding: TtsStyleBinding, change: (item: TtsStyleBinding) => TtsStyleBinding): TtsConfig =>
  ({ ...tts, styleBindings: (tts.styleBindings ?? []).map(item => item === binding ? change(item) : item) });

/** A save that puts a taken-off id back (「撤回」): it restores what was, it is no new choice for her card (shared/voice/character-voice-settle.ts). */
export function takesBack(before: TtsStyleBinding | undefined, after: TtsStyleBinding | undefined): boolean {
  return !!before?.fishVoiceRemoved && before.fishVoiceId === '' && after?.fishVoiceId === before.fishVoiceRemoved && after.fishVoiceRemoved === undefined;
}

/** Null when no bound voice reads her: there is nothing to take off. */
export function planUnbind(settings: VoiceSettings, card: VoiceSubject | null | undefined, modelPath: string = settings.model?.path ?? ''): UnbindPlan | null {
  const tts = settings.tts;
  if (!tts || !card?.id || !boundVoiceInUse(settings, card, modelPath)) return null;
  const binding = resolveStyleBinding(tts, card.id, modelPath);
  if (!binding?.fishVoiceId) return null;
  const next = ttsWith(tts, binding, item => ({ ...item, fishVoiceId: '', fishVoiceRemoved: binding.fishVoiceId }));
  // Taken off only while the id is still empty: one typed back keeps the mark (the new save is told from a 「撤回」 by dropping it), and counts no more.
  const earlier = (tts.styleBindings ?? []).filter(item => item.characterId === card.id && item.fishVoiceId === '' && item.fishVoiceRemoved === binding.fishVoiceId).map(item => item.modelPath);
  return { tts: next, receipt: { characterId: card.id, bindingModel: binding.modelPath, voiceId: binding.fishVoiceId, ...(earlier.length ? { earlier } : {}) },
    after: characterTtsConfig({ ...settings, tts: next }, card, modelPath).provider, borrowed: binding.modelPath !== modelPath };
}

/** The settings' `tts` with the id back on its binding; null when that binding is gone or holds another id by now (a later choice is never overwritten). */
export function restoreUnbound(tts: TtsConfig | undefined, receipt: UnboundReceipt): TtsConfig | null {
  const taken = (item: TtsStyleBinding) => item.characterId === receipt.characterId && item.fishVoiceId === '' && item.fishVoiceRemoved === receipt.voiceId;
  const binding = tts?.styleBindings?.find(item => item.characterId === receipt.characterId && item.modelPath === receipt.bindingModel);
  if (!tts || !binding || !taken(binding)) return null;
  // A save on a model that borrowed the voice copied the empty id and its mark to that model: left empty it would hide the voice put back.
  return { ...tts, styleBindings: tts.styleBindings!.map(item => {
    if (!taken(item) || receipt.earlier?.includes(item.modelPath)) return item;
    const { fishVoiceRemoved: _removed, ...rest } = item;
    return { ...rest, fishVoiceId: receipt.voiceId };
  }) };
}
