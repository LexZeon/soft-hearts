/**
 * I-250 「打电话时更会听」, the host's side (docs/claude/2026-12-23-call-overhaul.md; the early feature 'call-listen', off by default). While
 * she is speaking in a call and the user starts to talk, the call's window has her hold still (src/voice/voice-call/call-yield.ts) and sends
 * what was said so far now and then. Here it is recognized on this computer and judged by the same rule as a finished clip
 * (shared/behaviors/interrupt/judge.ts, `attentive`): a stop word, or enough characters that are not her own echo, stops her at once, in
 * the middle of the user's sentence.
 *
 * THE WORDS HEARD HERE GO NOWHERE: they are judged and dropped. Nothing of them is shown, kept, sent to her or written to the journal (only
 * how many characters, as for a finished clip). What she gets is the sentence recognized whole when the user has finished, as always.
 */
import { INTERRUPT_KNOBS } from '../../../shared/behaviors/interrupt/knobs';
import { echoMatch, judgeUtterance, type GateNumbers, type InterruptBy } from '../../../shared/behaviors/interrupt/judge';
import type { MediaOwner } from '../../../shared/foundation/runtime-state';
import { validateWav } from '../../senses';

/** A window that went away without saying she goes on again: her hold is over by itself. */
export const OVER_HER_HOLD_MS = 30_000;
/** The sentence that stopped her is finished within this long; a later clip is judged on its own. */
export const OVER_HER_CUT_MS = 20_000;
const MAX_CLIP_BYTES = 480_044;

export interface OverHerState {
  /** 「打电话时更会听」 is on. */
  on: boolean;
  /** This window's call is on. */
  inCall: boolean;
  /** Speech becomes words on this computer: a sentence that is not finished never leaves it. */
  localRecognition: boolean;
  /** The user locked the screen: nothing said before it is judged any more. */
  locked: boolean;
}
export const mayListenOver = (state: OverHerState): boolean => state.on && state.inCall && state.localRecognition && !state.locked;

export interface OverHerPorts {
  now(): number;
  /** `mayListenOver` for this window now. */
  allowed(owner: MediaOwner): boolean;
  /** Which talk this is: another one in the next call, and when somebody else took this one over (a character switch). */
  call(): unknown;
  /** Her voice is sounding now (as the gate reads it), before this file's own hold. */
  herVoice(): boolean;
  /** What she is saying, for the echo check. */
  herText(): string;
  /** Someone else is speaking (只认你的声音): she does not wait for them. */
  notYours(owner: MediaOwner): void;
  /** The clip through the voiceprint check and the local recognizer's background lane; null: not the user's voice. */
  hear(wav: ArrayBuffer, signal: AbortSignal, current: () => boolean): Promise<string | null>;
  /** She stops now: the interruption is counted and marked where her voice was (no words go with it), and her reading ends. */
  stop(owner: MediaOwner, by: InterruptBy, numbers: GateNumbers): void;
}

export class CallOverHer {
  private held: { owner: MediaOwner; call: unknown; at: number } | null = null;
  private cut: { owner: MediaOwner; call: unknown; at: number; herText: string } | null = null;
  private hearing: AbortController | null = null;
  constructor(private readonly ports: OverHerPorts) {}

  /** The window's word: true, she holds still for the user; false, she goes on or was stopped; a WAV, what was said so far. Never throws. */
  async signal(owner: MediaOwner, value: unknown): Promise<boolean> {
    try {
      if (value === false) { this.held = null; this.hearing?.abort(); return true; }
      if (!this.ports.allowed(owner)) return false;
      if (value === true) {
        if (!this.ports.herVoice() && !this.holds(owner)) return false;
        this.held = { owner, call: this.ports.call(), at: this.ports.now() }; this.cut = null;
        return true;
      }
      return await this.soFar(owner, value);
    } catch { return false; }
  }

  /** She holds still for this window's user: her reply is not over, so a clip is still said over her although no sound comes. */
  holds(owner?: MediaOwner): boolean {
    const held = this.held;
    return !!held && (owner === undefined || held.owner === owner) && held.call === this.ports.call() && this.ports.now() - held.at < OVER_HER_HOLD_MS && this.ports.allowed(held.owner);
  }

  /** The finished clip of the sentence that stopped her already: only her own echo is still held back. Null: no such sentence is open. Asked once. */
  finished(owner: MediaOwner, text: string): 'pass' | { match: number } | null {
    const cut = this.cut;
    this.cut = null;
    if (!cut || cut.owner !== owner || cut.call !== this.ports.call() || this.ports.now() - cut.at > OVER_HER_CUT_MS) return null;
    const match = echoMatch(text, cut.herText);
    return match >= INTERRUPT_KNOBS.echoMatchRatio ? { match: Math.round(match * 100) / 100 } : 'pass';
  }

  private async soFar(owner: MediaOwner, value: unknown): Promise<boolean> {
    if (this.hearing || this.cut || !this.holds(owner)) return false; // one at a time: a busy computer simply skips one
    const wav = validateWav(value);
    if (wav.byteLength > MAX_CLIP_BYTES) return false;
    const hearing = this.hearing = new AbortController(), held = this.held;
    const current = () => this.hearing === hearing && !hearing.signal.aborted && this.held === held && this.holds(owner);
    try {
      const text = await this.ports.hear(wav, hearing.signal, current);
      if (text === null && current()) { this.held = null; this.ports.notYours(owner); }
      if (!text || !current()) return false;
      const herText = this.ports.herText();
      const verdict = judgeUtterance({ text, levels: null, overHer: true, continuous: true, herText, attentive: true });
      if (!verdict.pass || !verdict.interrupt) return false;
      this.held = null;
      this.cut = { owner, call: this.ports.call(), at: this.ports.now(), herText };
      this.ports.stop(owner, verdict.interrupt, { chars: verdict.chars, match: verdict.match });
      return true;
    } finally { if (this.hearing === hearing) this.hearing = null; }
  }
}
