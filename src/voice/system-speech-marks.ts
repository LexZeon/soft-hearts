// R02: the system engine's facts on the playing utterance's timeline (timestamps and codes only). Moved out of VoiceOutput.ts as it was
// (2026-12-08, I-286 step 4, to make room for the shadow's two lines there).
import type { SystemSpeechEvent } from "./speech";
import type { SpeechTimeline } from "./speech-diagnostics";

export function markSystemEvent(timeline: SpeechTimeline, event: SystemSpeechEvent): void {
  if (event.type === "queued") timeline.mark("request", event.at);
  else if (event.type === "start") timeline.mark("playbackStart", event.at);
  else if (event.type === "first-boundary") timeline.mark("firstBoundary", event.at);
  else if (event.type === "end") timeline.mark("ended", event.at);
  else if (event.type === "quick-end") timeline.quickEnd = true;
  else if (event.type === "stall") timeline.stalls++;
  else if (event.type === "pause-fallback") timeline.pauseFallbacks++;
  else if (event.type === "error") timeline.errorCode = event.code;
}
