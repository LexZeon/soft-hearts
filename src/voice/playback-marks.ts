/** What the player reports of a playback: its events, measured marks and loudness. Moved out of EmotionalVoice.ts unchanged (2026-12-21) to keep that file from growing; it re-exports them. */
import type { TtsStreamEvent } from "../../shared/voice/tts";
import type { ReadyVowels } from "./face-timeline";

export type VoicePlaybackEvent = ({ id: string } & TtsStreamEvent)
  | { id: string; type: "error"; message: string };
/**
 * Measured facts in ms since the playback origin. "device": the output became
 * usable (tag -1, `waitMs` spent waiting for it). "scheduled": the first
 * source.start() of a tag, with its lead over the audio clock and the raw
 * reported latencies. "audible": the clock reached the tag's first sample.
 * "drained": the tag's scheduled PCM has all played.
 */
export interface VoicePlaybackMark {
  tag: number; kind: "device" | "scheduled" | "audible" | "drained"; atMs: number;
  waitMs?: number; leadMs?: number; baseLatencyMs?: number; outputLatencyMs?: number;
  /** "scheduled": currentTime minus getOutputTimestamp().contextTime, i.e. how far the reported output trails rendering. */
  clockLagMs?: number;
  /** "scheduled", I-150: how long this first sound was held for the wake tone on a cold output (absent when not held). */
  wakeHoldMs?: number;
}
/** `pcm`: the chunk itself (I-286: the vowel reader reads it before it sounds; never kept or sent anywhere). */
export interface VoicePlaybackLevels { tag: number; aheadMs: number; stepMs: number; levels: number[]; pcm?: Float32Array; sampleRate?: number; vowels?: ReadyVowels }
/** One loudness value per this many ms of sound, at any sample rate (960 samples at the cloud voices' 24 kHz). */
export const LEVEL_STEP_MS = 40;