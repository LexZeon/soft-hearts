/**
 * System voice for a reply (R02): one utterance per segment, strictly one after another and never cancelled in between
 * (cancel-then-speak can leave Chromium "speaking" with no sound). The next segment may be prepared as soon as the current one
 * has started, so it is ready the moment it ends. Moved out of VoiceOutput.ts (2026-12-25, its size pin).
 *
 * A reply keeps the voice it started in: the caller's `launch` carries the connection the reply opened with, so choosing a paid
 * voice while the free one reads sends none of the remaining sentences to it (shared/voice/interrupt-policy.ts; c642-1).
 */
import type { AppSettings } from "../../shared/foundation/settings";
import { NEUTRAL_SPEECH_TONE, systemVoiceScale, type SpeechTone, type SystemVoiceScale } from "../../shared/voice/speech-mood-tone";
import { speakableText } from "../../shared/voice/speakable-text";
import { tonedVoice } from "./reply-tones";
import type { SystemVoiceConfig } from "./speech";
import type { PlaybackSession, ReplyPlayback, SegmentSpeechRequestContext } from "./voice-output-types";

export interface SystemReplyPort {
  launch(text: string, voice: SystemVoiceConfig, context: SegmentSpeechRequestContext, onStarted: () => void, scale: SystemVoiceScale): { session: PlaybackSession | null; finished: Promise<void> };
  disposed(): boolean;
  current(session: PlaybackSession): boolean;
  stop(): void;
  /** The tone this reply goes on in, when it changed after its first sentence (reply-tones.ts). */
  toneNow?(replyId: string): SpeechTone | undefined;
  /** A segment with nothing to say is shown now. */
  skipped(context: SegmentSpeechRequestContext): void;
}

export function openSystemReply(port: SystemReplyPort, voice: AppSettings["voice"], wait?: (ms: number) => Promise<void>): ReplyPlayback {
  let closed = false, stopped = false, finishing = false, tail: Promise<void> = Promise.resolve();
  let current: PlaybackSession | null = null;
  // R02: the reply's mood nudge on rate/pitch, frozen with its first segment (no per-sentence wobble).
  let scale: SystemVoiceScale | null = null, spoken: SystemVoiceConfig = voice, went: SpeechTone | undefined;
  return {
    append: (text, context, tone, pauseBeforeMs) => {
      if (closed || stopped || finishing || port.disposed()) return Promise.resolve(false);
      // F7 developer listening trial only (0 by default): a short silence before a later sentence of a slow reply.
      const gap = typeof pauseBeforeMs === 'number' && Number.isFinite(pauseBeforeMs) ? Math.min(1_000, Math.max(0, pauseBeforeMs)) : 0;
      if (!scale) {
        scale = systemVoiceScale(tone ?? NEUTRAL_SPEECH_TONE, voice.moodInfluence);
        spoken = tonedVoice(voice, scale);
      }
      return new Promise<boolean>((resolve, reject) => {
        tail = tail.then(async () => {
          if (stopped || finishing || port.disposed()) { resolve(false); return; }
          if (gap > 0) { await (wait ?? (ms => new Promise<void>(done => setTimeout(done, ms))))(gap); if (stopped || finishing || port.disposed()) { resolve(false); return; } }
          const now = port.toneNow?.(context.replyId);
          if (now && now !== went) { went = now; scale = systemVoiceScale(now, voice.moodInfluence); spoken = tonedVoice(voice, scale); }
          const launched = port.launch(text, spoken, context, () => resolve(true), scale!);
          current = launched.session;
          if (!current && !speakableText(text)) port.skipped(context); // I-165: nothing to say, shown now
          try { await launched.finished; } catch (error) { stopped = true; reject(error); return; }
          // Interrupted from outside (another playback, voice off, provider change): ask for nothing more.
          if (launched.session?.stopped) { stopped = true; resolve(false); } else resolve(true);
        });
      });
    },
    close: () => { closed = true; return tail; },
    cancel: () => { stopped = true; if (current && port.current(current)) port.stop(); },
    // The utterance being spoken ends by itself; queued sentences are never launched.
    finishCurrent: () => { finishing = true; },
  };
}
