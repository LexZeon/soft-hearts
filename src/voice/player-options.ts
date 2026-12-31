/** What the cloud voice player is given (src/voice/EmotionalVoice.ts StreamingVoicePlayer). Moved out of that file unchanged (2026-12-25, its size pin). */
import type { SharedAudioOutput, AudioOutputTimers } from "./audio-output";
import type { EmotionalVoicePlaybackState } from "./playback-state";
import type { VoicePlaybackLevels, VoicePlaybackMark } from "./playback-marks";

export interface StreamingVoiceOptions {
  onSpeaking(active: boolean): void;
  onState?(state: EmotionalVoicePlaybackState): void;
  onError?(message: string): void;
  /** Private context factory (tests and legacy callers); it is closed whenever the player is idle. */
  createContext?(): AudioContext;
  /** Shared warm output owned by VoiceOutput; the player only holds it while playing. */
  output?: SharedAudioOutput;
  now?(): number;
  timers?: AudioOutputTimers;
  onMark?(mark: VoicePlaybackMark): void;
  /** I-073 part 3: each scheduled chunk's loudness (RMS per 40 ms) and how far ahead of now it will be heard. */
  onLevels?(levels: VoicePlaybackLevels): void;
  /** 2026-12-21: the sound stopped by itself (its device failed: true) or goes on (false), `aheadMs` from now: her mouth's data stops and moves with it, as in a feed pause. */
  onInterrupted?(stopped: boolean, aheadMs: number | undefined): void;
}
