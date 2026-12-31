// I-098 speak-only (electron/brain/speak-only/rules.ts): the things electron/main.ts hands over. Off (the stable channel, SPEAK_ONLY_STABLE)
// both are empty, so the conversation process keeps its default system prompt and the companion asks no judge.
import { claudeSessionSystemPrompt } from '../claude-session-prompt';
import { SPEAK_ONLY_STABLE } from './rules';
import { HEARS_SETTINGS_TEXT } from '../she-hears/words';
import type { SpeakOnlyAsk, SpeakOnlyEmojiPort, SpeakOnlyHerDayPort, SpeakOnlyJudgeOptions, SpeakOnlyWaitPort } from './judge-host';
import { playfulWarmStep } from './playful';
import { speakOnlyRoute, type SpeakOnlyWarmPort } from './route';

/**
 * PersistentClaudeChat's options: on, the fixed system prompt without the settings catalog (D); off, nothing (its default). `hears`
 * (I-316, off by default): one more paragraph at its end, so she may mark a wish to change something.
 */
export function speakOnlySessionOptions(on: boolean = SPEAK_ONLY_STABLE, hears = false): { systemPrompt?: string } {
  return on ? { systemPrompt: claudeSessionSystemPrompt({ settingsCatalog: false }) + (hears ? '\n' + HEARS_SETTINGS_TEXT : '') } : {};
}

/** CompanionService.setSpeakOnly's argument: on, the judge with this call; off, null. */
export function speakOnlyJudgeOptions(ask: SpeakOnlyAsk, on: boolean = SPEAK_ONLY_STABLE, emoji?: SpeakOnlyEmojiPort | null, playful?: SpeakOnlyAsk | null, herDay?: SpeakOnlyHerDayPort | null, wait?: SpeakOnlyWaitPort | null): SpeakOnlyJudgeOptions | null {
  return on ? { ask, ...(emoji ? { emoji } : {}), ...(emoji && playful ? { playful } : {}), ...(herDay ? { herDay } : {}), ...(wait ? { wait } : {}) } : null;
}

/**
 * The app's judge (electron/main.ts): the second step on the reactions' warm haiku when it is there, else the one-off call
 * (electron/initiative/inner-loop/model.ts quickLineWithClaude). Off: null.
 */
export function speakOnlyAppJudge(on: boolean, oneShot: (prompt: string, systemPrompt: string, signal: AbortSignal) => Promise<string>,
  warm: () => SpeakOnlyWarmPort | null, emoji?: SpeakOnlyEmojiPort | null, herDay?: SpeakOnlyHerDayPort | null, wait?: SpeakOnlyWaitPort | null): SpeakOnlyJudgeOptions | null {
  // I-266: the same two ways, its own words; I-287 step 1g: her day's optional field; I-304: her wait's
  return speakOnlyJudgeOptions(speakOnlyRoute({ oneShot, warm }), on, emoji, speakOnlyRoute({ oneShot, warm }, playfulWarmStep), herDay, wait);
}
