import type { RuntimeState } from "../../shared/foundation/runtime-state";
import type { OnWaySaid, VoiceCaptureBinding } from '../../shared/voice';
import type { VoiceConversationEvent } from '../../shared/voice';
import { t, registerUiMessages } from '../../shared/foundation/ui-language';
import { VOICE_UI_MESSAGES, type VoiceUiKey } from '../../shared/voice';
import { SilenceWatch, SpeechLevelGate } from '../voice';
import { CameraHere } from './camera-here';
import type { VoiceCallKnobs } from '../../shared/voice';
import { BargeInGates } from '../voice';
import { ChunkLead, VadSpeechDetector, type CallVadStream, type VadHeard } from '../voice';
import { EARLY_AUDIO_SECONDS, EarlyThinkWatch, TurnEndJudge, turnAudioSoFar, type CallTurnStream, type TurnEndBy } from '../voice'; // I-099/I-100: Smart Turn
registerUiMessages(VOICE_UI_MESSAGES);

/** listening over her that never heard a voiced chunk ends after this long (she goes on; the microphone pauses again). */
export const OVER_HER_IDLE_MS = 1500;

/** Her voice off for longer than this: what starts now is a new reply of hers, not her next sentence. */
const NEW_REPLY_GAP_MS = 2_000;
/** Longest the microphone stays paused for her voice without a renewal (the window's own "speaking" messages come with every sentence). */
export const SPEAKING_MAX_MS = 5 * 60_000;

export { encodeWav, resamplePcm, VoiceSegmenter } from './voice-pcm';
import { clipSoFar, encodeWav, loudness, resamplePcm, VoiceSegmenter } from './voice-pcm';
import { captureLine, failureText } from './capture-line';
import { CaptureReport } from './capture-report';
import { VoiceSend } from './voice-send';
import { VoiceStatusLine } from './voice-status-line';
import { VoiceBindings } from './voice-bindings';
import { soundSince } from './mic-reader';
import { HER_TAIL_MS, HerSound } from './her-sound';
import { OnWayInput } from './on-way-input';
import { HerInClip } from './her-in-clip';
import { HoldToTalk } from './hold-to-talk';
import { MicIntake, type MicBlock } from './mic-intake';
import { openCaptureAfterReply } from './open-capture';
import type { CallInputEvent, Feature, MediaInputOptions } from './media-input-types';
export type { CallInputEvent };
import { CallPauses } from './call-pauses';

/** Devices remain off unless this exact window owns an explicitly enabled runtime feature. */
export class MediaInput {
  private disposed = false;
  private voiceWanted = false;
  private readonly camera: CameraHere;
  /** The user locked the screen: the microphone is closed, nothing that still arrives counts. */
  private locked = false;
  private voiceRevision = 0;
  private readonly segmenter = new VoiceSegmenter();
  /** 2026-11-06: what counts as speech follows the room; a microphone that gives only silence is noticed. */
  private gate = new SpeechLevelGate();
  private silence = new SilenceWatch(); private stats = new CaptureReport();
  private readonly status = new VoiceStatusLine(text => this.options.onVoiceStatus?.(text));
  private speakingSince = 0;
  private readonly intake = new MicIntake();
  /** The one rate of all the sound collected here (./one-rate.ts). */
  private get voiceSampleRate(): number { return this.intake.rate.rate; }
  private microphoneIsReady = false;
  private voiceBinding: VoiceCaptureBinding | null = null;
  private readonly bindings = new VoiceBindings();
  private readonly sends = new VoiceSend({ active: revision => this.active('voiceInput', revision), owns: binding => this.owns(binding), current: () => this.voiceBinding,
    isLeft: binding => this.bindings.isLeft(binding), handedIn: () => { if (this.call) try { this.options.onCallEvent?.({ type: 'handed-in' }); } catch { /* timing only */ } },
    fail: error => this.fail(error, 'voiceInput', this.voiceRevision) });
  private speechDetected = false;
  private endpointTimer: ReturnType<typeof setTimeout> | undefined;
  private speechGeneration = 0;
  /** When her reading (`voice`) and, in a call, her short "嗯" (`short`, I-091: speech must reach the barge-in gate, her own sound must not start a turn) were on. */
  private readonly her = new HerSound<'voice' | 'short'>();
  private get speaking(): boolean { return this.her.isOn('voice'); }
  private readonly talk = new HoldToTalk({ segmenter: this.segmenter, rate: () => this.voiceSampleRate, speaking: on => { this.speechDetected = on; },
    send: (clip, rate, said) => { void this.transcribe(clip, rate, this.voiceRevision, undefined, said); }, hersUntil: () => this.her.untilOf('voice'), loud: samples => loudness(samples) >= this.gate.threshold, yields: () => this.options.talkYield, binding: () => this.active('voiceInput', this.voiceRevision) ? this.voiceBinding : null, drained: () => this.drainPcm(),
    signal: (binding, signal) => window.desktop.signalVoiceCapture(binding.captureSessionId, signal), line: held => this.reportVoice(held ? 'voice.capture.holding' : this.restKey),
    failed: (binding, error) => { if (this.voiceBinding === binding) this.fail(error ?? Error(t('voice.capture.stopped')), 'voiceInput', this.voiceRevision); } });
  /** Sound made before this moment was for nothing: T went down, or a call began or ended, only then. */
  private countsFrom = -Infinity;
  /** I-091: the call's knobs while a call is on in this window (no T key, barge-in, shorter endpoint); null otherwise. */
  private call: VoiceCallKnobs | null = null;
  private readonly gates = new BargeInGates();
  private readonly bargeIn = this.gates.wide;
  /** What the user had begun to say when her reply's voice began: collected silently, judged when it is over (on-the-way.ts). */
  private readonly onWay = new OnWayInput({ tell: (onWay, binding) => this.bindings.isLeft(binding) ? Promise.resolve(true) : window.desktop.signalVoiceCapture(binding.captureSessionId, { onWay }), send: (clip, sampleRate, binding, said) => { void this.sendOnWay(clip, sampleRate, binding, said); },
    cut: (clip, sampleRate, binding) => this.cutUtterance(clip, sampleRate, this.voiceRevision, binding, true) });
  private readonly inClip = new HerInClip(() => this.onWay.words.clear);
  /** sound over her reading opens listening; she keeps reading. Null: not listening over her. */
  private overHer: { waitedMs: number; heard: boolean; kept?: boolean; /** Not known to be the user: she goes on, the help card reads it. */ silent?: boolean; told?: boolean } | null = null;
  /** Something was said to her since her voice: what she says next is another reply (docs/claude/2026-12-26-call-onset.md). */
  private answers = false;
  private readonly pauses = new CallPauses(event => this.options.onCallEvent?.(event));
  /** I-099: the call's VAD verdicts, the moments before a confirmed start, and the chunks on their way through the VAD (./mic-intake.ts). */
  private readonly vadSpeech = new VadSpeechDetector();
  private readonly vadLead = new ChunkLead();
  /** I-099/I-100: in a call with the VAD, this call's turn judge (null otherwise). */
  private turnJudge: TurnEndJudge | null = null;
  private early: EarlyThinkWatch | null = null; // I-257

  constructor(private readonly options: MediaInputOptions) {
    this.camera = new CameraHere({ windowKind: options.windowKind, status: text => options.onStatus?.(text), failed: error => options.onError(failureText(error, false), 'cameraSharing', false) });
  }

  async applyRuntime(state: RuntimeState): Promise<void> {
    if (this.disposed) return;
    const tasks: Promise<void>[] = [];
    const voice = state.voiceInput && state.voiceOwner === this.options.windowKind;
    this.setLocked(state.locked === true);
    if (voice !== this.voiceWanted) {
      this.voiceWanted = voice;
      const revision = ++this.voiceRevision;
      this.stopVoice();
      if (voice) tasks.push(this.startVoice(revision));
    }
    const camera = this.camera.apply(state);
    if (camera) tasks.push(camera);
    await Promise.all(tasks);
  }

  /** The user locked the screen: what was half said counts for nothing (a sentence already cut goes on its way), her voice is left alone. */
  private setLocked(locked: boolean): void {
    if (this.locked === locked) return;
    this.locked = locked;
    const binding = this.bindings.of(this.voiceBinding);
    if (!binding) return;
    if (locked) {
      this.early?.chunk(false, false, 0); // before the cut below, which would leave a guess waiting for the whole sentence
      this.intake.anew(); this.talk.clear(); this.segmenter.reset(); this.gates.anew(); this.bargeIn.reset(); this.onWay.words.reset(); this.fresh(); this.turnJudge?.reset(); this.pauses.reset();
      this.cutUtterance(null, this.voiceSampleRate, this.voiceRevision, binding); this.bindings.finished();
      if (this.overHer) { delete this.overHer.kept; this.overHerDone(OVER_HER_IDLE_MS); }
    }
    this.reportVoice(this.restKey);
  }
  /** What the status line says while nobody speaks. */
  private get restKey(): VoiceUiKey { return this.locked ? 'voice.capture.locked' : this.microphoneIsReady ? this.idleVoiceKey() : 'voice.capture.waiting'; }

  /** Async host faults must retire only the matching live capture. */
  receiveVoiceFault(event: Extract<VoiceConversationEvent, { type: 'fault' }>, explained = false): void {
    if (event.owner !== this.options.windowKind || event.epoch !== this.voiceBinding?.epoch) return;
    const message = typeof event.message === 'string' && event.message.length <= 600
      && !/[\x00-\x1f\x7f]/.test(event.message) ? event.message : t('voice.capture.paused');
    this.fail(new Error(message), 'voiceInput', this.voiceRevision, explained, 'recognition-failed');
  }

  /** I-298: the call moved to another character: the host's next capture (voice-bindings.ts). */
  receiveVoiceMove(event: Extract<VoiceConversationEvent, { type: 'revoked' }>): void {
    if (event.owner !== this.options.windowKind || !event.next) return;
    const next = this.bindings.move(event.epoch, this.voiceBinding, event.next, this.saying || !!this.overHer, performance.now(), event.afresh);
    if (next) { this.voiceBinding = next; this.sends.newCapture(); if (this.call && this.hears) this.tellHearing(true); } // what was said to the capture before counts for nothing now
  }

  /** Until when her voice or her short sound was last on, its tail included (performance.now() time); Infinity while it is. */
  get herSoundUntil(): number { return this.her.until; }

  setSpeaking(speaking: boolean): void {
    if (speaking) this.speakingSince = performance.now(); // each "speaking" renews it (never deaf for good)
    if (this.speaking === speaking) return;
    const last = this.her.untilOf('voice'), newReply = this.answers || performance.now() - last > NEW_REPLY_GAP_MS;
    if (speaking) this.answers = false;
    if (speaking) this.her.begin('voice'); else this.her.end('voice');
    if (speaking && (!this.overHer || this.overHer.silent) && !(this.options.listensOver?.() && performance.now() < last + HER_TAIL_MS)) this.gates.anew();
    if (this.overHer) return; // what is said over her keeps being collected; that ends with the clip
    if (this.talk.held) return; // T is down: what is being said stays, whatever her voice does
    if (speaking && this.call && this.segmenter.active && this.bindings.arriving) { this.listenOver(true); return; } // I-298: the one who comes greets the user in the middle of a sentence
    // The user's words are never thrown away because her voice begins ("我想……" "死"). When a reply begins, a word or two may still be on their way (docs/claude/2026-12-26-call-onset.md).
    if (speaking && this.call && (newReply || this.segmenter.active) && !this.onWay.words.open) {
      const chunks = this.segmenter.takeChunks(), hers = this.inClip.tail(last, chunks, this.voiceSampleRate);
      if (hers && this.voiceBinding) this.cutUtterance(null, this.voiceSampleRate, this.voiceRevision, this.voiceBinding);
      if (!chunks.length) { this.fresh(); this.gateAgain(); } else this.bargeIn.again();
      this.onWay.words.begin({ chunks, rate: this.voiceSampleRate, room: this.gate.threshold, level: loudness, hers });
      return;
    }
    const lead = this.vadLead.take();
    this.segmenter.reset(); this.fresh();
    if (speaking) { this.gateAgain(true); this.bargeIn.lead(lead, this.voiceSampleRate); } // a word the VAD had not confirmed yet, or one that lies across the breath between two sentences of hers
  }
  /** Her reading was stopped, or a line was handed to her: what she says next is another reply. */
  nextIsReply(): void { this.answers = true; }

  /** Explicit button: stop owned reading first. */
  async startSpeaking(): Promise<void> {
    const binding = this.voiceBinding, revision = this.voiceRevision;
    if (!binding || !this.active('voiceInput', revision)) return;
    this.speechGeneration++;
    if (!await window.desktop.signalVoiceCapture(binding.captureSessionId, 'speech-start')) throw Error(t('voice.capture.stopped'));
    if (this.voiceBinding !== binding || !this.active('voiceInput', revision)) return;
    this.her.end('voice'); this.segmenter.reset();
    this.reportVoice('voice.capture.supplement');
  }
  /** Separate from cancelling generation; flush current accepted speech first. */
  async finishSpeaking(): Promise<void> {
    const binding = this.bindings.of(this.voiceBinding), revision = this.voiceRevision;
    if (!binding || !this.active('voiceInput', revision)) return;
    clearTimeout(this.endpointTimer); this.endpointTimer = undefined;
    this.speechGeneration++;
    if (this.sends.finishQueued) return this.drainPcm();
    if (this.sends.full)
      throw Error(t('voice.capture.queueUnfinished'));
    const current = this.segmenter.flush(this.voiceSampleRate); this.bindings.finished();
    if (current) {
      const wav = encodeWav(resamplePcm(current, this.voiceSampleRate));
      if (wav.byteLength > 480044 || this.sends.full)
        throw Error(t('voice.capture.queueUnfinished'));
      this.sends.push(wav, revision, binding);
    }
    // An explicit marker orders finish after the accepted renderer prefix and
    // before speech captured afterward, without blocking capture or dropping it.
    this.speechDetected = false;
    this.sends.pushFinish(revision, binding);
    await this.drainPcm();
  }

  /** I-190: another camera was chosen (./camera-here.ts). */
  switchCamera(): void { this.camera.again(); }

  dispose(): void {
    this.disposed = true;
    this.voiceWanted = false; this.voiceRevision++;
    this.stopVoice(); this.camera.dispose();
  }

  private active(feature: Feature, revision: number): boolean {
    return !this.disposed && feature === "voiceInput" && this.voiceWanted && revision === this.voiceRevision;
  }
  /** A message about a sentence failed: one for a capture the call has moved on from ends nothing. */
  private failVoice(error: unknown, binding: VoiceCaptureBinding, revision: number): void { if (!this.bindings.isLeft(binding)) this.fail(error, 'voiceInput', revision); }
  private fail(error: unknown, feature: Feature, revision: number, explained = false, why: 'capture-failed' | 'recognition-failed' = 'capture-failed'): void {
    if (!this.active(feature, revision)) return;
    // Told before stopVoice cancels the capture: a call that ends here says what failed, not "voice input off".
    if (this.voiceBinding) void window.desktop.signalVoiceCapture(this.voiceBinding.captureSessionId, why).catch(() => {});
    this.voiceWanted = false; this.voiceRevision++; this.stats.ends = 'failed'; this.stopVoice();
    this.options.onError(failureText(error, true), feature, explained);
  }

  microphoneReady(ready: boolean): void {
    this.microphoneIsReady = ready;
    if (this.voiceWanted && this.voiceBinding) this.reportVoice(this.restKey);
  }

  /** A sentence of the user's is going on, or one that may be: whoever it began for, all of it is theirs (./voice-bindings.ts). */
  private get saying(): boolean { return this.segmenter.active || this.speechDetected || this.mayBegin; }
  /** Not certain yet, or not over yet beside her voice. */
  private get mayBegin(): boolean { return this.vadSpeech.rising || this.onWay.words.begun || this.bargeIn.ongoing(this.gate.threshold) >= 0; }

  /** PCM arrives only from the one host-selected microphone owner; `endedAt`: when this sound ended (a busy window gets it late). */
  pushVoicePcm(sound: Float32Array, micRate: number, endedAt?: number): void {
    const revision = this.voiceRevision, capture = this.bindings.openAt(this.voiceBinding, endedAt);
    if (!capture || this.locked || !Number.isFinite(micRate) || micRate <= 0) return;
    const counts = endedAt === undefined ? sound : soundSince(sound, micRate, endedAt, this.countsFrom);
    if (!counts) return;
    this.stats.chunk(counts, micRate);

        if (!this.active("voiceInput", revision)) return;
        // "She is speaking" that nobody renewed for SPEAKING_MAX_MS is not speaking (one cancelled before it began never says stopped).
        if (this.speaking && performance.now() - this.speakingSince > SPEAKING_MAX_MS) {
          this.her.end('voice', this.speakingSince); this.segmenter.reset();
          void window.desktop.signalVoiceCapture(capture.captureSessionId, 'pause-stuck').catch(() => {});
        }
        const samples = this.intake.rate.push(counts, micRate), block: MicBlock = { samples, rate: this.voiceSampleRate, capture, at: performance.now(), endedAt };
        // I-099: in a call the VAD hears the chunk first, in order; one it cannot answer goes by loudness.
        const vad = this.call ? this.options.callVad : undefined;
        if (this.intake.asks(vad)) this.intake.ask(vad, block, (one, probs) => { if (this.active('voiceInput', revision)) this.hear(one, revision, probs); });
        else this.hear(block, revision, null);
  }
  /** One chunk, for the one it was said to: whoever its sentence began for. */
  private hear(block: MicBlock, revision: number, probs: readonly number[] | null): void {
    const { samples, rate, capture, at } = block, begun = this.call ? this.intake.begun(block, probs, this.gate.threshold, this.call.vad.threshold) : block.endedAt ?? at;
    const binding = this.bindings.of(this.bindings.openAt(this.voiceBinding, begun)) ?? capture;
    this.route(samples, rate, revision, binding, probs, at);
    if (this.bindings.isLeft(binding) && this.saying) this.bindings.began(binding);
  }

  /** One chunk after the VAD (probs; null: none): talking over her, paused for her voice, T, or listening. */
  private route(samples: Float32Array, sampleRate: number, revision: number, binding: VoiceCaptureBinding, probs: readonly number[] | null, at: number): void {
        const heard = probs && this.call ? this.vadSpeech.push(probs, this.segmenter.active) : null;
        const speech = heard && heard.share !== null && this.call ? heard.share >= this.call.vad.bargeInShare : undefined;
        const way = this.call && this.onWay.chunk(samples, sampleRate, speech, this.gate.threshold, this.speaking, !!this.overHer, binding, () => this.options.overHerHeld?.() === true);
        if (way === 'cut') { this.gates.settled(); if (this.onWay.words.usual === null) this.bargeIn.again(); else this.gateAgain(); } else if (way === 'go-on') { this.bargeIn.again(); for (const chunk of this.onWay.handOver([], binding)) this.listen(chunk, sampleRate, revision, binding); this.inClip.began(); return; } else if (way) return;
        const between = !this.speaking && performance.now() < this.her.untilOf('voice') && !!this.options.listensOver?.(); // I-250
        const early = this.onWay.words.early; // begun before her voice: the gate has nothing to say, and would take the user's voice for her echo
        if ((this.speaking || between) && this.call && (!this.overHer || this.overHer.silent)) {
          const fired = this.gates.push(samples, sampleRate, this.gate.threshold, speech, between, early || !!this.overHer), stops = this.gates.stops;
          if (this.overHer ? stops : this.onWay.gate(fired, stops)) {
            if (!early && this.options.overHerHeld?.() === true) { this.gates.anew(); if (!this.overHer) this.gateAgain(); }
            else if (this.overHer) this.aloud(this.overHer);
            else { this.vadSpeech.reset(); this.interrupt(sampleRate, revision, binding, !early && !stops && !this.onWay.words.theirsForSure()); return; } } }
        if (this.overHer && this.call) { this.listen(samples, sampleRate, revision, binding, heard, at); this.overHerDone(samples.length / sampleRate * 1000); return; }
        if (this.options.pushToTalk && !this.call && (this.talk.held || performance.now() >= this.her.untilOf('voice'))) { if (this.talk.chunk(samples, sampleRate, binding) && this.silence.feed(loudness(samples), samples.length / sampleRate)) this.noteUnheard('no-sound'); return; }
        if (performance.now() < this.her.untilOf('voice')) { if (this.call && !this.speaking && !between) this.bargeIn.push(samples, sampleRate, this.gate.threshold, speech, true); this.fresh(); this.stats.paused(samples.length / sampleRate); this.segmenter.reset(); if (!this.mayBegin) this.bindings.finished(); this.reportVoice(this.call ? 'voice.capture.callReading' : 'voice.capture.reading'); return; }
        this.listen(samples, sampleRate, revision, binding, heard, at);
  }

  /**
   * Continuous listening (a call, or the older mode without the T key): pause detection decides the end of an utterance.
   * I-099: with the call's VAD verdict (`heard`), "speech" is the VAD's (while her "嗯" plays it must also reach the raised
   * gate); without it, loudness against the gate as before.
   */
  private listen(samples: Float32Array, sampleRate: number, revision: number, binding: VoiceCaptureBinding, heard: VadHeard | null = null, at = performance.now()): void {
        const level = loudness(samples);
        const held = this.call ? this.options.herHold?.() ?? null : null, raised = !!this.call && (this.her.isOn('short') || (!!this.overHer && held !== 'quiet' && (this.speaking || !this.overHer.kept))); // her "嗯" or her reading is in the room: the echo gate
        const threshold = raised ? this.gates.gate(this.gate.threshold, samples) : this.gate.threshold;
        const voiced = heard ? heard.speech && (!raised || level >= threshold) : level >= threshold;
        if (!this.overHer) this.gate.observe(level, this.segmenter.active || this.speechDetected); else if (voiced) { this.overHer.heard = true; if (!this.speaking && performance.now() >= this.her.untilOf('voice')) this.overHer.silent = false; } // she is silent and they go on: the user
        if (this.call && !this.overHer && !raised) this.onWay.words.quiet(samples, sampleRate, level, level >= threshold && (heard ? heard.speech || (heard.share ?? 0) >= this.call.vad.bargeInShare : true));
        if (this.silence.feed(level, samples.length / sampleRate)) this.noteUnheard('no-sound');
        if (voiced) {
          this.speechGeneration++;
          clearTimeout(this.endpointTimer); this.endpointTimer = undefined;
          if (!this.speechDetected) {
            this.speechDetected = true;
            void window.desktop.signalVoiceCapture(binding.captureSessionId, 'speech-start')
              .then(ok => { if (!ok) this.failVoice(Error(t('voice.capture.stopped')), binding, revision); })
              .catch(error => this.failVoice(error, binding, revision));
          }
        }
        this.reportVoice(captureLine({ voiced, level, baseThreshold: this.gate.threshold, raised, vadSpeech: heard ? heard.speech : null })); // 2026-12-14: "quiet" only when you are, not when her echo gate is up
        if (this.call && !this.overHer) this.gates.resume(this.segmenter, sampleRate, this.gate.threshold, this.onWay.words.known, voiced,
          heard && !raised && this.vadSpeech.rising ? chunk => this.vadLead.keep(chunk, sampleRate, this.call?.vad.prerollMs ?? 0) : undefined);
        if (heard && voiced && heard.started && !this.segmenter.active) this.segmenter.lead(this.vadLead.take()); // I-099: the first syllable too
        const judge = heard ? this.turnJudge : null; // I-099/I-100: with the VAD in a call, the turn model also hears each pause
        if (!heard) this.turnJudge?.reset();
        judge?.chunk(voiced, this.segmenter.active, samples.length / sampleRate * 1000);
        const utterance = this.segmenter.push(samples, sampleRate, threshold, this.call ? this.endMs(judge ? judge.silenceMs(this.call.endpointSilenceMs) : this.call.endpointSilenceMs) / 1000 : undefined, heard ? voiced : undefined);
        if (heard && !this.segmenter.active && !utterance) this.vadLead.keep(samples, sampleRate, this.call?.vad.prerollMs ?? 0); else this.vadLead.clear();
        if (this.call) this.callHeard(voiced, sampleRate, !!utterance, heard ? at - heard.tailMs : at, !!heard, utterance ? judge?.takeBy() : undefined, judge?.offReason ?? undefined);
        this.inClip.follow(this.segmenter.active || !!utterance, performance.now());
        this.cutUtterance(utterance, sampleRate, revision, binding, !!this.overHer, !!this.overHer && this.speaking);
        if (!voiced && !this.saying) this.bindings.finished(); // still talking at the 15-second cut: the same sentence
  }

  /** An utterance was cut (by the silence rule or by the turn model), or what was collected was too little: hand it to recognition, tell the host. */
  private cutUtterance(utterance: Float32Array | null, sampleRate: number, revision: number, binding: VoiceCaptureBinding, beside = !!this.overHer, during = false): void {
        if (!utterance && this.speechDetected && !this.segmenter.active) {
          this.speechDetected = false;
          void window.desktop.signalVoiceCapture(binding.captureSessionId, 'endpoint')
            .catch(error => this.failVoice(error, binding, revision));
        }
        if (utterance) {
          if (!this.speaking) this.answers = true;
          if (binding === this.voiceBinding) this.bindings.arriving = false;
          this.speechDetected = false;
          void this.transcribe(utterance, sampleRate, revision, binding, this.overHer?.silent ? { sure: false, clear: true } : this.call && !this.onWay.alone ? this.inClip.said(utterance, sampleRate, beside, this.her.untilOf('voice'), during) : undefined);
          const endpointGeneration = this.speechGeneration;
          this.endpointTimer = setTimeout(() => {
            this.endpointTimer = undefined;
            if (this.owns(binding) && this.active('voiceInput', revision) && !this.speechDetected)
              void this.drainPcm().then(() => {
                if (this.owns(binding) && this.active('voiceInput', revision) && !this.speechDetected
                  && this.speechGeneration === endpointGeneration)
                  return window.desktop.signalVoiceCapture(binding.captureSessionId, 'endpoint');
              })
                .catch(error => this.failVoice(error, binding, revision));
          }, this.call ? 0 : 1500); // I-091: in a call the end is decided by the shorter silence alone
        }
  }

  /** I-099/I-100: the turn model says the user has finished: cut the utterance now, as if the silence had run out. */
  private endTurnNow(): void {
    const binding = this.bindings.of(this.voiceBinding), revision = this.voiceRevision, rate = this.voiceSampleRate;
    if (!this.call || !binding || !this.active('voiceInput', revision) || !this.segmenter.active || (this.speaking && !this.overHer)) return;
    const by = this.turnJudge?.takeBy();
    const utterance = this.segmenter.flush(rate);
    this.callHeard(false, rate, !!utterance, performance.now(), true, by, this.turnJudge?.offReason ?? undefined);
    this.cutUtterance(utterance, rate, revision, binding); this.bindings.finished();
  }

  private idleVoiceKey(): VoiceUiKey { return this.options.pushToTalk && !this.call ? 'voice.capture.holdT' : 'voice.capture.listening'; }

  /** Hold to talk: voice input is on here and its capture is open (T does something). */
  get canHoldToTalk(): boolean { return this.options.pushToTalk === true && !this.call && !!this.voiceBinding && this.active('voiceInput', this.voiceRevision); }

  /** I-091: a call is on in this window (its knobs) or not (null). Switching drops what was half collected. */
  setCall(knobs: VoiceCallKnobs | null, early = false): void {
    this.gates.use(knobs?.bargeIn); this.onWay.words.use(knobs?.onWay); this.onWay.alone = !!knobs?.onWay.noEcho; // I-177 batch 2: headphones lower the gate
    if (knobs) this.turnJudge?.use(knobs.turn);
    this.early = EarlyThinkWatch.keep(this.early, early ? knobs : null, () => ({ clip: () => this.soFar(), open: () => !this.overHer && performance.now() >= this.her.untilOf('voice'),
      send: clip => { if (this.voiceBinding) void window.desktop.signalVoiceCapture(this.voiceBinding.captureSessionId, { early: clip }).catch(() => {}); } }));
    if ((knobs === null) === (this.call === null)) { this.call = knobs; return; }
    const binding = this.voiceBinding;
    this.countsFrom = performance.now(); this.intake.anew();
    this.call = knobs; this.talk.clear(); this.her.end('short'); this.overHer = null; this.pauses.reset();
    clearTimeout(this.endpointTimer); this.endpointTimer = undefined; this.speechGeneration++;
    this.segmenter.reset(); this.gates.anew(); this.bargeIn.reset(); this.onWay.words.reset(); this.fresh(); this.bindings.finished();
    if (knobs) this.options.callVad?.start(); else this.options.callVad?.stop(); // I-099: a fresh VAD stream per call
    this.turnJudge?.reset(); this.turnJudge = null; // I-099/I-100: and a fresh turn judge
    if (knobs && this.options.callTurn) { this.options.callTurn.start(); this.turnJudge = new TurnEndJudge(this.options.callTurn, knobs.turn, { audio: () => this.call && turnAudioSoFar(this.segmenter, this.voiceSampleRate, this.call.turn.tailMs), endNow: () => this.endTurnNow(), early: () => this.early }); } else this.options.callTurn?.stop();
    if (this.speechDetected && binding) { this.speechDetected = false; void window.desktop.signalVoiceCapture(binding.captureSessionId, 'endpoint').catch(() => {}); }
    this.speechDetected = false;
    if (binding && this.active('voiceInput', this.voiceRevision)) this.reportVoice(this.restKey);
  }
  /** The capture open in this window (none: null). */
  get captureId(): string | null { return this.voiceBinding?.captureSessionId ?? null; }
  get inCall(): boolean { return this.call !== null; }
  private endMs(usual: number): number { return this.options.holdEndMs?.(this.segmenter.voicedSeconds(this.voiceSampleRate) * 1000, usual) ?? usual; }
  private soFar(): ArrayBuffer | null { return this.call && clipSoFar(this.segmenter, this.voiceSampleRate, EARLY_AUDIO_SECONDS, this.call.turn.tailMs); }
  /** The barge-in gate from its beginning, with what this call knows of her echo. */
  private gateAgain(keepSound = false): void { this.bargeIn.reset(this.onWay.words.usual, keepSound, this.onWay.words.known !== null); }
  private fresh(): void { this.vadSpeech.reset(); this.vadLead.clear(); }
  /** I-250 (call-yield.ts), to the host. */
  async tellOver(over: boolean | 'so-far'): Promise<boolean> {
    const binding = this.voiceBinding, value = over === 'so-far' ? this.soFar() : over;
    return !!binding && value !== null && window.desktop.signalVoiceCapture(binding.captureSessionId, { over: value });
  }
  private hears = false;
  /** To the host, for the other window: this call's microphone is heard, or not (yet, or at the moment). */
  tellHearing(hearing: boolean, her = false): void { this.hears = hearing; if (this.voiceBinding) void window.desktop.signalVoiceCapture(this.voiceBinding.captureSessionId, { hearing, ...(her && { her }) }).catch(() => { /* the other window says 在接通 */ }); }
  /** A voice is heard, not certain yet. */
  get beginning(): boolean { return this.vadSpeech.rising; }
  /** Her short "嗯" is playing or ended. */
  setEchoGuard(on: boolean): void { if (on) this.her.begin('short'); else this.her.end('short'); }

  /**
   * I-091: the user may be talking over her reading. Sound alone no
   * longer stops her. The microphone listens over her (through the echo gate) until this clip is cut; the host stops her only when its
   * words are a clear sentence or a stop command (electron/voice/utterance-gate.ts). The words already said are kept.
   */
  private interrupt(sampleRate: number, revision: number, binding: VoiceCaptureBinding, silent = false): void {
    const words = this.onWay.words.open, early = this.onWay.words.early, loud = this.onWay.words.loud, preroll = this.onWay.handOver(this.bargeIn.takePreroll(), binding); // all of a sentence begun as her voice began
    if (words && this.onWay.words.known !== null) this.gateAgain(); else if (words) this.bargeIn.under(loud); // the user's own voice in it is not her echo
    this.segmenter.reset(); this.vadLead.clear(); this.listenOver(early, silent);
    if (!this.owns(binding) || !this.active('voiceInput', revision)) return;
    if (!early) this.segmenter.lead(this.gates.lead(preroll, this.gate.threshold, this.onWay.words.known));
    for (const chunk of preroll) if (early) this.segmenter.push(chunk, sampleRate, this.gate.threshold); else this.listen(chunk, sampleRate, revision, binding); // begun before her voice: as it was heard then, however softly
  }

  /** What the user had begun as her voice began, to recognition (the host took it as such). */
  private async sendOnWay(clip: Float32Array, sampleRate: number, binding: VoiceCaptureBinding, said: OnWaySaid): Promise<void> {
    const revision = this.voiceRevision, live = () => this.owns(binding) && this.active('voiceInput', revision);
    try {
      if (!live() || !await window.desktop.signalVoiceCapture(binding.captureSessionId, 'speech-start') || !live()) return;
      await this.transcribe(clip, sampleRate, revision, binding, said);
      if (live() && !this.speechDetected) await window.desktop.signalVoiceCapture(binding.captureSessionId, 'endpoint');
    } catch (error) { this.failVoice(error, binding, revision); }
  }
  /** The words came to nothing: hers, the host says (`echo`; `sure`: word for word, and taken for the user's), or too little. */
  onWayHeld(echo: boolean, sure = false): void { if (sure) this.onWay.words.echoed(); this.onWay.words.wasHers(echo || sure); }

  private listenOver(heard: boolean, silent = false): void {
    this.overHer = { waitedMs: 0, heard, silent };
    if (!silent) this.aloud(this.overHer);
  }
  /** It is the user who talks over her: her voice goes down. */
  private aloud(over: NonNullable<MediaInput['overHer']>): void {
    over.silent = false; over.told = true;
    try { this.options.onCallEvent?.({ type: 'barge-in' }); } catch { /* the window's own stop */ }
  }

  /** Listening over her ends when its clip was cut (or nothing voiced came): while she still speaks the microphone pauses again. */
  private overHerDone(ms: number): void {
    const over = this.overHer;
    if (over && this.options.herHold?.()) { // I-250: open until she goes on
      over.kept = true;
      if (over.heard && !this.segmenter.active && !this.speechDetected) { over.heard = false; if (over.told) this.options.onCallEvent?.({ type: 'over-her-end', clip: true }); }
      return;
    }
    if (over) over.waitedMs += ms; // by the sound itself: a busy window reads a second of it at once
    if (!over || this.segmenter.active || this.speechDetected || (!over.heard && !over.kept && over.waitedMs < OVER_HER_IDLE_MS)) return;
    if (over.heard && this.speaking && this.bindings.arriving) { this.overHer = { waitedMs: 0, heard: false, told: true }; return; } // I-298: they may still be talking over her greeting
    this.overHer = null;
    try { if (over.told) this.options.onCallEvent?.({ type: 'over-her-end', clip: over.heard }); } catch { /* the duck only */ } // I-177 batch 2: nothing heard → her voice comes back now
    this.gateAgain(); if (over.told) this.gates.anew(); else this.gates.settled();
    if (this.speaking) { this.segmenter.reset(); this.fresh(); }
  }

  private callHeard(voiced: boolean, sampleRate: number, cut: boolean, at = performance.now(), vad = false, by?: TurnEndBy, smartTurnOff?: 'guard'): void {
    this.pauses.heard(voiced, this.call && this.segmenter.active ? this.segmenter.voicedSeconds(sampleRate) * 1000 : null, this.call?.filler.minVoicedMs ?? 0, cut, at, vad, by, smartTurnOff);
  }

  /** T went down (at `at`; a busy window hears of it late): from then on the microphone's sound counts (./hold-to-talk.ts). */
  holdToTalk(at = performance.now()): void {
    if (!this.canHoldToTalk || this.talk.held) return;
    this.countsFrom = at; this.status.release(); clearTimeout(this.endpointTimer); this.endpointTimer = undefined; this.speechGeneration++;
    this.talk.down(at);
  }
  /** T came up: what was said is sent now (send false: a tap, thrown away). */
  releaseToTalk(send = true): void { this.talk.up(send); }

  private async startVoice(revision: number): Promise<void> {
    try {
      this.reportVoice('voice.capture.opening');
      const binding = await openCaptureAfterReply(() => this.active('voiceInput', revision), () => this.reportVoice('voice.capture.afterReply'));
      if (!binding) return;
      if (!this.active('voiceInput', revision)) { void window.desktop.signalVoiceCapture(binding.captureSessionId, 'cancel'); return; }
      this.voiceBinding = this.bindings.opened(binding); this.sends.newCapture(); if (this.call && this.hears) this.tellHearing(true); this.stats.begin(performance.now() < this.her.untilOf('voice'));
      if (this.active('voiceInput', revision)) this.reportVoice(this.restKey);
    } catch (error) { this.fail(error, "voiceInput", revision); }
  }

  private owns(binding: VoiceCaptureBinding): boolean { return this.bindings.owns(binding, this.voiceBinding); }

  private async transcribe(pcm: Float32Array, sampleRate: number, revision: number, binding = this.voiceBinding, onWay?: OnWaySaid): Promise<void> {
    if (onWay && !onWay.alone && (onWay.clear || onWay.sure)) this.onWay.words.sent(pcm, sampleRate);
    if (!binding || !this.active('voiceInput', revision)) return;
    try {
      const wav = encodeWav(resamplePcm(pcm, sampleRate));
      if (wav.byteLength > 480044 || this.sends.full) throw Error(t('voice.capture.overflow'));
      this.sends.push(wav, revision, binding, onWay);
      this.reportVoice('voice.capture.queued'); await this.drainPcm();
    } catch (error) { this.failVoice(error, binding, revision); }
  }
  private drainPcm(): Promise<void> { return this.sends.drain(); }

  private stopVoice(): void {
    const binding = this.voiceBinding; this.voiceBinding = null; this.bindings.clear(); this.intake.rate.reset(); if (binding) this.stats.tell(this.stats.ends, this.gate.threshold); this.stats.ends = 'stopped';
    this.speechGeneration++;
    clearTimeout(this.endpointTimer); this.endpointTimer = undefined;
    this.sends.clear(); this.speechDetected = false; this.talk.clear(); this.onWay.words.end();
    this.gate = new SpeechLevelGate(); this.silence = new SilenceWatch(); this.status.release();
    if (binding) void window.desktop.signalVoiceCapture(binding.captureSessionId, 'cancel').catch(() => {});
    this.reportVoice('');
    this.segmenter.reset();
  }

  refreshVoiceStatus(): void { this.status.refresh(); }
  /** T was held over her voice and only a word or two came of it: she went on, and the line says why. */
  noteShort(): void { if (this.voiceBinding && !this.call) this.status.keep('voice.capture.short'); }

  /**
   * Voice input is on and listening but nothing usable came of it: the microphone gives only silence,
   * or the recognizer heard speech and returned no words. Her window says it in her words
   * (onUnheard), or else the status line for a while, and, for the silent microphone, the host writes one journal line. Voice input stays on.
   */
  noteUnheard(failure: 'no-sound' | 'empty'): void {
    const binding = this.voiceBinding;
    if (!binding || !this.active('voiceInput', this.voiceRevision)) return;
    if (failure === 'no-sound') { this.stats.tell('no-sound', this.gate.threshold); void window.desktop.signalVoiceCapture(binding.captureSessionId, 'no-sound').catch(() => {}); }
    if (this.options.onUnheard?.(failure) !== true) this.status.keep(failure === 'no-sound' ? 'voice.capture.noSound' : 'voice.capture.unheard');
  }
  private reportVoice(key: VoiceUiKey | ''): void { this.status.report(key); }
}
