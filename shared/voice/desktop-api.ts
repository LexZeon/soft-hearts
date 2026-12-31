// 声音 (voice): this part's slice of the window↔host API. DesktopAPI (shared/contracts.ts) extends every part's slice.
// A new window↔host call of this part goes here, and electron/safety/preload.ts gets the matching typed entry; never a generic invoke.
// The members came over verbatim from shared/contracts.ts in their old order (docs/claude/2026-11-16-contracts-split.md).
import type { CueKind, FeedCueClip } from '../initiative';
import type {
  ApprovedReplySpeechSegment, AudioReadingAck, AudioReadingIntent, AudioReadingView, SpeechDiagnosticRecord, SpeechRequestContext, SpeechWireEvent,
  VoiceCaptureBinding, VoiceConversationEvent, VoiceInputSignal, VoicePcmReceipt, VoicePcmSubmission,
} from '../voice';
import type { AudioReadingRefusal } from '../foundation/runtime-state';

export interface VoiceDesktopAPI {
  synthesizeSpeech(id: string, text: string, context?: SpeechRequestContext): Promise<void>;
  beginSpeechPlaybackActivity(playbackId: string): Promise<string | null>;
  endSpeechPlaybackActivity(playbackId: string, lease: string): Promise<void>;
  prepareCharacterSpeechPreview(): Promise<SpeechRequestContext>;
  cancelSpeech(id: string): Promise<void>;
  /** Her card's own greeting, shown under this window's own id: give it her voice (electron/voice/greeting-voice.ts). False: leave it unread. Companion window only. */
  voiceGreeting(replyId: string, cardId: string): Promise<boolean>;
  releaseSpeech(id: string): Promise<void>;
  /** R02 dev diagnostics: one timing record (no text); written only in developer mode. */
  /** `replyId` (2026-12-21): the reply this sentence belongs to, so its reading is settled once; never written to a file. */
  recordSpeechDiagnostic(record: SpeechDiagnosticRecord, replyId?: string): Promise<void>;
  /** B06 feeding cue ("啊"/"嗯") in the character's Bailian voice; null when unavailable. Fixed host text, never a reply. */
  synthesizeFeedCue(kind: CueKind): Promise<FeedCueClip | null>;
  /**
   * I-286 step 4 (electron/voice/system-shadow/): `request`'s words said again silently in the same local system voice, as vowel frames and
   * word starts (numbers only; the sound stays in the host); null when there is none. Either window. Checked: shared/voice/system-shadow/.
   */
  systemVoiceShadow(request: import('./system-shadow').ShadowRequest): Promise<import('./system-shadow').ShadowResult | null>;
  /** I-286 step 4: start the shadow's engine ahead of a reply in the system voice; nothing else. Either window. */
  prepareSystemVoiceShadow(): Promise<void>;
  /** Dev-only 保存她念出来的声音 (controls only; the host answers { available: false } on a stable or packaged build, and null where it is not registered). */
  voiceKeep?(request: import('./voice-keep').VoiceKeepRequest): Promise<import('./voice-keep').VoiceKeepView | null>;
  nextReplySpeechSegment(replyId: string, completedIndex?: number): Promise<ApprovedReplySpeechSegment | null>;
  acknowledgeReplySpeechReady(replyId: string): Promise<boolean>;
  cancelReplySpeech(replyId: string, by?: import('./journal-entries').ReadingCancelBy | null): Promise<void>;
  /**
   * I-165: the window reading reply `replyId` aloud says its sentence `segmentIndex` became audible ('start'), finished ('end') or had
   * nothing to say ('skip'), or that the reading is over ('over', any index); 'slow' (index -1, 2026-12-01): the audio device did not run in time for her first sentence, her words stop waiting for it. 'held' and 'start' with index -1 (2026-12-21): the window has a reply it reads whole, and it became audible. Full-screen Unbound's bubble shows each sentence then.
   */
  // I-304: 'shown' (index -1): this window painted the last character of the finished reply; it says nothing about her voice.
  noteReplySpeechHeard(replyId: string, segmentIndex: number, phase: 'start' | 'end' | 'skip' | 'over' | 'slow' | 'held' | 'shown'): Promise<void>;
  onReplySpeechSegment(callback: (segment: ApprovedReplySpeechSegment) => void): () => void;
  onReplySpeechCancelled(callback: (replyId: string) => void): () => void;
  /** 2026-12-21: a finished reply was not read and nobody decided against it: read it now, once (electron/voice/reading-ledger.ts). */
  onReplyReadLate(callback: (replyId: string) => void): () => void;
  onSpeechEvent(callback: (event: SpeechWireEvent) => void): () => void;
  openTtsConsole(): Promise<void>;
  openTtsGuide(): Promise<void>;
  /** I-070 Drama 3 (electron/voice/fish-voice-host.ts): this month's spending, numbers only. Both windows. */
  getTtsBudget(): Promise<import('../voice').FishBudgetView>;
  onTtsBudget(callback: (view: import('../voice').FishBudgetView) => void): () => void;
  /** Opens fish.audio's API key page or its API billing page (two fixed addresses). Control window only. */
  openFishApiKeys(): Promise<void>;
  openFishBilling(): Promise<void>;
  openVoiceCapture(): Promise<VoiceCaptureBinding>;
  submitVoicePcm(value: VoicePcmSubmission): Promise<VoicePcmReceipt>;
  signalVoiceCapture(captureSessionId: string, signal: VoiceInputSignal): Promise<boolean>;
  onVoiceConversation(callback: (event: VoiceConversationEvent) => void): () => void;
  /** 'sentence': finish the sentence being read, read nothing more of that reply (the microphone was turned on). */
  onVoiceReadingStop(callback: (mode?: 'sentence') => void): () => void;
  /** I-091 像打语音电话一样和她聊天 (shared/voice/voice-call.ts): the call state, starting (this window's own button) and hanging up. */
  getVoiceCall(): Promise<import('../voice').VoiceCallView>;
  setVoiceCall(on: boolean | 'connecting'): Promise<import('../voice').VoiceCallView>;
  onVoiceCall(callback: (view: import('../voice').VoiceCallView) => void): () => void;
  /**
   * I-177 batch 2: Claude's judgement (haiku, the user's own Claude) of a NEW set of audio devices: owner-stripped names and kinds only,
   * one ask per set, never awaited by a call. Back: the verdict cut to the names sent and three kinds, or null (not asked, failed, unusable).
   */
  callDevicesAsk(devices: { inputs: string[]; outputs: string[] }): Promise<import('../voice').CallDeviceJudgement | null>;
  /** I-091 step 2: her pick of a short sound for this pause (null: none this time), and the clips of her current voice. */
  voiceCallFiller(last: import('../voice').CallFillerId | null): Promise<import('../voice').CallFillerPick | null>;
  voiceCallFillerClips(): Promise<import('../voice').CallFillerClips | null>;
  /** I-091 step 2: a paid voice's clips are made only after this window showed the spending notice for `voiceKey`. */
  prepareVoiceCallFillers(voiceKey: string): Promise<{ generated: number; failed: number }>;
  /** 「她的声音」: the short sounds kept from her earlier voices (`clear`: remove them). Control window; the character on stage only. */
  keptCallFillers(characterId: string, clear: boolean): Promise<{ voices: number; bytes: number }>;
  /**
   * I-099: in a call, the call's own window asks the local Silero VAD about one microphone chunk (16 kHz float samples,
   * `reset`: a new call's stream). Back: one speech probability per 32 ms window, or null (go by loudness). Nothing is kept.
   */
  voiceCallVad(pcm: Float32Array, reset: boolean): Promise<number[] | null>;
  /**
   * I-099/I-100: in a call, the call's own window asks the local Smart Turn model whether the user's current turn sounds finished
   * (the last 8 s of it, 16 kHz float samples). Back: the probability that it is complete, or null (go by silence). Nothing is kept.
   */
  voiceCallTurn(pcm: Float32Array): Promise<number | null>;
  getAudioReadingView(): Promise<AudioReadingView>;
  setAudioReadingIntent(value: AudioReadingIntent & { by?: 'page' | 'watch' }): Promise<AudioReadingAck>;
  onAudioReadingView(callback: (value: AudioReadingView) => void): () => void;
  /** Only to the window whose listening/watching switch was refused (the local recognizer is not ready or not chosen): why, in her words. */
  onAudioReadingRefused(callback: (reason: AudioReadingRefusal) => void): () => void;
}
