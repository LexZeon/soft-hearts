/**
 * T is held while she reads aloud (docs/claude/2026-12-27-voice-walk.md, 1). Holding T is the user saying "I am talking now", so she falls silent
 * at once, where she is: the pause feeding uses (./shared-pause.ts, owner 'talk'), for every voice of hers, also one that has not sounded yet or
 * the next sentence of the same reply. Her reply is not over by that. When T comes up
 *   - nothing was said (a tap): she goes on from that very place, at once;
 *   - something was said: she waits for what the host makes of it. A sentence, or a stop word: her reading was stopped there, nothing to go on with.
 *     A word or two, no words, her own voice: a small beat, and she goes on.
 * Who may stop her is not decided here (electron/voice/utterance-gate.ts), and this can never end a reply: it only holds, and always lets go by
 * itself (`VERDICT_MS`). In a call there is no T (./voice-call/call-yield.ts is the same courtesy there).
 */
import type { PausableSpeech } from './shared-pause';

/** Longest she waits for the host's word about what was said; later words still stop her as she reads. */
export const VERDICT_MS = 8_000;
/** What was said was not for stopping her: this long, and she goes on. */
export const TALK_BEAT_MS = 320;
/** After her reading was stopped the hold is let go this much later: whatever was held is gone by then. */
export const TALK_RELEASE_MS = 60;
/** The host and the other window are told again this often while she holds; each lets go by itself when it hears nothing for a while (`TALK_LOST_MS`; electron/voice/talk-over.ts). */
export const TALK_AGAIN_MS = 2_000;
export const TALK_LOST_MS = 6_000;

export interface TalkTimers { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void }
export interface TalkYieldPorts {
  /** She reads aloud at all. */
  on(): boolean;
  /** Her voice, the reply's reveal and her bubble in this window (SharedPause.as('talk')); null while it has none. */
  pause(): PausableSpeech | null;
  /** To the host: she holds for T (true), it is over (false). Said before her voice goes quiet: it must know it is a hold and not an end. Repeated while she holds. */
  tell(holding: boolean): void;
  /** To the other window, which may be the one reading; repeated while she holds. */
  others(holding: boolean): void;
  /** To her stage: she listens, goes on, or was stopped. */
  shown?(state: 'hold' | 'go-on' | 'stopped'): void;
  /** How long her sound is on its way to the room (ms, as the device says). */
  delayMs?(): number;
  timers: TalkTimers;
}

export class TalkYield {
  private target: PausableSpeech | null = null;
  private held = false;
  private down = false;
  private showing = false;
  /** Clips whose verdict is on its way. */
  private waiting = 0;
  private timer: unknown = null;
  private again: unknown = null;
  constructor(private readonly ports: TalkYieldPorts) {}

  /** She is silent for the one who holds T. */
  get holding(): boolean { return this.held; }

  /** How long her sound goes on in the room after she fell silent, as far as the device tells; 0: it does not. */
  get delayMs(): number { try { const ms = this.ports.delayMs?.() ?? 0; return ms > 0 ? ms : 0; } catch { return 0; } }

  /** T went down. */
  begin(): void {
    if (!this.held && !this.ports.on()) return;
    this.down = true; this.clear();
    if (this.held) return;
    this.held = true; this.waiting = 0;
    this.ports.tell(true);
    this.repeat();
    this.target = this.ports.pause(); this.target?.pause();
  }
  /** Held long enough not to be a tap. */
  listening(): void { if (this.held && !this.showing) { this.showing = true; this.ports.shown?.('hold'); } }
  /** A clip went to recognition. */
  sent(): void { if (this.held) this.waiting++; }
  /** T came up. */
  end(): void {
    if (!this.down) return;
    this.down = false;
    if (!this.held) return;
    if (this.waiting) this.wait(VERDICT_MS, 'go-on'); else this.goOn('go-on');
  }
  /** What the host made of a clip: `words`, it went to her as a line of the user's. */
  verdict(words: boolean): void {
    if (!this.held) return;
    this.waiting = Math.max(0, this.waiting - 1);
    if (!this.down && !this.waiting) this.wait(words ? TALK_RELEASE_MS : TALK_BEAT_MS, words ? 'stopped' : 'go-on');
  }
  /** Her reading was stopped in this window. While T is down she stays silent: what she says next would be over the user too. */
  stopped(): void { if (this.held && !this.down) this.wait(TALK_RELEASE_MS, 'stopped'); }
  /** Voice input went off, or a call began: she goes on. */
  drop(): void { this.down = false; if (this.held) this.goOn('go-on'); }

  private goOn(state: 'go-on' | 'stopped'): void {
    this.clear();
    if (this.again !== null) { this.ports.timers.clear(this.again); this.again = null; }
    this.held = false; this.waiting = 0;
    const target = this.target; this.target = null;
    this.ports.tell(false); this.ports.others(false);
    target?.resume();
    if (this.showing) { this.showing = false; this.ports.shown?.(state); }
  }
  private wait(ms: number, state: 'go-on' | 'stopped'): void { this.clear(); this.timer = this.ports.timers.set(() => { this.timer = null; this.goOn(state); }, ms); }
  private repeat(): void { this.ports.others(true); this.again = this.ports.timers.set(() => { if (this.held) { this.ports.tell(true); this.repeat(); } }, TALK_AGAIN_MS); }
  private clear(): void { if (this.timer !== null) { this.ports.timers.clear(this.timer); this.timer = null; } }
}

/** The other side of `others`: T is held in that window, and this one may be reading. A window that goes away without a word does not keep her silent. */
export class TalkHeldElsewhere {
  private timer: unknown = null;
  private target: PausableSpeech | null = null;
  constructor(private readonly pause: () => PausableSpeech | null, private readonly timers: TalkTimers) {}
  receive(holding: unknown): void {
    if (typeof holding !== 'boolean') return;
    if (this.timer !== null) { this.timers.clear(this.timer); this.timer = null; }
    if (!holding) { const target = this.target; this.target = null; target?.resume(); return; }
    if (!this.target) { this.target = this.pause(); this.target?.pause(); }
    this.timer = this.timers.set(() => { this.timer = null; this.receive(false); }, TALK_LOST_MS);
  }
}
