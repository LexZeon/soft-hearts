/**
 * I-091 像打语音电话一样和她聊天: the call in a window. The small 打电话 / 挂断 button beside voice input, the
 * tiny "在听" mark, the call mode of the microphone (MediaInput.setCall), talking over her (barge-in), her short sound before the
 * reply (CallFillerScheduler + FillerPlayer) and one timing line per turn. src/main.ts only wires its hooks.
 */
import { VOICE_CALL_KNOBS } from '../../../shared/behaviors/voice-call/knobs';
import { CALL_FILLER_PAID_TEMPLATE, VOICE_CALL_TEXT, CALL_SAYS_TEXT, callSays, callEndLine, callEndedBefore, callFillerProviderName, callReadsOut, type CallFillerId, type VoiceCallView } from '../../../shared/voice/voice-call';
import type { SpeechFaceCue } from '../../../shared/voice/speech-face-cue';
import type { ShadowRequest } from '../../../shared/voice/system-shadow';
import type { AppSettings } from '../../../shared/foundation/settings';
import type { CallInputEvent } from '../../senses';
import type { SharedAudioOutput } from '../audio-output';
import { decodeCue } from '../../initiative';
import type { InstrumentVoiceSpec } from '../instrument'; // I-288 batch 2: her short sounds in her instrument voice
import { uiText } from '../../foundation/ui-language';
import { withoutRemotePrefix } from '../../foundation/remote-error';
import { t } from '../../../shared/foundation/ui-language';
import { CallFillerScheduler } from './filler-scheduler';
import { FillerPlayer } from './filler-player';
import { pacedCallKnobs } from '../../../shared/behaviors/voice-call/pace';
import { CallTurnClock } from './turn-clock';
import { FillerMouthSignal } from './filler-mouth';
import { CallMicAdvisor, localCallDeviceStorage, readPageDevices, type CallBarPorts } from './call-mic'; // I-177: the call's ears
import { CallDeviceBar } from './call-devices-card';
import { CallBarQueue } from './call-bar-queue'; // I-258: the hints take turns
import { CALL_DEVICES_KNOBS } from '../../../shared/behaviors/call-devices/knobs';
import { callStatusLine } from './call-status-line';
import { CallDuck, callKnobsFor } from './call-duck'; // I-177 batch 2: 先侧耳听，再判断
import { shortSoundEndMs } from '../../../shared/behaviors/call-listen/take-up';
import { CallYield } from './call-yield'; // I-250: she falls silent when you speak over her
import type { PausableSpeech } from '../shared-pause';
import { CallEndedLine } from './call-ended-line'; // 2026-12-21: a call that ends by itself says why

interface CallApi {
  /** I-286 step 4: the system voice's shadow (src/voice/system-shadow/); absent: the system filler's mouth keeps the beat. */
  systemVoiceShadow?(request: ShadowRequest): Promise<unknown>;
  getVoiceCall(): Promise<VoiceCallView>;
  setVoiceCall(on: boolean | 'connecting'): Promise<VoiceCallView>; // 'connecting': a hang-up before this window heard the microphone listen
  onVoiceCall(callback: (view: VoiceCallView) => void): () => void;
  voiceCallFiller(last: CallFillerId | null): Promise<{ id: CallFillerId; delayMs: number; voiceKey?: string } | null>;
  voiceCallFillerClips(): Promise<{ voiceKey: string; provider: string; clips: Partial<Record<CallFillerId, string>> } | null>;
  prepareVoiceCallFillers(voiceKey: string): Promise<{ generated: number; failed: number }>;
  noteJournalFact(kind: string, value: unknown): Promise<unknown>;
}
export interface CallControlsOptions {
  windowKind: 'pet' | 'controls';
  api: CallApi;
  audio: SharedAudioOutput;
  voice(): AppSettings['voice'];
  media(): { setCall(knobs: typeof VOICE_CALL_KNOBS | null, early?: boolean): void; setEchoGuard(on: boolean): void; readonly beginning?: boolean; tellOver?(over: boolean | 'so-far'): Promise<boolean>; tellHearing?(hearing: boolean, her?: boolean): void } | null;
  /** I-250: her voice, the reply's reveal and her bubble, held together (voice-wiring.ts). Absent: she only gets quieter. */
  hold?(): PausableSpeech | null;
  /** I-250: she holds still, goes on or was stopped: her stage shows it. */
  holdShown?(state: 'hold' | 'go-on' | 'stopped'): void;
  /** Her reply is loading or sounding in this window. */
  replyBusy(): boolean;
  /** 2026-11-20: one of her short sounds sounds (its mouth scale) or stopped (null): every stage that shows her moves her mouth with it (voice-wiring.ts fillerMouth). */
  mouth?(shape: number | null): void;
  /** I-286: a fact for her face (the vowels of her short sound in a paid voice, shared/voice/speech-face-cue.ts): where a reply's go (voice-wiring.ts emitSpeechFace). */
  speechFace?(cue: SpeechFaceCue): void;
  notify(message: string, error?: boolean): void;
  /** Shows why the call ended (translated fixed copy), in ordinary mode too (src/wiring/shell-wiring.ts notifyCallEnd). Absent: notify. */
  endLine?(message: string): void;
  /** I-177 seam: Claude's judgement of a NEW device set (stripped names only; one ask per set). Absent: the keyword verdict alone. */
  askDevices?(devices: { inputs: string[]; outputs: string[] }): Promise<unknown>;
  /** I-259: the call's state for the new talk bar (the status goes into the talk box). Absent: nothing. */
  onBarState?(state: { inCall: boolean; herTurn: boolean; waiting: boolean; speakerAsleep?: true }, callOpen?: boolean): void; // callOpen: a call is open anywhere (this window or the other), for the folded reminder dot (I-298 follow-up, Codex T-1535)
  /** I-288 batch 2: her instrument and pitch when her call voice is her instrument voice (the reply's own voice plan). Absent: her short sounds are skipped in it. */
  instrumentVoice?(): Pick<InstrumentVoiceSpec, 'instrument' | 'pitch'> | null;
}

export class CallControls {
  private view: VoiceCallView = { on: false, owner: null, since: null, ended: null, fillers: null };
  private readonly player: FillerPlayer;
  private readonly scheduler: CallFillerScheduler;
  private readonly fillerMouth: FillerMouthSignal;
  private fillerCount = 0;
  private readonly clock: CallTurnClock;
  private readonly endedLine: CallEndedLine;
  /** The voice of the character who is there now (as the host names it), and the one whose clips are here or on their way ('': none, asked for again). */
  private voiceNow = '';
  private clipsKey = '';
  private noticed = new Set<string>();
  private readingNoticeShown = false;
  private button: HTMLButtonElement | null = null;
  private mark: HTMLElement | null = null;
  private dot: HTMLElement | null = null;
  /** What the latest press that has no answer yet asked for (true: call, false: hang up; null: none), and its number. */
  private asking: boolean | null = null;
  private press = 0;
  private bar: CallBarQueue | null = null;
  /** I-258: she is speaking now (the line beside the button says so), and the user's first turn of this call was heard. */
  private herTurn = false;
  private waiting = false;
  /** The last voice status of this window (the same one is not reported twice): a microphone already listening when the call begins is heard at once. */
  private voiceSaid = '';
  private userSpoke = false;
  /** Her microphone has listened in this call at least once (until then the button's line says 在接通). */
  private listened = false;
  /** I-177: the devices the call sees (priority list, hint, suggestion card). Present after init(). */
  advisor: CallMicAdvisor | null = null;
  /** I-177 batch 2: what this call plays on (null until the names were read): headphones lower the talking-over-her gate. */
  private output: 'headphones' | 'speakers' | 'unknown' | null = null;
  /** I-177 batch 2: her voice quieter while the user starts talking over her, until the clip is judged (never a stop by itself). */
  readonly duck: CallDuck;
  /** I-250 「打电话时更会听」: she falls silent instead, and goes on from there when it was only a "嗯". */
  readonly yields: CallYield;

  constructor(private readonly options: CallControlsOptions) {
    this.player = new FillerPlayer(options.audio, options.voice, options.speechFace, options.api.systemVoiceShadow ? request => options.api.systemVoiceShadow!(request) : undefined, options.instrumentVoice);
    this.fillerMouth = new FillerMouthSignal(shape => options.mouth?.(shape));
    this.endedLine = new CallEndedLine(line => (options.endLine ?? options.notify)(line));
    this.scheduler = new CallFillerScheduler({
      choose: last => this.pick(last),
      player: { play: id => { const mine = ++this.fillerCount, over = () => { if (mine === this.fillerCount) this.options.media()?.setEchoGuard(false); }; // one taken back while the device still opens says so late: the next may sound by then
        this.options.media()?.setEchoGuard(true); return this.player.play(id).then(started => {
        if (!started) { over(); return null; }
        void started.ended.finally(over);
        this.fillerMouth.attach(id, started); // 2026-11-20: her mouth moves for exactly as long as the sound
        return started;
      }); }, stop: fadeMs => { this.player.stop(fadeMs); this.fillerMouth.release(); this.options.media()?.setEchoGuard(false); } },
      replyBusy: () => this.options.replyBusy(), beginning: () => this.options.media()?.beginning === true,
      timers: { set: (callback, ms) => setTimeout(callback, ms), clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) },
      started: () => this.clock.filler(),
    });
    this.clock = new CallTurnClock(() => performance.now(), timing => { void options.api.noteJournalFact('voice-call-turn', timing).catch(() => {}); });
    this.duck = new CallDuck({ level: (target, ms) => options.audio.duck(target, ms), now: () => performance.now(),
      // A voice through the shared output (her call's paid voice, or her instrument voice: I-288 batch 2): the system voice cannot change volume mid-sentence.
      canDuck: () => { const voice = options.voice(), fillers = this.view.fillers; return this.inCall && (fillers?.paid === true || fillers?.provider === 'instrument') && voice.enabled && voice.volume > 0; },
      timers: { set: (callback, ms) => setTimeout(callback, ms), clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) } });
    this.yields = new CallYield({ pause: () => options.voice().enabled ? options.hold?.() ?? null : null, beatMs: () => this.inCall ? this.view.listen?.beatMs ?? null : null, now: () => performance.now(),
      tell: holding => { void options.media()?.tellOver?.(holding).catch(() => {}); }, shown: state => options.holdShown?.(state), probe: () => options.media()?.tellOver?.('so-far') ?? Promise.resolve(false),
      timers: { set: (callback, ms) => setTimeout(callback, ms), clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) } });
  }

  /** I-250: 「打电话时更会听」 is on for this call. */
  get listensOver(): boolean { return this.inCall && !!this.view.listen; }
  /** I-250: how much quiet ends what the user says now. */
  endMs(voicedMs: number, usual: number): number { return this.yields.holding ? shortSoundEndMs(voicedMs, usual) : usual; }
  /** I-250: she holds still for the user now (MediaInput's gate). */
  get herHold(): 'fading' | 'quiet' | null { return this.yields.holding ? this.yields.roomQuiet ? 'quiet' : 'fading' : null; }

  /** Builds the button and the marks (in `slot`), reads the current call and follows it. */
  async init(slot: HTMLElement | null): Promise<void> {
    if (slot) {
      const button = this.button = document.createElement('button');
      button.type = 'button'; button.className = 'voice-call-button'; button.title = uiText(VOICE_CALL_TEXT.title);
      // The second click of a double click is the same press (the system's own double-click time): it never turns 打电话 into 挂断.
      button.onclick = event => { if (!(event && event.detail > 1)) void this.toggle(); };
      button.onkeydown = event => { if (event.repeat && event.key === 'Enter') event.preventDefault(); }; // Enter held down is one press too
      const mark = this.mark = document.createElement('small');
      mark.className = 'voice-call-mark'; mark.setAttribute('role', 'status'); mark.hidden = true;
      slot.append(button, mark);
    }
    if (this.options.windowKind === 'pet') {
      const dot = this.dot = document.createElement('output');
      dot.className = 'voice-call-dot'; dot.hidden = true;
      document.body.append(dot);
    }
    const queue = this.bar = new CallBarQueue({ inner: slot ? new CallDeviceBar(slot) : { line() {}, card() {}, clear() {} }, timers: { set: (callback, ms) => setTimeout(callback, ms), clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) },
      noticeMs: CALL_DEVICES_KNOBS.noticeShowMs, settleMs: CALL_DEVICES_KNOBS.settleMs });
    const bar: CallBarPorts = queue;
    this.advisor = new CallMicAdvisor({ read: readPageDevices, storage: localCallDeviceStorage(), now: () => Date.now(), bar, ask: this.options.askDevices,
      wait: ms => new Promise(resolve => setTimeout(resolve, ms)), said: text => this.options.notify(uiText(text)) });
    try { navigator.mediaDevices?.addEventListener('devicechange', () => { void this.advisor?.devicesChanged().then(reading => { if (reading && this.inCall) { this.output = reading.output; this.listenAsInCall(); } }); this.options.audio.sinkChanged(); }); } catch { /* no device events */ } // I-177 batch 2: an unplugged output → back to the default
    this.options.api.onVoiceCall(view => this.apply(view));
    try {
      const first = await this.options.api.getVoiceCall(); this.apply(first);
      const before = callEndedBefore(first, this.options.windowKind); // 2026-12-21: the call this window's last page died in
      if (before) this.endedLine.say(uiText(before), false);
    } catch { this.render(); }
  }

  /**
   * For every microphone open in this window (MicrophoneInput.micChoice): the user's priority list applies app-wide (plan v2): calls, push-to-talk, listening together. An empty list or no entry plugged in: the system default.
   */
  async micChoice(): Promise<{ deviceId: string | null; labelsKnown: boolean }> {
    return this.advisor ? this.advisor.choice() : { deviceId: null, labelsKnown: true };
  }
  /** I-258: the queue the call's hints go through (one at a time). */
  get hintQueue(): CallBarQueue | null { return this.bar; }
  get inCall(): boolean { return this.view.on && this.view.owner === this.options.windowKind; }
  /** A call is open, in this window or the other. */
  get callOpen(): boolean { return this.view.on; }
  /** Unbound v1 step 3: this is the call's window and she is out, so it reads her call replies although its page is hidden. */
  get readsOut(): boolean { return callReadsOut(this.view, this.options.windowKind); }

  /** The button reads 「挂断」: a call is on, being connected, or was just asked for. */
  private get live(): boolean { return this.asking ?? (this.view.on || !!this.view.connecting); }

  private async toggle(): Promise<void> {
    if (this.asking === false) return; // the hang-up is on its way
    const wanted = !this.live, press = ++this.press; // while it connects, the same button hangs up
    this.asking = wanted; this.render();
    const early = !wanted && this.inCall && !this.listened; // on at the host, not yet listening here: hanging up leaves her reading
    try { const view = await this.options.api.setVoiceCall(early ? 'connecting' : wanted); if (press === this.press) this.apply(view); }
    catch (error) { if (press === this.press) this.options.notify(error instanceof Error ? withoutRemotePrefix(error.message) : uiText('通话没有开始。'), true); }
    finally { if (press === this.press) { this.asking = null; this.render(); } }
  }

  /** The microphone's rules for this call now: what she sounds from, her pace now, and (I-257) whether pauses are sent ahead. */
  private listenAsInCall(): void { this.options.media()?.setCall(pacedCallKnobs(callKnobsFor(this.output), this.view.pace), this.view.early === true); }

  private apply(view: VoiceCallView): void {
    const was = this.inCall, wasOn = this.view.on, wasOut = this.view.out === true, wasConnecting = !!this.view.connecting;
    this.view = view;
    if (this.asking && (wasOn || wasConnecting) && !view.on && !view.connecting) this.asking = null; // ended elsewhere: the button follows the host
    if (view.on) this.endedLine.started();
    // Both windows say it. Out on the full screen she already did (electron/unbound/call-end-notice.ts): her hidden window keeps nothing.
    const why = callEndLine(wasOn, view);
    // no-pet-ok: the existing window kind value
    if (why && !(wasOut && this.options.windowKind === 'pet')) this.endedLine.say(uiText(why), view.away === this.options.windowKind);
    else if (!view.on && view.away !== this.options.windowKind) this.endedLine.back();
    const now = this.inCall;
    // until her microphone really listens (the sound service can take 10 to 20 s to come up). Set before the microphone hears of the call.
    if (!was && now) this.waiting = !this.hearingLine(this.voiceSaid);
    if (!was && now) this.listened = !this.waiting;
    // Unbound v1 step 3: listening for her name (no call yet) listens as in a call; the host lets only words with her name through.
    if (!now) this.output = null;
    if (was && !now) this.options.media()?.setCall(null); // hung up: what of it was not handed over yet ends here, also where she goes on listening for her name (docs/claude/2026-12-27-voice-walk.md, 8)
    if (now) this.listenAsInCall(); else this.options.media()?.setCall(!view.on && view.wake === this.options.windowKind ? VOICE_CALL_KNOBS : null);
    if (was !== now) this.options.audio.sinkChanged(false); // 2026-12-21: a call opens or closes a headset's own microphone: her voice may belong on its other side (outputFor)
    if (!was && now) { this.userSpoke = false; this.herTurn = false; this.bar?.connected(); } // I-258: no hint until the first turn is done
    if (!was && now) void this.advisor?.callStarted().then(reading => { // the hint, the note, at most one question; never blocks the call
      if (!reading || !this.inCall) return;
      this.output = reading.output; this.listenAsInCall(); // batch 2: headphones (no echo) lower the gate
    });
    if (was && !now) {
      this.bar?.hangUp(); this.herTurn = false; this.waiting = false; this.duck.reset(); this.yields.reset();
      this.scheduler.reset(); this.clock.flush(); this.player.clips.clear(); this.clipsKey = this.voiceNow = ''; this.noticed.clear();
    }
    if (!was && now) this.options.media()?.tellHearing?.(!this.waiting, this.herTurn); // the other window and the full screen say what this one says
    if (now) void this.prepareVoice();
    this.render();
  }

  /** Her voice for this call: the free voices (her instrument voice, the system voice) need nothing; a paid one says what it costs before anything is made. */
  private async prepareVoice(): Promise<void> {
    const fillers = this.view.fillers;
    if (!fillers) return;
    if (this.voiceNow !== fillers.voiceKey) { // another voice: the old one ends here, not when the new clips arrive
      this.voiceNow = fillers.voiceKey; this.clipsKey = '';
      this.scheduler.voiceChanged(); this.player.use(fillers.provider, fillers.voiceKey);
    }
    const muted = fillers.paid && this.options.voice().volume <= 0; // nobody would hear it: nothing is said to cost, nothing is made
    const clips = `${fillers.voiceKey}|${fillers.of ?? ''}${fillers.full ? '|full' : ''}`; // whose clips, in which voice ("no room" apart: cleared, they are made in this call)
    if (fillers.paid && fillers.ready) this.noticed.delete(clips); // missing again later is asked for again
    if (!muted && fillers.paid && !this.readingNoticeShown) {
      this.readingNoticeShown = true;
      if (fillers.ready) this.options.notify(uiText(`通话中她每句回复照常用${fillers.provider === 'fish' ? 'Drama 3' : '百炼'}朗读，会计费；她自己的乐器声免费。`));
    }
    if (fillers.paid && !fillers.ready) {
      if (muted || this.noticed.has(clips)) return;
      this.noticed.add(clips);
      if (fillers.full) { this.options.notify(uiText('她以前的声音留下的短句已经到上限了：这个声音的短句先不做（也不花钱）。到角色页「她的声音」可以清掉旧的。')); return; }
      this.options.notify(uiText(CALL_FILLER_PAID_TEMPLATE, uiText(callFillerProviderName(fillers.provider)), fillers.missing)); // shown first; only then anything is made
      try { await this.options.api.prepareVoiceCallFillers(fillers.voiceKey); } catch { /* she simply makes no sound */ }
      return; // the host publishes the new status; apply() comes back here with ready
    }
    if (this.clipsKey === fillers.voiceKey) return;
    this.clipsKey = fillers.voiceKey;
    if (!fillers.paid) return; // made or spoken in this window
    try {
      const clips = await this.options.api.voiceCallFillerClips();
      if (this.voiceNow !== fillers.voiceKey) return; // she changed again meanwhile: these are nobody's now
      if (!clips || clips.voiceKey !== fillers.voiceKey) { this.clipsKey = ''; return; }
      this.player.use(clips.provider, clips.voiceKey);
      for (const [id, pcm] of Object.entries(clips.clips)) { const samples = pcm ? decodeCue({ pcm }) : null; if (samples) this.player.clips.set(id as CallFillerId, samples); }
    } catch { if (this.voiceNow === fillers.voiceKey) this.clipsKey = ''; }
  }

  private async pick(last: CallFillerId | null): Promise<{ id: CallFillerId; delayMs: number } | null> {
    if (!this.inCall) return null;
    if (this.view.fillers?.paid && (!this.view.fillers.ready || !this.readingNoticeShown)) void this.prepareVoice(); // the volume may be up again since the call began
    const pick = await this.options.api.voiceCallFiller(last);
    if (!pick) return null;
    if (pick.voiceKey && pick.voiceKey !== this.clipsKey) { void this.options.api.getVoiceCall().then(view => this.apply(view), () => {}); return null; } // the voice changed: next time
    return pick;
  }

  // Hooks from src/main.ts.
  /** MediaInput's call events. */
  heard(event: CallInputEvent): void {
    if (!this.inCall) return;
    if (event.type === 'voiced') { this.clock.voiced(event.at, event.vad === true); this.scheduler.spoke(); this.yields.voiced(); }
    else if (event.type === 'pause') { if (!this.yields.holding) this.scheduler.paused(event.quietMs); } // I-250: no "嗯" of hers while she holds still in the middle of her own words
    else if (event.type === 'endpoint') { this.clock.endpoint(event.by, event.smartTurnOff); this.yields.cut(); }
    else if (event.type === 'handed-in') this.clock.handedIn();
    // sound over her only opens listening; she keeps reading. The host stops her when the
    // clip's words are a clear sentence or a stop command (electron/voice/utterance-gate.ts → VoiceCallHost.heardOverHer).
    else if (event.type === 'barge-in') { this.scheduler.reset(); this.clock.interrupted(); if (!this.yields.overHer()) this.duck.overHer(); } // batch 2: quieter, still reading
    else if (event.type === 'over-her-end') { this.duck.clipEnded(event.clip); this.yields.overEnded(); }
  }
  /** I-298: the capture left for the character who is there now: nothing held or turned down for the one who left carries over. */
  voiceMoved(event: { next?: unknown }): void { if (event.next) { this.duck.reset(); this.yields.reset(); } }
  /** I-177 batch 2: the clip over her was held (a filler, a fragment, her echo, no words): her voice comes back, she goes on. */
  overHerHeld(echo = false, other = false): void { this.duck.held(); if (other) this.yields.notYours(); else this.yields.held(echo); }
  /** I-177 batch 2: her reading was stopped in this window (a clear sentence or a stop word reached her). */
  readingStopped(): void { this.duck.stopped(); this.yields.stopped(); }
  /** The recognized text of the user's turn reached this window. */
  text(): void { this.duck.delivered(); this.yields.stopped(); if (this.inCall) { this.clock.text(); this.userSpoke = true; } } // 2026-12-14: her next reply is never ducked
  /** The first characters of her reply arrived. */
  firstChar(): void { if (this.inCall) { this.clock.firstChar(); this.scheduler.answered(); } }
  /** Her whole reply has been written. */
  replyDone(): void { if (this.inCall) { this.clock.replyDone(); if (this.userSpoke) this.bar?.firstTurnDone(); } }
  /** Her reply's reading is about to sound (loading) or sounds (true). */
  replySound(sounding: boolean): void {
    if (!this.inCall) return;
    this.scheduler.replySounding();
    if (sounding) this.clock.firstSound();
  }

  /**
   * I-258: the voice status line (below the chat) in the small window. In a call it stays quiet; the line beside the button says
   * 「在听」 or 「她在说话」 instead (src/voice/voice-call/call-status-line.ts). Returns what the status line shows.
   */
  voiceLine(message: string): string {
    const line = callStatusLine({ merge: this.inCall && this.options.windowKind === 'pet', message, herTurnText: t('voice.capture.callReading'), listeningText: t('voice.capture.listening'), // no-pet-ok: the window-kind value
      waitingText: t(message === t('voice.capture.locked') ? 'voice.capture.locked' : 'voice.capture.waiting') });
    this.voiceSaid = message;
    if (this.inCall && this.hearingLine(message)) this.listened = true;
    // 'waiting', 'opening', 'afterReply': the microphone is not open, whatever the line said before; any other line keeps what is known.
    const notOpen = message === t('voice.capture.waiting') || message === t('voice.capture.locked') || message === t('voice.capture.opening') || message === t('voice.capture.afterReply');
    const waiting = notOpen || (this.waiting && !this.hearingLine(message));
    if (this.inCall && this.waiting && !waiting) this.options.audio.sinkChanged(false); // 2026-12-23: her microphone is open, so the outputs have names now: the one of the user's list wakes here, not at her first word
    if (this.inCall && (this.waiting !== waiting || this.herTurn !== line.herTurn)) this.options.media()?.tellHearing?.(!waiting, line.herTurn);
    if (this.inCall && (this.herTurn !== line.herTurn || this.waiting !== waiting)) { this.herTurn = line.herTurn; this.waiting = waiting; this.render(); }
    return line.show;
  }

  /** A status her microphone only reports once it is open and read. */
  private hearingLine(message: string): boolean { return message === t('voice.capture.listening') || message === t('voice.capture.callReading'); }

  private render(): void {
    const on = this.view.on, live = this.live, connecting = live && !on;
    if (this.button) {
      this.button.textContent = uiText(live ? VOICE_CALL_TEXT.stop : VOICE_CALL_TEXT.start);
      this.button.classList.toggle('is-on', live); this.button.disabled = this.asking === false;
      this.button.setAttribute('aria-pressed', String(live));
    }
    const locked = on && this.view.locked === true;
    const says = uiText(CALL_SAYS_TEXT[callSays({ locked, herTurn: this.herTurn, waiting: connecting || (this.inCall ? this.waiting : on && this.view.micWaiting === true), speakerAsleep: this.view.speakerAsleep })]);
    const marked = connecting || (on && live);
    if (this.mark) { this.mark.hidden = !marked; this.mark.textContent = marked ? says : ''; this.mark.title = marked ? uiText(VOICE_CALL_TEXT.title) : ''; }
    if (this.dot) { this.dot.hidden = !on; this.dot.title = says; this.dot.setAttribute('aria-label', says); }
    this.options.onBarState?.({ inCall: this.inCall, herTurn: this.herTurn, waiting: this.inCall && this.waiting, ...(this.inCall && this.waiting && this.view.speakerAsleep ? { speakerAsleep: true as const } : {}), ...(this.inCall && locked ? { locked: true as const } : {}) }, on);
  }
}
