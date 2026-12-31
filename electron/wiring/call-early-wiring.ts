/**
 * 语音输入's wiring, I-257 「停顿时先想、说完才出声」 (docs/claude/2026-12-22-i257-early-think.md): gives CallEarlyThink its ports. When it may think is
 * `mayThinkEarly` (electron/voice/voice-call/early-think.ts); nothing here decides. The words come from the local recognizer in its background lane
 * (a real clip stops it at once), without the notes a real clip leaves (times, the day's read, "在听但不出字").
 */
import { DEFAULT_SETTINGS } from '../../shared/settings';
import type { MediaOwner, RuntimeState } from '../../shared/foundation/runtime-state';
import type { ForegroundAsr, VoiceRoute } from '../senses';
import { CallEarlyThink, mayThinkEarly, type EarlyJournalRow } from '../voice/voice-call/early-think';
import { earlyWaitsFor } from './early-features-store-wiring';
import type { VoiceChatHost } from './voice-wiring';
import type { SensesNeeds } from './senses-wiring';

export { fromOpenCapture } from '../voice/voice-call/early-think';
export interface CallEarlyNeeds {
  needs: Pick<SensesNeeds, 'store' | 'pending' | 'voiceCall' | 'claudeChat'>;
  media(): RuntimeState;
  voiceHost(): Pick<VoiceChatHost, 'idle' | 'think'>;
  voiceRoute: Pick<VoiceRoute, 'engine' | 'transcribe' | 'toneOf'>;
  foregroundAsr: Pick<ForegroundAsr, 'runBackground'>;
  localReady(): boolean;
  /** 只认你的声音: false when this clip may not be heard early. */
  mine(wav: ArrayBuffer): Promise<boolean>;
  /** Someone else is at the computer. */
  visitor(): boolean;
  /** You are talking to someone else on stage: these words are not for the first one. */
  toOther(): boolean;
  journal(row: EarlyJournalRow): void;
}

export function wireCallEarly(o: CallEarlyNeeds): CallEarlyThink {
  const { needs, voiceRoute } = o, { voiceCall } = needs;
  const localRecognition = () => voiceRoute.engine === 'local' && o.localReady();
  earlyWaitsFor('call-early-think', () => localRecognition() ? null : 'local-recognition'); // I-307
  return new CallEarlyThink({
    now: () => Date.now(),
    allowed: owner => {
      const shared = o.media();
      return mayThinkEarly({ on: (needs.store?.current ?? DEFAULT_SETTINGS).callEarlyThink === true, inCall: voiceCall.on && voiceCall.controller.owner === owner,
        localRecognition: localRecognition(), pictures: shared.screenSharing || shared.cameraSharing, visitor: o.visitor(), toOther: o.toOther(), cutToTell: voiceCall.interruption.waiting, locked: shared.locked === true });
    },
    call: () => voiceCall.view().since,
    capture: (owner: MediaOwner) => [...needs.pending.values()].some(task => task.kind === 'chat') ? null : o.voiceHost().idle(owner),
    hear: async (_owner, wav, signal, current) => {
      if (!await o.mine(wav) || !current()) return null;
      const text = await o.foregroundAsr.runBackground(signal, current, active => voiceRoute.transcribe(wav, active));
      return { text, tone: voiceRoute.toneOf(wav) };
    },
    think: (id, words) => o.voiceHost().think(id, words),
    drop: id => { needs.claudeChat.dropThought?.(id); },
    journal: o.journal,
  });
}
