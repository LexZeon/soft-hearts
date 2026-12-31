/**
 * A paid voice (百炼, Drama 3) at reading volume 0 (review c642-2): nobody hears it, so nothing is asked of it, as for her greeting and
 * the wake tone. The reading itself goes on: the sentence is made here in her instrument voice (free) and played through the same
 * player at volume 0, so the bubble still comes sentence by sentence at a speaking pace and her mouth still moves.
 *
 * Read per sentence, from the slider as it is now: pulled back up, the next sentence is the paid voice again and is heard; taken down
 * to 0 in the middle of a reply, the rest is neither paid nor heard. A change between two audible levels still waits for her next
 * reply (shared/voice/interrupt-policy.ts).
 */
import type { AppSettings } from "../../shared/foundation/settings";
import { isCloudTtsProvider, type TtsConfig } from "../../shared/voice/tts";
import { instrumentSpecOf, isInstrumentRequest } from "./instrument/reply-voice";
import type { PlaybackSession } from "./voice-output-types";

export interface MutedReadingPorts {
  getTtsConfig(): TtsConfig;
  getVoiceConfig(): AppSettings["voice"];
  api: { releaseSpeech?(id: string): Promise<void> };
}

/** Before each sentence of a playback: whether it is made here instead of asked of the paid voice. */
export function standInWhenMuted(session: PlaybackSession, ports: MutedReadingPorts): boolean {
  if (!isCloudTtsProvider(session.provider)) return false;
  const voice = ports.getVoiceConfig(), muted = voice.volume <= 0;
  if (muted !== !!session.muted) { session.muted = muted; session.player?.volumeNext?.(muted ? 0 : voice.volume); }
  // The paid sentence before this one has drained: the host is told now, since the reading will end on a sentence it never heard of.
  if (muted && session.requestId && !isInstrumentRequest(session.requestId)) void ports.api.releaseSpeech?.(session.requestId)?.catch(() => {});
  if (muted) session.standIn ??= instrumentSpecOf(ports.getTtsConfig(), voice.instrumentStyle);
  return muted;
}
