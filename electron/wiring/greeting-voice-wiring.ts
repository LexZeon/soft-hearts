// 声音's wiring: her card's own greeting gets her voice (2026-12-23, docs/claude/2026-12-23-greeting-cloud-voice.md). The companion window
// says which of her cards it showed the line of, and under which id of its own; the rules are electron/voice/greeting-voice.ts. Called
// from voice-wiring.ts's register (that file stays under the 40 KB limit). No module-level side effects.
import { earlyOn } from '../../shared/foundation/early-features';
import { characterTtsConfig, GREETING_VOICE_KNOBS } from '../../shared/voice';
import { greetingVoiceHost, type CompletedReplySpeech, type FishBudget } from '../voice';
import type { PartIpc } from './ipc-wiring';
import type { VoiceNeeds } from './voice-wiring';

export interface GreetingVoiceLinks {
  needs: Pick<VoiceNeeds, 'store' | 'pet' | 'characterCards' | 'companion'>; // no-pet-ok: the wiring's own name for the companion window
  completedReplySpeech: Pick<CompletedReplySpeech, 'busy'>;
  /** This month's Drama 3 spending and its limit. */
  fishBudget: Pick<FishBudget, 'admit'>;
  /** beginInitiativeSpeech: the start of a line she says on her own, beside whatever was begun before it. */
  begin(sender: number, replyId: string, live: () => boolean): void;
}

export function registerGreetingVoice(ipc: PartIpc, links: GreetingVoiceLinks): void {
  const { scopedHost } = ipc, { needs, completedReplySpeech, fishBudget, begin } = links;
  const voiceGreeting = greetingVoiceHost({
    companionWindow: () => needs.pet && !needs.pet.isDestroyed() ? needs.pet.webContents.id : null, // no-pet-ok: the companion window, under its existing name
    card: () => needs.characterCards.getActive(), voiceOn: () => needs.store.current.voice.enabled,
    provider: () => characterTtsConfig(needs.store.current, needs.characterCards.getActive()).provider,
    paidVoice: voice => GREETING_VOICE_KNOBS.paidVoices.includes(voice) || earlyOn('paid-short-lines'), withinLimit: () => fishBudget.admit(needs.store.current.tts?.fishMonthlyCapUsd), // money
    muted: () => !(needs.store.current.voice.volume > 0), conversation: () => needs.companion.conversationId,
    replying: () => completedReplySpeech.busy, settled: () => { needs.companion.currentScope(); }, begin,
  });
  scopedHost('voiceGreeting', (sender, id, cardId) => voiceGreeting(sender, id, cardId), false);
}
