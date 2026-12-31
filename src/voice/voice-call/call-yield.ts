/**
 * I-250 step 1 「你一开口她先停下来听」 (the early feature 'call-listen', off by default, 2-11 and 2-10). In a call, the moment the user starts to talk over her reading she falls silent where she is: the same pause
 * feeding uses (src/voice/shared-pause.ts, owner 'listen'), so a cloud voice, her instrument voice and the system voice all hold, her mouth
 * closes with the sound and her bubble waits too. Her reply is not over. Then
 *   - it was only "嗯", half a word, her echo or nothing: a small beat (`beatMs`, by her mood), and she goes on from that very place;
 *   - the user speaks again meanwhile: she keeps waiting;
 *   - she was stopped (a stop word, or enough words): the hold goes once her reading has gone, so none of it sounds again.
 * THE HOLD ALONE NEVER ENDS A REPLY: this class has no way to stop a reading, and it always lets go by itself (`quietMs`).
 * On speakers her own echo can set it off. After `jumpy.wasted` holds for nothing in the last `jumpy.of` she stops doing it in this call, and
 * the older way (quieter, src/voice/voice-call/call-duck.ts) is back. Pure: injected pause, clock, timers.
 *
 * It also decides when the host hears what was said so far (`probe`), which is what stops her in the middle of the user's sentence.
 */
import { CALL_LISTEN_KNOBS, type CallListenKnobs } from '../../../shared/behaviors/call-listen/knobs';
import type { PausableSpeech } from '../shared-pause';

/** How a hold ended: she was stopped, she went on after hearing something, or it was for nothing. */
export type YieldEnd = 'stop' | 'resume' | 'nothing';
export interface CallYieldPorts {
  /** Her voice, the reply's reveal and her bubble (SharedPause.as('listen')); null while this window has none. */
  pause(): PausableSpeech | null;
  /** How long she waits before going on (null: the feature is off now). */
  beatMs(): number | null;
  /** To the host: she holds (true), it is over (false). */
  tell(holding: boolean): void;
  /** To her stage: she holds still, goes on, or was stopped while the user speaks (src/unbound/window-mode/window-ear-tilt.ts). */
  shown?(state: 'hold' | 'go-on' | 'stopped'): void;
  /** To the host: what was said so far; resolves once it was judged. */
  probe(): Promise<unknown>;
  now(): number;
  timers: { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void };
  knobs?: CallListenKnobs;
}
/** After her reading was stopped the hold is let go this much later: whatever was held is gone by then. */
export const RELEASE_AFTER_STOP_MS = 60;

export class CallYield {
  private since: number | null = null;
  private target: PausableSpeech | null = null;
  /** A person's voice was heard since she fell silent. */
  private spoke = false;
  private going = false;
  /** What they said last went to recognition: its verdict is on the way. */
  private handed = false;
  private timer: unknown = null;
  private nextProbe = Infinity;
  private probing = false;
  private recent: boolean[] = [];
  readonly counts = { holds: 0, stop: 0, resume: 0, nothing: 0 };
  constructor(private readonly ports: CallYieldPorts) {}

  private get knobs(): CallListenKnobs { return this.ports.knobs ?? CALL_LISTEN_KNOBS; }
  /** She is silent for the user now. */
  get holding(): boolean { return this.since !== null; }
  /** Silent long enough that nothing of her own voice is left in the room. */
  get roomQuiet(): boolean { return this.since !== null && this.ports.now() - this.since >= 250; }
  /** Too many holds for nothing in this call: she only gets quieter from now on. */
  get gaveUp(): boolean { return this.recent.filter(Boolean).length >= this.knobs.jumpy.wasted; }

  /** The user started to talk over her. False: not now (off, given up, nothing to hold), the older way decides. */
  overHer(): boolean {
    if (this.since !== null) { this.going = false; this.wait(this.knobs.hold.idleMs); return true; }
    if (this.ports.beatMs() === null || this.gaveUp) return false;
    const target = this.ports.pause();
    if (!target) return false;
    this.target = target; this.since = this.ports.now(); this.spoke = this.going = this.handed = false;
    this.nextProbe = this.since + this.knobs.probe.firstMs;
    this.counts.holds++;
    this.ports.tell(true); // before her voice goes quiet: the host must know it is a hold and not an end
    target.pause();
    this.ports.shown?.('hold');
    this.wait(this.knobs.hold.idleMs);
    return true;
  }

  /** A person's voice in this chunk: she keeps listening, and now and then the host hears what was said so far. */
  voiced(): void {
    if (this.since === null) return;
    this.spoke = true; this.going = this.handed = false;
    this.wait(this.knobs.hold.quietMs);
    const now = this.ports.now();
    if (this.probing || now < this.nextProbe) return;
    this.probing = true; this.nextProbe = now + this.knobs.probe.everyMs;
    void Promise.resolve().then(() => this.since === null ? null : this.ports.probe()).catch(() => null).then(() => { this.probing = false; });
  }

  /** What they said goes to recognition: she waits for the verdict. */
  cut(): void { if (this.since !== null && !this.going) { this.handed = true; this.wait(this.knobs.hold.verdictMs); } }

  /** Quiet again: when nothing went to recognition (a click, a cough too short to be words) she goes on. */
  overEnded(): void { if (this.since !== null && !this.going && !this.handed) this.goOn(); }

  /** It was not a sentence to her (`echo`: it was her own voice, or no words at all): she goes on after a beat, unless they speak again already. */
  held(echo = false): void { if (this.since !== null && !this.going && this.handed) { if (echo) this.spoke = false; this.goOn(); } }

  /** It is not the user speaking (a television, someone else in the room): no beat, she goes on now, however long they talk. */
  notYours(): void { if (this.since !== null) { this.spoke = false; this.resume(); } }

  /** Her reading was stopped in this window, or the user's words became a turn: nothing to go on with. */
  stopped(): void {
    if (this.since === null) return;
    const target = this.target;
    this.finish('stop');
    this.ports.timers.set(() => { if (this.target === null) target?.resume(); }, RELEASE_AFTER_STOP_MS);
  }

  /** The call ended (or another begins): let go at once, and nothing of this call's holds counts for the next. */
  reset(): void {
    this.recent = [];
    if (this.since === null) return;
    const target = this.target;
    this.clear(); this.since = null; this.target = null; this.going = false;
    this.ports.tell(false); this.ports.shown?.('go-on'); target?.resume();
  }

  private goOn(): void {
    this.going = true;
    this.clear();
    const beat = Math.max(0, this.ports.beatMs() ?? 0);
    this.timer = this.ports.timers.set(() => { this.timer = null; this.resume(); }, beat);
  }
  private resume(): void {
    const target = this.target;
    this.finish(this.spoke ? 'resume' : 'nothing');
    target?.resume();
  }
  private finish(end: YieldEnd): void {
    if (this.since === null) return;
    this.clear(); this.since = null; this.target = null; this.going = false;
    this.counts[end]++;
    this.recent = [...this.recent, end === 'nothing'].slice(-this.knobs.jumpy.of);
    this.ports.tell(false);
    this.ports.shown?.(end === 'stop' ? 'stopped' : 'go-on');
  }
  private wait(ms: number): void {
    this.clear();
    this.timer = this.ports.timers.set(() => { this.timer = null; this.goOn(); }, ms);
  }
  private clear(): void { if (this.timer !== null) { this.ports.timers.clear(this.timer); this.timer = null; } }
}
