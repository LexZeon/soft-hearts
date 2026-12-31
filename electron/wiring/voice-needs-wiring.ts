// What 声音's wiring (voice-wiring.ts) needs from the rest of the app and gives to it: types only, split off when that file met its size limit.
import type { BrowserWindow } from 'electron';
import type { MediaOwner, RuntimeState } from '../../shared/foundation/runtime-state';
import type { PauseStuckKind } from '../../shared/memory';
import type { FatiguePhase } from '../../shared/mood';
import type { OwnLineCause, ReadingCancelBy } from '../../shared/voice';
import type { CompanionService, ReplyRhythmHost } from '../brain';
import type { CharacterCardStore } from '../cards';
import type { AppJournal, TextMemorialHost } from '../memory';
import type { ReplySpeechStyles } from '../mood';
import type { AudioCaptureHost, FeedCueSynth, LocalAsrHost, VisionPresentationGuard, VoiceRoute } from '../senses';
import type { SettingsStore } from '../settings';
import type { ReplyProofSurface, UnboundHost } from '../unbound';
import type { CallStreamingSpeech, CompletedReplySpeech, FishBudget, ReadingLedger, ReadNotes, SpeechPlaybackActivity, SpeechRuntime } from '../voice';
import type { ReadingSteps } from '../voice';
import type { VoiceCallHost } from '../voice/voice-call/host';

/** 系统声音's last line being read (electron/main.ts lastAmbientSpeech): only its own display proof may let it speak. */
export type AmbientSpeechLine = { owner: number; id: string; text: string; presentation: ReplyProofSurface };
/** Her own proactive line being read (electron/main.ts lastVisionSpeech; the inner loop's lines carry their own guard). */
export type VisionSpeechLine = { owner: number; id: string; guard?: Pick<VisionPresentationGuard, 'canSpeak'> };

/** What the voice wiring reads from the rest of the app (electron/main.ts gives getters; each read when it is used). */
export interface VoiceNeeds {
  /** Undefined until the ready chain made it (the voice call and the logs read it optionally, as before). */
  readonly store: SettingsStore;
  readonly pet: BrowserWindow | null; // no-pet-ok: moved from voice-wiring.ts, the wiring's own name for the companion window
  readonly controls: BrowserWindow | null;
  readonly companion: CompanionService;
  readonly characterCards: CharacterCardStore;
  /** 感知: the camera, microphone and screen switches (electron/senses/media-runtime.ts MediaRuntime). */
  readonly media: { readonly state: RuntimeState; update(value: unknown, owner: MediaOwner, resolveVoiceOwner?: (requested: MediaOwner) => MediaOwner): RuntimeState };
  readonly audioCapture: Pick<AudioCaptureHost, 'selectChatOwner'> | null;
  readonly localAsr: LocalAsrHost | null;
  readonly voiceRoute: Pick<VoiceRoute, 'engine'>;
  /** 大脑: the chat's Claude process (electron/brain/claude-session.ts PersistentClaudeChat); a call keeps it warm. */
  readonly claudeChat: { holdWarm(on: boolean): void };
  readonly replyRhythm: ReplyRhythmHost;
  readonly appJournal: AppJournal;
  /** 体验记录's extra rows (electron/memory/journal/extras.ts JournalExtras). */
  readonly journalExtras: { speechRecord(value: unknown, replyId?: unknown): void; readonly reading: { unread(why: 'off' | 'hidden', replyId?: string): void }; readonly readCancel: { note(by: ReadingCancelBy): void }; readonly readNotes: ReadNotes; readonly readingLedger?: ReadingLedger; readonly readSteps?: Pick<ReadingSteps, 'at' | 'done'> };
  readonly textMemorialHost: TextMemorialHost | null;
  /** The companion's reply window (electron/brain/reply-window.ts); null until the ready chain made it. */
  /** 2026-12-26 `words`, `setLeaving`: her words wait in it while she is out reading (electron/unbound/read-on.ts; absent in older test sandboxes). */
  readonly petReply: (ReplyProofSurface & { readonly words?: string; setLeaving?(leaving: () => boolean): void }) | null; // no-pet-ok: moved from voice-wiring.ts, electron/main.ts's name for the reply window
  /** I-165 `bubbleHold`: her full-screen bubble shows a read-aloud reply as her voice reaches it (absent in older test sandboxes). */
  readonly unbound: (Pick<UnboundHost, 'state'> & Partial<Pick<UnboundHost, 'bubbleHold' | 'notice' | 'windowRect'>>) | null;
  readonly visionPresentation: VisionPresentationGuard;
  lastAmbientSpeech: AmbientSpeechLine | null;
  readonly lastVisionSpeech: VisionSpeechLine | null;
  /** 感知 B06: the feeding cues' fixed short clips. */
  readonly feedCueSynth: Pick<FeedCueSynth, 'clip'>;
  // The other parts' functions (electron/main.ts's wrappers; taken once).
  suspendAmbientSpeech(): void;
  syncFatigueActivity(): void;
  noteStuck(what: PauseStuckKind): void;
  replySurface(): ReplyProofSurface | null;
  herOnScreen(): boolean;
  mediaChanged(previous: RuntimeState): void;
  journalCharacterId(): string | null;
  completedFatigueFeeling(scope: string, cardId: string): Readonly<{ phase: FatiguePhase }> | undefined;
  noteVisionUserActivity(cause: OwnLineCause): void;
}

export interface VoiceProvides {
  readonly replySpeechStyles: ReplySpeechStyles;
  readonly completedReplySpeech: CompletedReplySpeech;
  readonly voiceCall: VoiceCallHost;
  readonly speechRuntime: SpeechRuntime;
  readonly callStreamingSpeech: CallStreamingSpeech;
  readonly speechPlaybackActivity: SpeechPlaybackActivity;
  readonly fishBudget: FishBudget;
  /** Ends the reply being read (or the one with this id); false when a window did not get the cancel. */
  cancelCompletedReply(id?: string, by?: ReadingCancelBy): boolean;
  replySpeechBusy(): boolean;
  clearReplySpeech(by?: ReadingCancelBy): void;
  cancelReplyStyle(id: string, by?: ReadingCancelBy): boolean;
  dropReplySpeechOwner(owner: number): void;
  /** The conversation and model this voice belongs to. Throws while the context changes. */
  /** I-209 stage voice: with a reply id, the scope that reading is current under (someone else on stage: hers). */
  speechScope(replyId?: string): string;
  /** Same speech style freeze for a confirmed visual or inner-loop line before its readout. `beside`: her card's greeting, which takes nobody's place and is asked at every sentence. */
  beginInitiativeSpeech(sender: number, id: string, owner?: string, beside?: () => boolean): void;
}
