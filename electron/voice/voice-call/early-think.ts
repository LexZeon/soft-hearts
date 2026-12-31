/**
 * I-257 「停顿时先想、说完才出声」, the host's side of a call (docs/claude/2026-12-22-i257-early-think.md; the switch 设置 callEarlyThink, off by
 * default). At the user's first short pause their window sends the whole sentence so far; it is recognized on this computer and, when it
 * holds real words, thought about already. When she speaks does not change: the reply is held until the app decides, as always, that they
 * have finished, and is used only when what they said is the same words. When they go on, everything of it is forgotten.
 *
 * This file decides when to think and when to give up; it has no text of hers and touches nothing of hers. What goes to Claude is
 * voice-leg-task.ts, what holds the answer back is electron/brain/claude-session-early.ts.
 */
import { VOICE_CALL_KNOBS } from '../../../shared/behaviors/voice-call/knobs';
import { classifyWords, countChars } from '../../../shared/behaviors/interrupt/judge';
import type { UserTone } from '../../../shared/senses';
import type { CallEarlyOutcome } from '../../../shared/voice/journal-entries';
import type { MediaOwner } from '../../../shared/foundation/runtime-state';
import { spokenWords } from '../../../shared/foundation/spoken-words';
import { validateWav } from '../../senses';
import type { PreparedVoiceLeg } from '../voice-leg-prepare';
import type { VoiceTextLeg } from '../voice-text-continuation';

/**
 * How one thought ended. 'used': she answered with it. 'spoke-on': the user went on talking. 'changed': the finished sentence, or what she
 * would be told, was not the same any more. 'late': no finished sentence came in time. 'ended': the call ended or moved to someone else.
 */
export type EarlyOutcome = CallEarlyOutcome;
export interface EarlyJournalRow { outcome: EarlyOutcome; /** From handing her the words to the end above. */ ms: number; /** How long hearing them took. */ hearMs: number; /** The call stops trying from here. */ brake?: true }

/** 16 s of 16 kHz PCM16 with its header: as long as one spoken clip gets (the window sends at most 15 s). */
const MAX_CLIP_BYTES = 44 + 16 * 16_000 * 2;

/** What decides whether she may think ahead at all. Pure, so each condition has a test that fails when it is dropped. */
export interface EarlyState {
  /** The user's switch. */
  on: boolean;
  /** This window's call is on. */
  inCall: boolean;
  /** Speech becomes words on this computer (sound never leaves it for a guess). */
  localRecognition: boolean;
  /** The screen or the camera is shared: a picture may go with the line, and it is taken when the line is finished. */
  pictures: boolean;
  /** Someone else is at the computer. */
  visitor: boolean;
  /** You are talking to someone else on the full-screen stage: these words are not for her. */
  toOther: boolean;
  /** The next line tells her where she was cut off. */
  cutToTell: boolean;
  /** The user locked the screen (electron/senses/locked-screen.ts): words recognized from now on go nowhere. */
  locked: boolean;
}
export function mayThinkEarly(state: EarlyState): boolean {
  return state.on && state.inCall && state.localRecognition && !state.pictures && !state.visitor && !state.toOther && !state.cutToTell && !state.locked;
}

/** A signal with a half-said sentence counts only from the window whose own open capture it names. */
export function fromOpenCapture(open: { sender: number; binding: { captureSessionId: string } } | null, sender: number, sessionId: unknown): boolean {
  return !!open && open.sender === sender && open.binding.captureSessionId === sessionId;
}

export interface CallEarlyPorts {
  now(): number;
  timers?: { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void };
  /** `mayThinkEarly` now, for this window. */
  allowed(owner: MediaOwner): boolean;
  /** Which call this is (another value: another call, the brake starts again). */
  call(): unknown;
  /** She could be handed a new line this very moment (VoiceChatHost.idle), and the capture it would belong to. */
  capture(owner: MediaOwner): object | null;
  /** The clip through the voiceprint check and the local recognizer; null: not the user's voice, or not to be heard now. */
  hear(owner: MediaOwner, wav: ArrayBuffer, signal: AbortSignal, current: () => boolean): Promise<{ text: string; tone: UserTone | null } | null>;
  /** Hands her the words; null when she cannot think them ahead now. */
  think(id: string, words: { text: string; tone: UserTone | null }): PreparedVoiceLeg | null;
  drop(id: string): void;
  journal(row: EarlyJournalRow): void;
  id?(): string;
}

export interface EarlyThought { readonly id: string; readonly leg: PreparedVoiceLeg }
interface OpenThought extends EarlyThought { owner: MediaOwner; call: unknown; capture: object; at: number; hearMs: number; timer: unknown }

const defaultTimers = {
  set: (callback: () => void, ms: number) => { const timer = setTimeout(callback, ms); timer.unref?.(); return timer; },
  clear: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export class CallEarlyThink {
  private hearing: AbortController | null = null;
  private thought: OpenThought | null = null;
  private callNow: unknown = undefined;
  private wasted: boolean[] = [];
  private braked = false;
  private seq = 0;
  constructor(private readonly ports: CallEarlyPorts, private readonly knobs = VOICE_CALL_KNOBS.early) {}

  /** The window heard the pause: `wav`, the whole sentence so far. Resolves when it was handed to her or not; never throws. */
  async offer(owner: MediaOwner, wav: unknown): Promise<boolean> {
    this.goOn(); // a new pause: whatever was thought before is about a shorter sentence
    try {
      const call = this.ports.call();
      if (call !== this.callNow) { this.callNow = call; this.wasted = []; this.braked = false; }
      if (this.braked || !this.ports.allowed(owner)) return false;
      const capture = this.ports.capture(owner);
      if (!capture) return false;
      const clip = validateWav(wav);
      if (clip.byteLength > MAX_CLIP_BYTES) return false;
      const hearing = this.hearing = new AbortController(), began = this.ports.now();
      const current = () => this.hearing === hearing && !hearing.signal.aborted && this.ports.capture(owner) === capture && this.ports.allowed(owner);
      let heard: Awaited<ReturnType<CallEarlyPorts['hear']>>;
      try { heard = await this.ports.hear(owner, clip, hearing.signal, current); }
      finally { if (!current()) hearing.abort(); }
      if (!heard || !current()) return false;
      this.hearing = null;
      const text = heard.text.trim();
      if (classifyWords(text).kind !== 'words' || countChars(text) < this.knobs.minChars) return false; // "嗯", a cough: nothing to think about
      const id = this.ports.id?.() ?? `early-${++this.seq}`, leg = this.ports.think(id, { text, tone: heard.tone });
      if (!leg) return false;
      const at = this.ports.now(), timer = (this.ports.timers ?? defaultTimers).set(() => { if (this.thought?.id === id) this.end('late'); }, this.knobs.ttlMs);
      this.thought = { id, leg, owner, call, capture, at, hearMs: Math.max(0, Math.round(at - began)), timer };
      return true;
    } catch { return false; }
  }

  /** The user went on talking (the window heard their voice again). */
  goOn(): void { this.stopHearing(); this.end('spoke-on'); }

  /** The call ended, or another character is in it now. */
  clear(): void { this.stopHearing(); this.end('ended'); }

  /**
   * A finished sentence is being handed to her: the thought it may take over, when it is a new line of the same words in the same capture of
   * the same call, and she may still think ahead (the switch, no picture, nobody else: `allowed`). Anything else drops it here, before
   * anything of this turn is written. Asked again right before her words are prepared: what changed while the turn was set up counts too.
   */
  claim(leg: Pick<VoiceTextLeg, 'kind' | 'merged' | 'priorUserText' | 'canonicalUserText'>, capture: object): EarlyThought | null {
    this.stopHearing();
    const thought = this.thought;
    if (!thought) return null;
    const call = this.sameCall(thought);
    if (call && thought.capture === capture && leg.kind === 'initial' && !leg.merged && !leg.priorUserText && spokenWords(leg.canonicalUserText) === spokenWords(thought.leg.text) && this.stillAllowed(thought.owner)) return thought;
    this.end(call ? 'changed' : 'ended');
    return null;
  }
  // The user's real line asks these two: a port that fails costs the thought, never the line.
  private sameCall(thought: OpenThought): boolean { try { return this.ports.call() === thought.call; } catch { return false; } }
  private stillAllowed(owner: MediaOwner): boolean { try { return this.ports.allowed(owner); } catch { return false; } }

  /** What became of the claimed one: her answer (`used`), or it did not fit after all. */
  settle(id: string, used: boolean): void { if (this.thought?.id === id) this.end(used ? 'used' : 'changed'); }

  private stopHearing(): void { this.hearing?.abort(); this.hearing = null; }

  private end(outcome: EarlyOutcome): void {
    const thought = this.thought;
    if (!thought) return;
    this.thought = null;
    (this.ports.timers ?? defaultTimers).clear(thought.timer);
    if (outcome !== 'used') try { this.ports.drop(thought.id); } catch { /* the session drops it at the next message */ }
    if (outcome !== 'ended') {
      this.wasted.push(outcome !== 'used');
      if (this.wasted.length > this.knobs.brakeOf) this.wasted.shift();
    }
    const brake = !this.braked && this.wasted.filter(Boolean).length >= this.knobs.brakeWasted;
    if (brake) this.braked = true; // this user pauses in the middle of sentences: it only costs quota here
    try { this.ports.journal({ outcome, ms: Math.max(0, Math.round(this.ports.now() - thought.at)), hearMs: thought.hearMs, ...(brake ? { brake: true as const } : {}) }); } catch { /* a record only */ }
  }
}
