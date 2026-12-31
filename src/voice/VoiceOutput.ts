import type { AppSettings } from "../../shared/foundation/settings";
import { isPlayerTtsProvider, type TtsConfig } from "../../shared/voice/tts";
import type { EmotionalVoicePlaybackState } from "./EmotionalVoice";
import { SharedAudioOutput } from "./audio-output";
import { SpeechOutput, type SpeechOutputHooks, type SystemSpeechEvent, type SystemVoiceConfig } from "./speech";
import { captureSystemPreview } from "./voice-language";
import { SpeechDiagnostics, type SpeechTimeline } from "./speech-diagnostics";
import type { SpeechDiagnosticRecord } from "../../shared/voice/speech-diagnostics";
import type { ReadingCancelBy } from "../../shared/voice/journal-entries";
import { systemVoiceScale, type SystemVoiceScale } from "../../shared/voice/speech-mood-tone";
import { speakableText } from "../../shared/voice/speakable-text";
import { PREVIEW_KEY_PREFIX, type SpeechFaceCue } from "./speech-face/cues";
import { reportHeard } from "./heard-report";
import { SpeechFaceSender } from "./face-timeline";
import { identity, playbackVoiceId, splitSpeechText } from "./speech-split";
import { instrumentSegments, instrumentSpecOf, isInstrumentRequest } from "./instrument/reply-voice"; // I-288 batch 2
import { markSystemEvent } from "./system-speech-marks";
import { ReplyTones, tonedVoice } from "./reply-tones";
import { SystemShadowMouth, shadowCues, type ShadowRun } from "./system-shadow";
import { SpeechWake } from "./output-wake/speech-wake";
import type { PlaybackSession, ReplyPlayback, SegmentSpeechRequestContext, SystemVoice, VoiceOutputOptions } from "./voice-output-types";
import { auditionOrder } from "./audition-order";
import { openSystemReply } from "./system-reply";
import { settleGates, startReplySession } from "./reply-session";
import { readCloud, receiveSpeechEvent, requestSentence } from "./cloud-sentences";
export { splitSpeechText };
export type { ReplyPlayback, VoiceOutputApi, VoiceOutputEvent, VoiceOutputOptions, VoiceOutputPlaybackState } from "./voice-output-types";

/**
 * One output owner: system speech or a continuous cloud PCM player with narrow host requests.
 * The members that are not `private` are also used by ./reply-session.ts and ./cloud-sentences.ts, and by nothing else.
 */
export class VoiceOutput {
  private readonly system: SystemVoice;
  private readonly unsubscribe: () => void;
  generation = 0;
  active: PlaybackSession | null = null;
  private disposed = false;
  /** B06 feed pause in effect (owner-level: it also holds playbacks started during it). */
  held = false;
  readonly audio: SharedAudioOutput;
  readonly wakes: SpeechWake;
  private readonly ownsAudio: boolean;
  readonly diagnostics: SpeechDiagnostics;
  private readonly shadow: SystemShadowMouth;
  readonly tones = new ReplyTones(); // I-306

  constructor(readonly options: VoiceOutputOptions) {
    // I-286 S5 review: mark a preview's shadow request, so the shared host never takes the engine from a reply that is just getting its
    // shadow (`preview`, shared/voice/system-shadow/). A reply's request stays unmarked; a newer reply still wins as before.
    this.shadow = new SystemShadowMouth({ ask: r => options.api.systemVoiceShadow?.({ ...r, ...(this.active?.preview === true ? { preview: true as const } : {}) }) ?? Promise.resolve(null), emit: run => this.shadowRun(run), now: () => this.now(), timers: () => options.timers });
    this.diagnostics = new SpeechDiagnostics({ now: () => this.now(), sink: (record, replyId) => options.api.recordSpeechDiagnostic?.(options.annotate?.(record, replyId) ?? record, replyId) });
    // R02: lip-sync for system speech follows the engine's progress, not only its start event.
    const hooks: SpeechOutputHooks = { onMouth: active => this.systemMouth(active), onEvent: event => this.systemEvent(event), onTrack: fact => this.shadow.track(fact) };
    this.system = options.createSystem?.(value => this.systemSpeaking(value), hooks) ?? new SpeechOutput(value => this.systemSpeaking(value), hooks);
    this.unsubscribe = options.api.onSpeechEvent(event => receiveSpeechEvent(this, event));
    this.ownsAudio = !options.audio;
    this.audio = options.audio ?? new SharedAudioOutput({ now: options.now });
    this.wakes = new SpeechWake({ audio: this.audio, voice: () => options.getVoiceConfig(), provider: () => options.getTtsConfig().provider, previewing: () => this.active?.preview === true });
  }

  voices(): SpeechSynthesisVoice[] { return this.system.voices(); }

  /** Called when a chat is sent: starts the audio device ahead of speech and marks the send for send→first-audio timing. */
  prewarm(): void { if (this.disposed) return; this.diagnostics.noteSend(); this.wakes.sent(); }

  /** I-150: a reply is coming (it started streaming): wake the output now, without marking a send. */
  wakeForReply(): void { if (!this.disposed) this.wakes.speaks(); }

  speak(text: string, config: AppSettings["voice"], context?: SegmentSpeechRequestContext): Promise<void> {
    const completion = this.start(text, config, false, context);
    void completion.catch(() => {});
    return completion;
  }

  preview(text: string, context?: SegmentSpeechRequestContext): Promise<void> {
    auditionOrder.take(); // T-1600/T-1607: the latest press wins
    return this.start(text, { ...this.options.getVoiceConfig(), enabled: true }, true, context);
  }

  async previewCharacter(text: string, prepare: () => Promise<SegmentSpeechRequestContext>): Promise<void> {
    auditionOrder.take(); // T-1600
    return this.start(text, { ...this.options.getVoiceConfig(), enabled: true }, true, undefined, prepare);
  }

  /**
   * One playback owner for a whole reply (R02). Bailian: one continuous player
   * and device, no gap from waiting for segment N to end before requesting N+1,
   * no cancellation between segments. System voice: see openSystemReply.
   */
  openReply(voice: AppSettings["voice"], replyId: string): ReplyPlayback | null {
    if (this.disposed || !voice.enabled) return null;
    let config: TtsConfig;
    try { config = this.options.getTtsConfig(); } catch { return null; }
    if (config.provider === "system") return openSystemReply({ // every sentence in the voice it started in (./system-reply.ts)
      launch: (text, spoken, context, onStarted, scale) => this.launch(text, spoken, false, context, undefined, onStarted, scale, config),
      disposed: () => this.disposed, current: session => this.current(session), stop: () => this.stop(), skipped: context => this.heard(context, 'skip'), toneNow: id => this.tones.from(id),
    }, { ...voice }, this.options.wait);
    if (!isPlayerTtsProvider(config.provider)) return null; // a cloud voice, or her instrument voice (I-288 batch 2)
    return startReplySession(this, config, voice, replyId);
  }

  /** 2026-11-24: why the next stop happens, noted by the facade that also stops the reply queue (which stops this first); a cancelled record carries it. */
  private stopNote: ReadingCancelBy | null = null;
  /** Her face's data on the sound's clock: re-timed after a pause (face-timeline/). */
  readonly face = new SpeechFaceSender({ now: () => this.now(), timers: () => this.options.timers, emit: cue => this.options.onSpeechFace?.(cue) });
  noteStop(why: ReadingCancelBy | null): void { this.stopNote = why; }

  stop(why?: ReadingCancelBy): void {
    if (this.disposed) return;
    const session = this.active;
    this.active = null;
    this.generation++;
    const requestId = session?.requestId;
    if (session) { session.requestId = null; session.stopped = true; }
    this.system.stop();
    session?.player?.dispose(); this.face.cut();
    if (session) void this.releaseActivity(session).catch(() => {});
    session?.resolve();
    if (session) settleGates(session, false);
    if (requestId) this.cancel(requestId);
    this.mouth(session, false);
    if (session) this.faceStop(session);
    if (session) this.closeTimelines(session, "cancelled", why ?? this.stopNote ?? "unlogged");
    if (session) this.publish(session, { phase: "idle", message: "已停止" });
  }

  /**
   * B06: a snack at her mouth pauses speech; resume()
   * continues from the same place. Bailian: the player fades out and holds its
   * scheduled PCM and no further request goes out. System voice: see
   * SpeechOutput.pause. A playback started during the pause waits silently.
   * Cancellation is unchanged: stop() (new message, stop, context change)
   * still ends the playback and nothing of it can come back on resume().
   */
  pause(release = false): void {
    if (this.disposed || this.held) return;
    this.held = true;
    const session = this.active;
    if (session) this.playingTimeline(session)?.feedPause(this.now());
    this.system.pause?.(release);
    const cut = session?.player?.pause?.();
    if (session?.player) this.face.hold(cut ?? undefined); // her mouth forgets what has not sounded; it comes again, re-timed
  }

  resume(): void {
    if (this.disposed || !this.held) return;
    this.held = false;
    const session = this.active;
    if (session) for (const timeline of session.timelines) timeline.feedResume(this.now());
    this.system.resume?.();
    const back = session?.player?.resume?.();
    if (back !== null) this.face.resume(back ?? undefined);
    if (session?.requestDeferred) { session.requestDeferred = false; requestSentence(this, session); }
  }

  get paused(): boolean { return this.held; }

  dispose(): void {
    if (this.disposed) return;
    this.stop('window');
    this.disposed = true;
    this.unsubscribe();
    this.system.dispose?.();
    if (this.ownsAudio) this.audio.dispose();
  }

  private start(text: string, voice: AppSettings["voice"], preview: boolean, context?: SegmentSpeechRequestContext,
    prepare?: () => Promise<SegmentSpeechRequestContext>): Promise<void> {
    return this.launch(text, voice, preview, context, prepare).finished;
  }

  private launch(text: string, voice: SystemVoiceConfig, preview: boolean, context?: SegmentSpeechRequestContext,
    prepare?: () => Promise<SegmentSpeechRequestContext>, onStarted?: () => void, scale?: SystemVoiceScale, frozen?: TtsConfig): { session: PlaybackSession | null; finished: Promise<void> } {
    const none = { session: null, finished: Promise.resolve() };
    if (this.disposed) return none;
    // Nothing to read but stage directions: nothing starts (and nothing already playing is cut off for it).
    if (!speakableText(text)) return none;
    this.stop('superseded');
    let segments = splitSpeechText(text);
    if (!voice.enabled || !segments.length) return none;
    let config: TtsConfig;
    try { config = frozen ?? this.options.getTtsConfig(); }
    catch (error) {
      const failure = this.error(error);
      this.options.onState?.({ phase: "error", message: failure.message });
      this.options.onError(failure.message);
      return { session: null, finished: Promise.reject(failure) };
    }
    if (preview && config.provider === "system") voice = { ...voice, systemPreview: captureSystemPreview() }; // keeps its own reader while a reply queues
    if (config.provider === "instrument") segments = instrumentSegments(text); // I-288: sentence by sentence, the first sounds first
    let resolve!: () => void, reject!: (error: Error) => void;
    const finished = new Promise<void>((done, fail) => { resolve = done; reject = fail; });
    // Automatic speech has no caller awaiting it; preview still observes the original promise.
    void finished.catch(() => {});
    const tone = scale || preview ? undefined : this.tones.of(context?.replyId);
    if (tone && config.provider === 'system') voice = tonedVoice(voice, scale = systemVoiceScale(tone, voice.moodInfluence));
    const session: PlaybackSession = {
      generation: ++this.generation, startedAt: this.now(), provider: config.provider, identity: identity(config), preview,
      ...(context ? { context: Object.freeze({ replyId: context.replyId,
        ...(context.segmentIndex === undefined ? {} : { segmentIndex: context.segmentIndex }) }) } : {}),
      playbackId: this.id(), activityLease: null, activityEnd: null, activityRelease: null,
      player: null, segments, segment: 0, requestId: null,
      request: Promise.resolve(), requestHasAudio: false, queue: Promise.resolve(),
      networkDone: false, finishing: false, totalBytes: 0, systemInitializing: false, systemStarted: false,
      systemHasCompletion: false, systemEnded: false,
      finished, resolve, reject, ...(onStarted ? { onStarted } : {}),
      timelines: [], voiceId: playbackVoiceId(config, voice.voiceURI), ...(config.provider === "instrument" ? { instrument: { ...instrumentSpecOf(config, voice.instrumentStyle), ...(tone && { tone }) } } : {}),
    };
    session.timelines.push(this.diagnostics.open({ provider: config.provider, voice: session.voiceId,
      kind: preview ? "preview" : context?.replyId ? "reply" : "speech", segmentIndex: context?.segmentIndex ?? null,
      textLength: segments.join("").length, ...(context?.replyId ? { replyId: context.replyId } : {}), at: session.startedAt }));
    this.active = session;
    if (scale && session.timelines[0]) { session.timelines[0].rateScale = scale.rate; session.timelines[0].pitchScale = scale.pitch; }
    if (this.held) session.timelines[0]?.feedPause(session.startedAt);
    // The device start is the slow, unbounded step on some machines: begin it now,
    // in parallel with the host lease and preview preparation below.
    if (isPlayerTtsProvider(config.provider)) this.audio.prewarm();
    this.wakes.speaks(voice);
    void this.open(session, voice, prepare).catch(error => this.fail(session, error));
    return { session, finished };
  }

  async open(session: PlaybackSession, voice: SystemVoiceConfig,
    prepare?: () => Promise<SegmentSpeechRequestContext>): Promise<void> {
    const api = this.options.api;
    const begin = api.beginSpeechPlaybackActivity, end = api.endSpeechPlaybackActivity;
    if (begin !== undefined || end !== undefined) {
      if (typeof begin !== 'function' || typeof end !== 'function') throw new Error('语音播放活动接口尚未就绪。');
      session.activityEnd = (id, lease) => end.call(api, id, lease);
      this.publish(session, { phase: 'loading' });
      session.timelines[0]?.mark('leaseStart', this.now());
      const lease = await begin.call(api, session.playbackId);
      session.timelines[0]?.mark('leaseEnd', this.now());
      if (typeof lease !== 'string' || lease.length === 0) throw new Error('语音播放活动未获授权。');
      session.activityLease = lease;
      if (!this.current(session)) { await this.releaseActivity(session); return; }
    }
    // With neither hook the legacy dispatch path stays synchronous up to its
    // original first await; it is not production fatigue-activity coverage.
    if (!this.continue(session)) return;
    if (prepare) {
      session.timelines[0]?.mark('prepareStart', this.now());
      const context = await prepare();
      session.timelines[0]?.mark('prepareEnd', this.now());
      if (!this.continue(session)) return;
      session.context = Object.freeze({ replyId: context.replyId,
        ...(context.segmentIndex === undefined ? {} : { segmentIndex: context.segmentIndex }) });
    }
    if (!this.continue(session)) return;
    if (session.provider === 'system') {
      // I-150: the system voice opens its own stream; on a cold output it starts once the wake tone has had its lead.
      const hold = this.audio.wakeHoldMs();
      if (hold > 0) {
        if (session.timelines[0]) session.timelines[0].wakeHoldMs = Math.round(hold);
        await (this.options.wait ?? (ms => new Promise<void>(done => setTimeout(done, ms))))(hold);
        if (!this.continue(session)) return;
      }
      this.systemSpeech(session, voice);
    } else await readCloud(this, session, voice.volume);
  }

  private systemSpeech(session: PlaybackSession, voice: SystemVoiceConfig): void {
      session.systemInitializing = true;
      this.publish(session, { phase: "loading" });
      try {
        const completion = this.system.speak(session.segments.join(""), { ...voice });
        // Some engines complete without a start event (for example a rejected
        // browser speech queue). A void-only adapter still relies on events.
        if (completion && typeof completion.then === "function") {
          session.systemHasCompletion = true;
          void completion.then(() => {
            if (!this.current(session)) return;
            this.mouth(session, false);
            this.publish(session, { phase: "idle" });
            this.finish(session);
          }, error => this.fail(session, error));
        }
      }
      catch (error) { this.fail(session, error); }
      finally {
        session.systemInitializing = false;
        if (this.current(session) && !session.systemHasCompletion && session.systemEnded) this.systemSpeaking(false);
      }
  }

  private systemSpeaking(active: boolean): void {
    const session = this.active;
    if (!session || session.provider !== "system" || !this.continue(session)) return;
    if (!active && session.systemInitializing && !session.systemStarted) return;
    // SpeechOutput reports false for errors as well as natural ends. Its
    // promise carries that distinction; do not resolve before its rejection
    // reaches the owner, or the stale-session guard would swallow the error.
    if (!active && (session.systemInitializing || session.systemHasCompletion)) {
      session.systemEnded = true;
      return;
    }
    if (active && !session.systemStarted) {
      if (!session.preview) this.heard(session.context, 'start');
      session.systemStarted = true; session.onStarted?.();
      this.speechFace(session, { kind: 'start', key: this.faceKey(session, session.context?.segmentIndex ?? 0), text: session.segments.join(""), voiced: true });
    }
    this.mouth(session, active);
    this.publish(session, { phase: active ? "playing" : "idle" });
    if (!active) this.finish(session);
  }

  /** Lip-sync only (stall / resume of a started system utterance); never ends the playback. */
  private systemMouth(active: boolean): void {
    const session = this.active;
    if (!session || session.provider !== "system" || !this.current(session) || !session.systemStarted || session.finishing) return;
    this.mouth(session, active);
  }

  /** Engine facts for the current system utterance's timeline (timestamps and codes only). */
  private systemEvent(event: SystemSpeechEvent): void {
    const session = this.active;
    const timeline = session && session.provider === "system" && this.current(session) ? session.timelines[0] : undefined;
    if (timeline) markSystemEvent(timeline, event);
  }
  /** I-286 step 4/5: the shadow's vowels and loudness (mouth only) for the system utterance being heard (a preview's too: her mouth moves then). */
  private shadowRun(run: ShadowRun): void {
    const s = this.active;
    if (s?.provider === "system" && this.current(s)) for (const cue of shadowCues(this.faceKey(s, s.context?.segmentIndex ?? 0), run)) this.face.send(cue);
  }

  timeline(session: PlaybackSession, index = session.segment): SpeechTimeline | undefined {
    return session.reply ? session.timelines[index] : session.timelines[0];
  }

  /** The segment being heard (a reply may already be synthesizing the next one). */
  private playingTimeline(session: PlaybackSession): SpeechTimeline | undefined {
    return session.reply
      ? [...session.timelines].reverse().find(item => !item.closed && item.time("playbackStart") !== undefined) ?? this.timeline(session)
      : session.timelines[0];
  }

  private closeTimelines(session: PlaybackSession, outcome: SpeechDiagnosticRecord["outcome"], cancelBy?: ReadingCancelBy): void {
    for (const timeline of session.timelines) this.diagnostics.close(timeline, outcome, undefined, cancelBy);
  }

  /** Lip-sync output; the open/close is also recorded on the segment that is playing. */
  mouth(session: PlaybackSession | null, active: boolean): void {
    this.options.onSpeaking(active);
    if (!session) return;
    const timeline = session.reply
      ? [...session.timelines].reverse().find(item => !item.closed && item.time("playbackStart") !== undefined)
      : session.timelines[0];
    timeline?.mark(active ? "lipSyncStart" : "lipSyncStop", this.now());
  }

  /** I-073 part 3: a fact for her face (never for a preview); a failing listener never touches playback. */
  speechFace(session: PlaybackSession, cue: SpeechFaceCue): void {
    if (!session.preview) this.face.send(cue);
    else if (cue.kind === 'start') this.face.send({ kind: 'begin', key: cue.key }); // a preview with no data of its own still takes her mouth (face-timeline/preview-begin.ts)
  }
  /** Reading was cut. I-288: her instrument voice ends by its own key first (a preview too): its score is forgotten and her lips close with it. */
  private faceStop(session: PlaybackSession): void {
    // c602: an audition (any voice) is ended by its own key: its levels are forgotten and her lips close; a reading's late unkeyed stop is still ignored by her mouth.
    if (session.instrument || session.preview) this.face.send({ kind: 'stop', key: this.faceKey(session, 0) });
    this.speechFace(session, { kind: 'stop' });
  }
  heard(context: SegmentSpeechRequestContext | undefined, phase: 'start' | 'end' | 'skip'): void { reportHeard(this.options, context, phase); }
  /**
   * The speech-face key of player tag `tag`: a reply's segment, or for one sentence spoken on its own (its PCM always goes to the player as
   * tag 0, see `accept` in cloud()) the sentence's own segment index. Its 'start' and its 'levels' must share one key: the mouth (I-283) and
   * the face accents (I-073) look this sentence's loudness up by the key its 'start' names (C-477 review, 2026-12-06: a held line with
   * segment index 3 sent its start as #3 and its levels as #0).
   */
  faceKey(session: PlaybackSession, tag: number): string {
    // I286-S4: a preview's turn is marked so the other window's mouth can ignore it instead of wiping a reply it is hearing.
    const key = `${session.context?.replyId ?? session.playbackId}#${session.reply ? tag : session.context?.segmentIndex ?? 0}`;
    return session.preview ? `${PREVIEW_KEY_PREFIX}${key}` : key;
  }

  current(session: PlaybackSession): boolean {
    return !this.disposed && this.active === session && session.generation === this.generation;
  }

  continue(session: PlaybackSession): boolean {
    if (!this.current(session)) return false;
    try {
      // 2026-11-25: a reply keeps the voice it started in (the host freezes it per reply); only a preview follows a change, and read-aloud turned off ends the reply's voice.
      if ((session.preview && identity(this.options.getTtsConfig()) !== session.identity) || (!session.preview && !this.options.getVoiceConfig().enabled)) {
        this.stop('switch');
        return false;
      }
    } catch (error) { this.fail(session, error); return false; }
    return true;
  }

  async finish(session: PlaybackSession): Promise<void> {
    if (!this.current(session) || session.finishing) return;
    session.finishing = true;
    // Playback itself has ended; releasing the host routes below is not part of it.
    this.closeTimelines(session, "ended");
    // T-1601: an audition that played out closes its mouth turn by key (no shadow data: the beat reopened the lips in the hold's tail). A reply's end sends nothing.
    if (session.preview) this.face.send({ kind: 'stop', key: this.faceKey(session, 0) });
    if (!session.reply && !session.preview) this.heard(session.context, 'end'); // I-165: a single-sentence playback played out
    const requestId = session.requestId;
    try {
      session.player?.dispose(); this.face.clear();
      // Only actual final playback end reaches this point. Release transport
      // routing without cancelling the frozen style needed by later segments.
      if (requestId && !isInstrumentRequest(requestId)) {
        if (this.options.api.releaseSpeech) await this.options.api.releaseSpeech(requestId);
        else await this.options.api.cancelSpeech(requestId);
      }
      await this.releaseActivity(session);
      if (!this.current(session)) return;
      this.active = null; this.generation++; session.requestId = null;
      settleGates(session, true);
      session.resolve();
    } catch (error) { this.fail(session, error); }
  }

  fail(session: PlaybackSession, error: unknown): void {
    if (!this.current(session)) return;
    const failure = this.error(error), requestId = session.requestId;
    this.active = null; this.generation++; session.requestId = null;
    this.system.stop(); session.player?.dispose(); this.face.cut();
    // T-1599: a failed audition closes its own mouth turn by key (not one already finishing: its natural end did).
    if (session.instrument || (session.preview && !session.finishing)) this.faceStop(session);
    void this.releaseActivity(session).catch(() => {});
    if (requestId) this.cancel(requestId);
    session.reject(failure);
    settleGates(session, false, failure);
    this.mouth(session, false);
    this.closeTimelines(session, "error");
    this.publish(session, { phase: "error", message: failure.message });
    this.options.onError(failure.message);
  }

  publish(session: PlaybackSession, state: EmotionalVoicePlaybackState): void {
    const stages = session.timelines[0]?.summary();
    this.options.onState?.({ ...state, provider: session.provider, generation: session.generation,
      playbackId: session.playbackId, ...(session.context ? { ...session.context } : {}),
      ...(stages && Object.keys(stages).length ? { stages } : {}) });
  }

  /** One exact opaque lease; no ID-only release or retry can affect a new owner. */
  private releaseActivity(session: PlaybackSession): Promise<void> {
    if (session.activityRelease) return session.activityRelease;
    const lease = session.activityLease, end = session.activityEnd;
    if (lease === null || end === null) return Promise.resolve();
    session.activityLease = null;
    session.activityRelease = Promise.resolve().then(() => end(session.playbackId, lease));
    return session.activityRelease;
  }

  cancel(id: string): void { if (isInstrumentRequest(id)) return; void Promise.resolve().then(() => this.options.api.cancelSpeech(id)).catch(() => {}); }
  now(): number { return this.options.now?.() ?? performance.now(); }
  id(): string { return this.options.createId?.() ?? crypto.randomUUID(); }
  private error(value: unknown): Error { return value instanceof Error ? value : new Error(String(value)); }
}
