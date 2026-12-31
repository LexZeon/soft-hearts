// I-316 她自己听懂你想改哪项设置 (electron/brain/she-hears/README.md), wired: the switch (the register's 'hears-settings' row, read once when
// her chat is built, since the paragraph stands in the fixed prompt of her process) and the small call that reads the user's own words.
// It belongs to speak-only (I-098): without it the whole catalog stands in her fixed prompt already. No module-level side effects.
import { earlyOn } from '../../shared/foundation/early-features';
import type { HearsPort } from '../brain/chat-settings';
import type { CompanionService } from '../brain/companion';
import { graverNow } from '../brain/she-hears/gives-way';
import { speakOnlySessionOptions } from '../brain/speak-only/wiring';
import { quickLineWithClaude } from '../initiative';
import type { BrainNeeds } from './brain-wiring';
import { stageNow } from './soft-link-wiring';
import { stageIds } from './brain-stage-chat-wiring';
import { callFillers, fishMonth, voiceBeingRead } from './voice-wiring';
import { CALL_FILLER_IDS, type TtsConfig } from '../../shared/voice';

export const hearsSettings = (speakOnly: boolean): boolean => speakOnly && earlyOn('hears-settings');

/** Her chat process's fixed prompt (speak-only/wiring.ts), with I-316's paragraph while the switch is on. */
export const chatSessionOptions = (speakOnly: boolean) => speakOnlySessionOptions(speakOnly, hearsSettings(speakOnly));

/** What 大脑's setting cards read (electron/brain/chat-settings.ts): the settings, the cards, where she stands, the small call, and whether something graver is on. */
export const chatSettingPorts = (speakOnly: boolean, needs: Pick<BrainNeeds, 'store' | 'characterCards' | 'safety'>, companion: () => CompanionService | undefined) => ({
  hears: hearsPort(speakOnly), settings: () => needs.store.current, cards: () => needs.characterCards.publicState(), stage: () => ({ ...stageNow(), ids: stageIds() }), budget: () => fishMonth?.() ?? null, reading: () => voiceBeingRead?.() ?? null,
  clips: (characterId: string, voice: TtsConfig) => callFillers ? { ...callFillers.status(characterId, voice), all: CALL_FILLER_IDS.length } : null,
  graver: () => graverNow({ safety: () => needs.safety, worry: () => companion()?.mood.worry, characterId: () => companion()!.currentScope().characterId }),
  stillRead: () => needs.safety?.stillRead() ?? null,
});

export function hearsPort(speakOnly: boolean): HearsPort {
  const on = hearsSettings(speakOnly);
  return { on: () => on, ask: async (prompt, system, signal) => (await quickLineWithClaude(prompt, system, signal)).text };
}
