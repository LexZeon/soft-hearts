// Moved out of VoiceOutput.ts as it was (2026-12-08, I-286 step 3, to keep that file under its size pin): how a text is cut for the cloud voice,
// and the identity of a playback (a change of it stops the reading, VoiceOutput.continue).
import type { TtsConfig } from "../../shared/voice/tts";

function safeEnd(text: string, end: number): number {
  const last = text.charCodeAt(end - 1), next = text.charCodeAt(end);
  return end < text.length && last >= 0xd800 && last <= 0xdbff && next >= 0xdc00 && next <= 0xdfff ? end - 1 : end;
}

/** Product limits: at most 6,000 UTF-16 units, sent in sentence-aware 2,000-unit requests. */
export function splitSpeechText(text: string): string[] {
  const trimmed = text.trim();
  let remaining = trimmed.slice(0, safeEnd(trimmed, 6000));
  const segments: string[] = [];
  while (remaining.length) {
    let end = safeEnd(remaining, Math.min(remaining.length, 2000));
    if (end < remaining.length) {
      for (const match of remaining.slice(0, end).matchAll(/[。！？!?；;.\n]["'”’）)\]】」』]*[ \t]*/g)) {
        const boundary = match.index + match[0].length;
        if (boundary >= 1000) end = boundary;
      }
    }
    const part = remaining.slice(0, end);
    if (part.trim()) segments.push(part);
    remaining = remaining.slice(end);
  }
  return segments;
}

export function identity(config: TtsConfig): string {
  if (config.provider === "system") return "system";
  // I-288 batch 2: her instrument voice is its instrument and pitch (a preview stops when either changes; the plan always carries both).
  if (config.provider === "instrument") return JSON.stringify([config.provider, config.voicePlan?.instrument ?? "square", config.voicePlan?.instrumentPitch ?? 0]);
  // I-070: a Drama 3 playback is its own voice: changing its fixed voice or rate mid-reply stops it like any other change.
  if (config.provider === "fish") return JSON.stringify([config.provider, config.fishVoiceId ?? "", config.rate]);
  return JSON.stringify([
    config.provider, config.apiHost, config.region, config.model, config.voice,
    config.instruction, config.emotion, config.rate,
  ]);
}

/** What a playback's diagnostics name as its voice: the system voiceURI, the Drama 3 or Bailian voice, or (I-288) the instrument's name. Never words. */
export function playbackVoiceId(config: TtsConfig, voiceURI: string): string {
  if (config.provider === "system") return voiceURI || "default";
  if (config.provider === "instrument") return config.voicePlan?.instrument ?? "square";
  return config.provider === "fish" ? config.fishVoiceId || "drama-3" : config.voice;
}
