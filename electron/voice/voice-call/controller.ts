/**
 * I-091 step 1: the host's call state. A call is a mode on top of
 * voice input: it turns voice input on for its window when needed (the user's own start: the button, her chat card, or the
 * user's own Claude after the dialog), keeps her Claude process warm, and ends at once when voice input goes off, she falls
 * asleep, the window leaves the screen, or (only when the user chose a time, I-298; the default is never) nobody spoke for that long.
 * Switching character does not end it (`moved`; electron/voice/voice-handover.ts). Ending is always direct and never needs consent.
 * Electron-free: electron/main.ts wires the ports; tests pass fakes.
 */
import type { VoiceRefusal } from '../../../shared/foundation/runtime-state';
import { runMs, sinceMs } from '../../../shared/foundation/run-clock';
import { CALL_NOT_STARTED, VOICE_CALL_OFF, VOICE_CALL_TEXT, type CallFillerStatus, type VoiceCallEndReason, type VoiceCallOwner, type VoiceCallVia, type VoiceCallLive, type VoiceCallView } from '../../../shared/voice/voice-call';

export interface VoiceCallTimers { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void }
export interface VoiceCallPorts {
  now(): number;
  timers?: VoiceCallTimers;
  /** Voice input now: on, and which window owns it. */
  voiceInput(): { on: boolean; owner: VoiceCallOwner | null };
  /**
   * Turns voice input on for this window (the same host path as its own switch); resolves true when it is on for it now, else why not (false: no
   * reason known). `wanted` false: the call ended while this was waiting, and the microphone is not opened any more.
   */
  turnOnVoice(owner: VoiceCallOwner, wanted: () => boolean): Promise<boolean | VoiceRefusal> | boolean | VoiceRefusal;
  /** Turns voice input off (only when the call turned it on). */
  turnOffVoice(owner: VoiceCallOwner): void;
  /**
   * The user hung up a call that was on: her voice stops, whoever's the microphone was. No other end of a call stops it, and neither does
   * hanging up while it is still connecting: nothing was said in it, what she reads then is from the chat. Absent: nothing.
   */
  hungUp?(): void;
  /** The window is on screen (visible, not minimised; her companion window hidden only because she is out in Unbound counts). */
  windowShown(owner: VoiceCallOwner): boolean;
  /** Unbound v1 step 3: she is out in Unbound (her companion window hidden because of it). Absent: never. */
  out?(): boolean;
  /** Unbound v1 step 3: with no call on, the window listening for her name (null: none). Absent: never. */
  wake?(): VoiceCallOwner | null;
  /** She is asleep or falling asleep. */
  asleep(): boolean;
  /** The filler clips for the current voice (null while unknown). */
  fillers(): CallFillerStatus | null;
  /**
   * I-298: how long (ms) nobody may speak before the call hangs up by itself; null or absent: never. Read at every check, so a change
   * of the setting reaches a call already on.
   */
  silenceHangUpMs?(): number | null;
  /** What else the call's window goes by while it is on (a change is published at the next check). Absent: nothing. */
  live?(): VoiceCallLive;
  /** Keep her Claude process from idling out while the call is on, and start one now if none is ready. */
  keepWarm(on: boolean): void;
  publish(view: VoiceCallView): void;
  /** Numbers and closed categories only (shared/memory/journal.ts 'voice-call'). */
  journal?(entry: { event: 'start'; via: VoiceCallVia } | { event: 'end'; reason: VoiceCallEndReason; seconds: number; turns: number; bargeIns: number }): void;
}

export { CALL_NOT_STARTED };
const CALL_CANNOT_START: Partial<Readonly<Record<VoiceCallEndReason, string>>> = Object.freeze({ hidden: '请先让这个窗口显示出来，再打电话。', asleep: '她睡着了，先别打电话吧。' });
/** How often the call re-checks the ways it ends (voice input, sleep, the window, the long silence). */
export const VOICE_CALL_TICK_MS = 1000;

/**
 * After the computer wakes, a microphone or recognition that dies within this long died of the sleep (a fallback: the devices come back
 * a few seconds after `resume`, and nothing says which failure the sleep caused).
 */
export const CALL_RESUME_GRACE_MS = 30_000;
/** Ends a sleeping computer can cause by itself. */
const SLEEP_CAUSED: ReadonlySet<VoiceCallEndReason> = new Set(['mic', 'mic-missing', 'mic-busy', 'mic-silent', 'mic-failed', 'mic-changed', 'speaker-asleep', 'capture', 'recognition', 'reply']);

export class VoiceCallController {
  private state: { owner: VoiceCallOwner; since: number; startedRun: number; heardAt: number; heardRun: number; turnedOn: boolean; turns: number; bargeIns: number; sleptAt?: number; wokeAt?: number } | null = null;
  /** Why the microphone is being closed right now (`because`). */
  private cause: VoiceCallEndReason | null = null;
  private ended: VoiceCallEndReason | null = null;
  /** The ended call's own window, while it is off screen: it could not say why yet (the view's `away`). */
  private away: VoiceCallOwner | null = null;
  private tick: unknown = null;
  private starting: Promise<VoiceCallView> | null = null;
  /** The start whose microphone is on its way (`ended`: it was hung up before it was there, and why); null: none, or that one has ended. */
  private opening: { owner: VoiceCallOwner; ended: VoiceCallEndReason | null } | null = null;
  /** The `out` the windows were last told (a change is published at the next check). */
  private toldOut = false;
  /** The `live` part the windows were last told. */
  private toldLive = '{}';
  /** The listening-for-her-name window the windows were last told (a change is published at the next check). */
  private toldWake: VoiceCallOwner | null = null;
  private readonly timers: VoiceCallTimers;
  constructor(private readonly ports: VoiceCallPorts) {
    this.timers = ports.timers ?? { set: (callback, ms) => { const handle = setTimeout(callback, ms); (handle as { unref?: () => void }).unref?.(); return handle; }, clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) };
  }

  get on(): boolean { return this.state !== null; }
  get owner(): VoiceCallOwner | null { return this.state?.owner ?? null; }
  /** This call opened the microphone, so hanging up closes it (false: it was on before the call, or there is no call). */
  get openedMicrophone(): boolean { return this.state?.turnedOn === true; }
  /** When the call that is on began (null: none): which call it is. */
  get since(): number | null { return this.state?.since ?? null; }
  /** A start is under way and has not been hung up: the windows offer 「挂断」 for it. */
  get connecting(): boolean { return !this.state && this.opening !== null; }

  view(): VoiceCallView {
    const state = this.state;
    if (!state) {
      const wake = this.wakeOwner(), connecting = this.opening?.owner;
      return { ...VOICE_CALL_OFF, ended: connecting ? null : this.ended, ...(connecting ? { connecting } : {}), ...(this.away ? { away: this.away } : {}), ...(wake ? { wake } : {}) };
    }
    let fillers: CallFillerStatus | null = null;
    try { fillers = this.ports.fillers(); } catch { fillers = null; }
    return { on: true, owner: state.owner, since: state.since, ended: null, fillers, ...(this.isOut() ? { out: true as const } : {}), ...this.live() };
  }

  private live(): VoiceCallLive { try { return this.ports.live?.() ?? {}; } catch { return {}; } }
  private isOut(): boolean { try { return this.ports.out?.() === true; } catch { return false; } }
  private wakeOwner(): VoiceCallOwner | null { try { const owner = this.ports.wake?.() ?? null; return owner === 'pet' || owner === 'controls' ? owner : null; } catch { return null; } }

  /** The view this window asks for as it starts. A call that ended with its page before is told once, to its next page. */
  viewFor(owner: VoiceCallOwner): VoiceCallView {
    const view = this.view();
    if (this.ended === 'page-gone' && this.away === owner) this.away = null;
    return view;
  }

  /**
   * Starts a call in this window. The caller already has the user's consent (their own button or chat card, or the dialog
   * for the user's own Claude). Throws a Chinese reason when it cannot start; never starts half-way.
   */
  start(owner: VoiceCallOwner, via: VoiceCallVia): Promise<VoiceCallView> {
    if (owner !== 'pet' && owner !== 'controls') return Promise.reject(Error('通话窗口不正确。'));
    if (via === 'name' && this.wakeOwner() !== owner) return Promise.reject(Error('没有在听她的名字。')); // Unbound v1 step 3: only the listening window, only while it listens
    if (this.state) return Promise.resolve(this.view()); // already on (in whichever window owns the microphone)
    if (this.opening && this.starting) return this.starting;
    const opening: NonNullable<VoiceCallController['opening']> = this.opening = { owner, ended: null }, before = this.starting; // `before`: one hung up whose microphone is not settled yet
    const run = (async () => {
      if (before) await before.catch(() => {});
      if (opening.ended) return this.notStarted(opening.ended);
      if (!this.ports.windowShown(owner)) throw Error(CALL_CANNOT_START.hidden);
      if (this.ports.asleep()) throw Error(CALL_CANNOT_START.asleep);
      // Voice input already on (hold T): the call uses that same microphone and window, and hanging up leaves it on as it was.
      const was = this.ports.voiceInput(), already = was.on && was.owner !== null;
      let on: boolean | VoiceRefusal;
      try { on = already || await this.ports.turnOnVoice(owner, () => !opening.ended); }
      catch (error) { this.closeMicrophone(null); throw error; } // privacy: whatever threw, a call that did not start leaves no microphone open
      if (!already) {
        this.checkOpening();
        if (opening.ended) { if (on === true) this.closeMicrophone(null); return this.notStarted(opening.ended); }
      }
      if (on !== true) throw Error(on ? CALL_NOT_STARTED[on] : '麦克风没有打开，通话没有开始。');
      const voice = this.ports.voiceInput();
      if (!voice.on || !voice.owner) throw Error('麦克风没有打开，通话没有开始。');
      const now = this.ports.now(), startedRun = runMs();
      this.state = { owner: voice.owner, since: now, startedRun, heardAt: now, heardRun: startedRun, turnedOn: !already, turns: 0, bargeIns: 0 };
      this.opening = null;
      this.ended = null; this.away = null;
      try { this.ports.keepWarm(true); } catch { /* a cold first reply is slower, not wrong */ }
      this.schedule();
      try { this.ports.journal?.({ event: 'start', via }); } catch { /* record only */ }
      this.publish();
      return this.view();
    })();
    this.starting = run;
    // Told at once, so every window can hang it up (not when it is on already, or cannot start at all).
    if (this.opening === opening && this.startable(owner)) this.publish();
    return run.finally(() => {
      if (this.starting === run) this.starting = null;
      if (this.opening === opening) { this.opening = null; this.publish(); } // it did not come to a call: 「打电话」 again
    });
  }

  private startable(owner: VoiceCallOwner): boolean { try { return this.ports.windowShown(owner) && !this.ports.asleep(); } catch { return false; } }
  /** What a start that ended before its microphone was there comes to: the user hung up themselves (nothing to say), or why it did not start. */
  private notStarted(reason: VoiceCallEndReason): VoiceCallView {
    if (reason === 'user' || reason === 'quit') return this.view();
    throw Error(CALL_CANNOT_START[reason] ?? VOICE_CALL_TEXT.ended[reason]);
  }
  /** While the microphone is on its way: she fell asleep, or the window left the screen. It ends there, also when that is over again before the microphone answers. */
  private checkOpening(): void {
    const opening = this.opening;
    if (!opening) return;
    try { if (!this.ports.windowShown(opening.owner)) this.stop('hidden'); else if (this.ports.asleep()) this.stop('asleep'); } catch { this.stop('voice-off'); }
  }
  /** This window's page is gone: a call it asked for does not start in the next one (one already on ends with its microphone). */
  pageGone(owner: VoiceCallOwner): void { if (this.opening?.owner === owner) this.stop('page-gone'); }
  /** Closes the microphone the call opened (`owner`: only while it is still that window's). */
  private closeMicrophone(owner: VoiceCallOwner | null): void {
    try { const voice = this.ports.voiceInput(); if (voice.on && voice.owner && (!owner || voice.owner === owner)) this.ports.turnOffVoice(voice.owner); } catch { /* the window shows its own state */ }
  }

  /** Ends the call now (always allowed). The microphone goes back to how it was before the call. */
  stop(reason: VoiceCallEndReason): VoiceCallView {
    const state = this.state, opening = this.opening;
    if (!state && opening) { // hung up before the microphone was there: no window saw a call, the start under way finds this and closes what it opened. Her voice is left alone (`hungUp`)
      opening.ended = this.ended = reason; this.opening = null;
      this.away = reason === 'page-gone' || this.offScreen(opening.owner) ? opening.owner : null;
      this.publish(); // every window's button is 「打电话」 again
    }
    if (!state) return this.view();
    reason = this.sleepReason(state, reason);
    this.state = null; this.ended = reason;
    this.away = reason === 'page-gone' || this.offScreen(state.owner) ? state.owner : null;
    if (this.tick !== null) { this.timers.clear(this.tick); this.tick = null; }
    try { this.ports.keepWarm(false); } catch { /* idle closes it later as before */ }
    // Hanging up stops her, also on a microphone that was on before the call (2026-12-24; before the microphone closes).
    if (reason === 'user') try { this.ports.hungUp?.(); } catch { /* the call is over all the same */ }
    // The call opened the microphone: hanging up closes it. Voice input that was on before (hold T) stays as it was.
    if (state.turnedOn) this.closeMicrophone(state.owner);
    try {
      this.ports.journal?.({ event: 'end', reason, seconds: Math.max(0, Math.round((runMs() - state.startedRun) / 1000)), turns: state.turns, bargeIns: state.bargeIns });
    } catch { /* record only */ }
    this.publish();
    return this.view();
  }

  /**
   * Runs `action`, which may close the call's microphone, knowing why: a call that ends inside it ends for `reason`, not as "voice
   * input off". The outermost cause wins (the first thing that happened). No cause: the action alone.
   */
  because<T>(reason: VoiceCallEndReason | undefined, action: () => T): T {
    const outer = this.cause;
    this.cause = outer ?? reason ?? null;
    try { return action(); } finally { this.cause = outer; if (reason && this.opening) this.stop(reason); }
  }

  /** The computer is going to sleep, and is back. Neither ends a call by itself. */
  suspended(): void { if (this.state) { this.state.sleptAt = this.ports.now(); delete this.state.wokeAt; } }
  resumed(): void { if (this.state?.sleptAt !== undefined) this.state.wokeAt = this.ports.now(); }
  private sleepReason(state: NonNullable<VoiceCallController['state']>, reason: VoiceCallEndReason): VoiceCallEndReason {
    if (state.sleptAt === undefined) return reason;
    // A silence is the sleep's only when its time ran out during the sleep (no wake told yet: this is the first check after it).
    if (reason === 'silence') { const limit = this.silenceLimit(), due = limit === null ? null : state.heardAt + limit; return due !== null && due > state.sleptAt && due <= (state.wokeAt ?? this.ports.now()) ? 'suspend' : reason; }
    return SLEEP_CAUSED.has(reason) && (state.wokeAt === undefined || this.ports.now() - state.wokeAt < CALL_RESUME_GRACE_MS) ? 'suspend' : reason;
  }

  /**
   * I-298: her character changed and the call goes on. The microphone stays open for this call only: voice input that was on before it
   * belonged to the character who left (outside a call a switch turns it off), so hanging up closes the microphone.
   */
  moved(): void { if (this.state) this.state.turnedOn = true; }

  /** The user spoke (a verified speech start in the call's window): the long-silence clock restarts; a sleep before it is behind. */
  heard(): void { if (this.state) { this.restartSilence(this.state); delete this.state.sleptAt; delete this.state.wokeAt; } }
  /** One user turn in this call (an utterance handed over). */
  turn(): void { if (this.state) { this.state.turns++; this.restartSilence(this.state); } }
  /** The user talked over her reading. */
  bargeIn(): void { if (this.state) { this.state.bargeIns++; this.restartSilence(this.state); } }
  /** Her reply started sounding: she is talking, so the silence is not long yet. */
  spoke(): void { if (this.state) this.restartSilence(this.state); }
  private restartSilence(state: NonNullable<VoiceCallController['state']>): void { state.heardAt = this.ports.now(); state.heardRun = runMs(); }

  /** Re-checks every way the call ends (also run by the tick); returns the reason it ended, if it did. */
  check(): VoiceCallEndReason | null {
    const state = this.state;
    if (!state) {
      this.checkOpening();
      const back = this.away !== null && this.ended !== 'page-gone' && !this.offScreen(this.away); // a page that is gone is not back by being on screen: its next one asks (viewFor)
      if (back) this.away = null;
      if (back || this.wakeOwner() !== this.toldWake) this.publish(); // the ended call's window is back; listening for her name began or ended (Unbound v1 step 3)
      return null;
    }
    let reason: VoiceCallEndReason | null = null;
    try {
      const voice = this.ports.voiceInput();
      // The screen first: hiding a window also closes its microphone, and the hiding is the cause. Her window's check is "she is
      // shown", so a control window's call that fails while she is shown lost its own window.
      // no-pet-ok: the call owner value the voice-call host uses for her window
      if (!this.ports.windowShown(state.owner)) reason = state.owner === 'controls' && this.ports.windowShown('pet') ? 'controls-hidden' : 'hidden';
      else if (!voice.on || voice.owner !== state.owner) reason = this.cause ?? 'voice-off';
      else if (this.ports.asleep()) reason = 'asleep';
      else { const limit = this.silenceLimit(); if (limit !== null && sinceMs(state.heardRun, state.heardAt, runMs(), this.ports.now()) >= limit) reason = 'silence'; }
    } catch { reason = 'voice-off'; }
    if (reason) this.stop(reason);
    else if (this.isOut() !== this.toldOut || JSON.stringify(this.live()) !== this.toldLive) this.publish(); // she went out or came back: the call's window learns where her reply shows
    return reason;
  }

  private offScreen(owner: VoiceCallOwner): boolean { try { return !this.ports.windowShown(owner); } catch { return false; } }

  /** I-298: the silence that ends the call now (ms), or null for never; a port that throws or answers nonsense means never. */
  private silenceLimit(): number | null {
    try { const limit = this.ports.silenceHangUpMs?.(); return typeof limit === 'number' && Number.isFinite(limit) && limit > 0 ? limit : null; } catch { return null; }
  }

  /** The filler status changed (voice or cache): tell the windows. */
  refresh(): void { if (this.state) this.publish(); }

  dispose(): void { this.stop('quit'); }

  private schedule(): void {
    if (this.tick !== null) this.timers.clear(this.tick);
    this.tick = this.timers.set(() => { this.tick = null; if (!this.state) return; if (!this.check()) this.schedule(); }, VOICE_CALL_TICK_MS);
  }
  private publish(): void { const view = this.view(); this.toldOut = view.out === true; this.toldLive = view.on ? JSON.stringify(this.live()) : '{}'; this.toldWake = view.wake ?? null; try { this.ports.publish(view); } catch { /* a closed window */ } }
}
