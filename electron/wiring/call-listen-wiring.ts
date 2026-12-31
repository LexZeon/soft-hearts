/**
 * 语音输入's wiring, I-250 「打电话时更会听」 (docs/claude/2026-12-23-call-overhaul.md): gives CallOverHer its ports. When it may listen is
 * `mayListenOver`; nothing here decides. The words come from the local recognizer in its background lane (a finished clip stops it at once),
 * without the notes a finished clip leaves, and only the judge reads them.
 */
import { earlyWaitsFor } from './early-features-store-wiring';
import { earlyOn } from '../../shared/foundation/early-features';
import type { MediaOwner } from '../../shared/foundation/runtime-state';
import { takeUpMs } from '../../shared/behaviors/call-listen/take-up';
import type { CallFillerMood } from '../../shared/behaviors/voice-call/choose';
import type { VoiceCallLive } from '../../shared/voice/voice-call';
import type { ForegroundAsr, VoiceRoute } from '../senses';
import { CallOverHer, mayListenOver } from '../voice/voice-call/over-her';
import type { VoiceCallHost } from '../voice/voice-call/host';

export interface CallListenNeeds {
  voiceCall: Pick<VoiceCallHost, 'on' | 'controller' | 'talk' | 'heardOverHer'>;
  voiceRoute: Pick<VoiceRoute, 'engine' | 'transcribe'>;
  foregroundAsr: Pick<ForegroundAsr, 'runBackground'>;
  localReady(): boolean;
  /** The user locked the screen (RuntimeState.locked). */
  locked(): boolean;
  /** 只认你的声音: false when this voice is not the user's. */
  mine(wav: ArrayBuffer): Promise<boolean>;
  herVoice(): boolean;
  herText(): string;
  /** Her reading ends now, in every window (VoiceChatHost.quiet). */
  quiet(): void;
  /** VoiceChatHost.notYours. */
  notYours(owner: MediaOwner): void;
  mood(): CallFillerMood;
}

export interface CallListen { over: CallOverHer; live(): VoiceCallLive }

export function wireCallListen(o: CallListenNeeds): CallListen {
  const { voiceCall, voiceRoute } = o;
  const on = () => earlyOn('call-listen'), local = () => voiceRoute.engine === 'local' && o.localReady();
  earlyWaitsFor('call-listen', () => local() ? null : 'local-recognition');
  const over = new CallOverHer({
    now: () => Date.now(),
    allowed: (owner: MediaOwner) => mayListenOver({ on: on(), inCall: voiceCall.on && voiceCall.controller.owner === owner, localRecognition: local(), locked: o.locked() }),
    call: () => voiceCall.talk,
    herVoice: o.herVoice, herText: o.herText, notYours: o.notYours,
    hear: async (wav, signal, current) => await o.mine(wav) && current() ? o.foregroundAsr.runBackground(signal, current, active => voiceRoute.transcribe(wav, active)) : null,
    stop: (owner, by, numbers) => { voiceCall.heardOverHer(owner, by, true, { ...numbers, text: '' }); o.quiet(); }, // no words: the finished sentence brings them
  });
  const beat = () => { try { return takeUpMs(o.mood()); } catch { return takeUpMs(null); } };
  return { over, live: () => on() && local() ? { listen: { beatMs: beat() } } : {} };
}
