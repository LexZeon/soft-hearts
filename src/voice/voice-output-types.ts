/**
 * The voice output's shapes (src/voice/VoiceOutput.ts): its host API, options, the system and cloud players it drives, and one
 * playback's state. Moved out of VoiceOutput.ts unchanged (2026-12-08, I286-S4 review) to keep that file under its size cap; the public
 * ones are re-exported from there, so imports elsewhere did not change.
 */
import type { AppSettings } from "../../shared/foundation/settings";
import type { SpeechRequestContext, TtsConfig } from "../../shared/voice/tts";
import type { SpeechDiagnosticRecord } from "../../shared/voice/speech-diagnostics";
import type { SpeechTone } from "../../shared/voice/speech-mood-tone";
import type { ReplyToneEvent } from "./reply-tones";
import type { ShadowRequest } from "../../shared/voice/system-shadow";
import type { EmotionalVoicePlaybackState, VoicePlaybackEvent, VoicePlaybackLevels, VoicePlaybackMark } from "./EmotionalVoice";
import type { AudioOutputTimers, SharedAudioOutput } from "./audio-output";
import type { SpeechOutputHooks, SystemVoiceConfig } from "./speech";
import type { SpeechTimeline } from "./speech-diagnostics";
import type { SpeechFaceCue } from "./speech-face/cues";
import type { ReadyVowels } from "./face-timeline";
import type { InstrumentVoiceSpec } from "./instrument/reply-voice";

/** The shared contract is extended by the host wiring owner. */
export type SegmentSpeechRequestContext = SpeechRequestContext & { segmentIndex?: number };
export type VoiceOutputEvent = (VoicePlaybackEvent & { cancelled?: boolean }) | ReplyToneEvent;
/** Lifecycle facts only; PCM scheduling is not proof of physical audibility. */
export type VoiceOutputPlaybackState = EmotionalVoicePlaybackState & {
  provider?: TtsConfig["provider"];
  generation?: number;
  playbackId?: string;
  replyId?: string;
  segmentIndex?: number;
};
export interface VoiceOutputApi {
  synthesizeSpeech(id: string, text: string, context?: SegmentSpeechRequestContext): Promise<void>;
  cancelSpeech(id: string): Promise<void>;
  /** Natural playback drain; optional for existing adapters. */
  releaseSpeech?(id: string): Promise<void>;
  /** Both hooks are required together for host-owned preplayback coverage. */
  beginSpeechPlaybackActivity?(playbackId: string): Promise<string | null>;
  endSpeechPlaybackActivity?(playbackId: string, lease: string): Promise<void>;
  onSpeechEvent(callback: (event: VoiceOutputEvent) => void): () => void;
  /** R02 dev diagnostics: one finished timing record (no text); the host writes it only in developer mode. */
  recordSpeechDiagnostic?(record: SpeechDiagnosticRecord, replyId?: string): Promise<void>;
  /** I-286 step 4: the system voice's shadow (src/voice/system-shadow/); absent: her mouth keeps the beat. */
  systemVoiceShadow?(request: ShadowRequest): Promise<unknown>;
}
export interface SystemVoice {
  voices(): SpeechSynthesisVoice[];
  speak(text: string, config: SystemVoiceConfig): void | Promise<void>;
  stop(): void;
  dispose?(): void;
  /** B06 feed pause; optional for small adapters. `release`: give the engine up (a system-voice cue needs it). */
  pause?(release?: boolean): void;
  resume?(): void;
}
export interface StreamVoice {
  readonly finished: Promise<void>;
  begin(id: string, volume?: number, origin?: number): Promise<void>;
  accept(event: VoicePlaybackEvent, tag?: number): Promise<void>;
  /** I-288 batch 2: sound the window made itself (her instrument voice), at its own sample rate. */
  acceptSamples?(id: string, samples: Float32Array, sampleRate: number, tag?: number, firstAudioMs?: number, vowels?: ReadyVowels): Promise<void>;
  /** Seconds of sound it already has past now (instrument/say-sentence.ts makes no more when that is long). */
  readonly queuedSeconds?: number;
  /** The reading volume crossed zero mid-reply (./muted-reading.ts). */
  volumeNext?(volume: number): void;
  stop(): void;
  dispose(): void;
  /** Both return when (ms from now) the cut is heard, if known (face-timeline/ re-times her mouth's data by it). */
  pause?(): number | void;
  resume?(): number | void | null; // null: her device is away; it goes on by itself (onInterrupted)
}
export interface StreamCallbacks {
  onSpeaking(active: boolean): void;
  onState(state: EmotionalVoicePlaybackState): void;
  onError(message: string): void;
  /** The owner's warm output; a custom player may ignore it. */
  output?: SharedAudioOutput;
  onMark?(mark: VoicePlaybackMark): void;
  onLevels?(levels: VoicePlaybackLevels): void;
  /** 2026-12-21: the sound stopped by itself (true) or goes on (false), `aheadMs` from now. */
  onInterrupted?(stopped: boolean, aheadMs: number | undefined): void;
}
export interface VoiceOutputOptions {
  getTtsConfig(): TtsConfig;
  getVoiceConfig(): AppSettings["voice"];
  api: VoiceOutputApi;
  onSpeaking(active: boolean): void;
  onState?(state: VoiceOutputPlaybackState): void;
  onError(message: string): void;
  /**
   * I-073 part 3: what she is saying right now, for her face (src/voice/speech-face/cues.ts): a segment became audible (its
   * text), the loudness of scheduled cloud audio, or a stop. Previews never; text, no audio.
   */
  onSpeechFace?(cue: SpeechFaceCue): void;
  /**
   * I-165: a reply sentence (the host's segment index) became audible, finished playing, or has nothing to say (a stage direction the
   * voice skips): her bubble shows it then (src/voice/bubble-follow-view.ts). Reply segments only; never a preview.
   */
  onSegmentHeard?(fact: { replyId: string; segmentIndex: number; phase: 'start' | 'end' | 'skip' }): void;
  /** 2026-12-21: a reply read whole (no segment index) became audible. Never a preview. */
  onWholeHeard?(replyId: string): void;
  /** 2026-12-01: adds the device watch's numbers to a finished record (src/voice/device-slow.ts); never throws into playback. */
  annotate?(record: SpeechDiagnosticRecord, replyId?: string): SpeechDiagnosticRecord;
  /** Small adapters allow lifecycle tests without a browser or audio device. */
  createSystem?(onSpeaking: (active: boolean) => void, hooks?: SpeechOutputHooks): SystemVoice;
  createPlayer?(callbacks: StreamCallbacks): StreamVoice;
  createId?(): string;
  /** Shared cloud audio output; VoiceOutput owns (and disposes) one when absent. */
  audio?: SharedAudioOutput;
  now?(): number;
  /** F7 developer listening trial: the silence before a later system-voice sentence (tests pass their own clock). */
  wait?(ms: number): Promise<void>;
  /** The face data's release timer (face-timeline/); tests pass their own. */
  timers?: AudioOutputTimers;
}

export interface PlaybackSession {
  generation: number;
  /** Speech request start on the `now()` clock; the origin of measured playback times. */
  startedAt: number;
  provider: TtsConfig["provider"];
  identity: string;
  preview: boolean;
  context?: SegmentSpeechRequestContext;
  playbackId: string;
  activityLease: string | null;
  activityEnd: ((playbackId: string, lease: string) => Promise<void>) | null;
  activityRelease: Promise<void> | null;
  player: StreamVoice | null;
  segments: string[];
  segment: number;
  requestId: string | null;
  request: Promise<void>;
  requestHasAudio: boolean;
  queue: Promise<void>;
  networkDone: boolean;
  finishing: boolean;
  totalBytes: number;
  firstAudioMs?: number;
  systemInitializing: boolean;
  systemStarted: boolean;
  systemHasCompletion: boolean;
  systemEnded: boolean;
  /** R02 per-stage timing: one timeline per reply segment (reply sessions) or one for the whole playback. */
  timelines: SpeechTimeline[];
  /** Bailian voice ID or system voiceURI, for diagnostics only. */
  voiceId: string;
  /** Set by stop(): the owner interrupted this playback (not a natural end or a failure). */
  stopped?: boolean;
  /** System voice: called once when the engine reports the utterance started. */
  onStarted?(): void;
  resolve(): void;
  reject(error: Error): void;
  finished: Promise<void>;
  /** Present for a reply-level cloud playback whose approved segments arrive one by one. */
  reply?: ReplyState;
  /** B06: a cloud request that came due during a feed pause; it is sent on resume. */
  requestDeferred?: boolean;
  /**
   * Reply segments whose audio all played out before their synthesis said "done": when it
   * was the segment's last audio, that drain is its end (X-088). Cleared by later audio.
   */
  drainedEarly?: Map<number, number>;
  /** I-288 batch 2: her instrument voice (made in this window a sentence at a time; src/voice/instrument/reply-voice.ts), frozen when it opens. */
  instrument?: InstrumentVoiceSpec;
  /** A paid voice at reading volume 0 (./muted-reading.ts): what paces the sentence instead, and whether the player is at 0 now. */
  standIn?: InstrumentVoiceSpec;
  muted?: boolean;
}

export interface ReplyGate { resolve(live: boolean): void; reject(error: Error): void; network: boolean; heard: boolean; settled: boolean }
export interface ReplyState {
  voice: AppSettings["voice"];
  contexts: SegmentSpeechRequestContext[];
  opened: boolean;
  closed: boolean;
  /** Every appended segment has finished its synthesis and more may follow. */
  waiting: boolean;
  gates: ReplyGate[];
  /** finishCurrent(): the segment being heard then; playback ends when it ends. */
  cutAt?: number;
}

/** A whole reply on one continuous cloud player (R02). */
export interface ReplyPlayback {
  /**
   * Queue one host-approved segment. Resolves when the next segment may be
   * prepared: this one's synthesis has finished and it has started playing.
   * That bounds paid pre-synthesis to at most one segment ahead of the audio.
   * Resolves false when the playback was stopped first (cancel, voice or
   * provider change): the caller must not ask for more segments.
   */
  append(text: string, context: SegmentSpeechRequestContext, tone?: SpeechTone, pauseBeforeMs?: number): Promise<boolean>;
  /** No more segments. Resolves after every queued sample has played. */
  close(): Promise<void>;
  /** Stop this reply only if it is still the current playback. */
  cancel(): void;
  /**
   * The user turned the microphone on mid-reading: the segment being heard
   * plays to its end and nothing after it; with nothing audible yet it stops now. Appends then resolve false.
   */
  finishCurrent(): void;
}
