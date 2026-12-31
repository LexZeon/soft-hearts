// I-306 voice (docs/claude/2026-12-22-mood-voice.md): a reply read whole (her own lines, a greeting, a reply read late) carries the tone
// the host froze for it, as a reply read sentence by sentence does. The host sends it once, ahead of the reading (desk:speech 'tone');
// a neutral one only drops what was kept for that id, so a reading at her usual is what it was.
import type { SystemVoiceConfig } from "./speech";
import { captureSystemPreview } from "./voice-language";
import { validSpeechTone, type SpeechTone, type SystemVoiceScale } from "../../shared/voice/speech-mood-tone";

export type ReplyToneEvent = { id: string; type: "tone"; tone: SpeechTone; now?: boolean };
const KEPT = 32;

/**
 * The system voice this reply is spoken in: the user's, with the reply's nudge, and her own voice, pace and reading map as they are now.
 * Made once, for a reply's first sentence: a voice edited while she reads applies from her next reply (c642 8).
 */
export function tonedVoice(voice: SystemVoiceConfig, scale: SystemVoiceScale): SystemVoiceConfig {
  return { ...voice, systemPreview: voice.systemPreview ?? captureSystemPreview(), rate: Math.max(0.1, Math.min(10, voice.rate * scale.rate)), ...(scale.pitch === 1 ? {} : { pitch: scale.pitch }) };
}

export class ReplyTones {
  private readonly tones = new Map<string, SpeechTone>();
  /** I-312: the reply whose tone changed while it was read (the user turned out to be low): the sentences not made yet take this one. */
  private changed: { readonly id: string; readonly tone: SpeechTone } | null = null;

  /** True when the event was a tone (nothing else is to be done with it). */
  take(event: { type: string; id: string }): event is ReplyToneEvent {
    if (event.type !== "tone") return false;
    const tone = validSpeechTone((event as ReplyToneEvent).tone);
    this.tones.delete(event.id);
    if (tone && (event as ReplyToneEvent).now === true) this.changed = { id: event.id, tone };
    else if (this.changed?.id === event.id) this.changed = null;
    if (tone && (tone.rate || tone.pitch || tone.say)) this.tones.set(event.id, tone);
    if (this.tones.size > KEPT) this.tones.delete(this.tones.keys().next().value!);
    return true;
  }

  /** A reply being read, its first sentence said: the tone it goes on in, or undefined for the one it began in. */
  from(replyId: string | undefined): SpeechTone | undefined { return replyId !== undefined && this.changed?.id === replyId ? this.changed.tone : undefined; }
  of(replyId: string | undefined): SpeechTone | undefined { return replyId === undefined ? undefined : this.tones.get(replyId); }
}
