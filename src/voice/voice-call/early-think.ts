/**
 * I-257 「停顿时先想、说完才出声」, the window's side (docs/claude/2026-12-22-i257-early-think.md; only in a call whose view says `early`): counts the quiet
 * inside the user's sentence. At `quietMs` it hands the host the sentence so far, once; when the user makes a sound again it says that
 * guess is over. When the sentence ends is decided elsewhere (turn-end.ts), exactly as before: this file cannot end it.
 */
import type { VoiceCallKnobs } from '../../../shared/behaviors/voice-call/knobs';

/** As much of the sentence as one spoken clip carries (src/senses/voice-pcm.ts cuts at 15 s). */
export const EARLY_AUDIO_SECONDS = 15;

export interface EarlyThinkPorts {
  /** The sentence so far as the recognizer gets it (16 kHz WAV), or null. */
  clip(): ArrayBuffer | null;
  /** She is silent and this microphone is being listened to. */
  open(): boolean;
  send(early: ArrayBuffer | null): void;
}

export class EarlyThinkWatch {
  private quiet = 0;
  private sent = false;
  constructor(private quietMs: number, private readonly ports: EarlyThinkPorts) {}

  /** The watch of a call with `knobs`, or none (null). A guess that is out when it goes is over. */
  static keep(now: EarlyThinkWatch | null, knobs: VoiceCallKnobs | null, ports: () => EarlyThinkPorts): EarlyThinkWatch | null {
    if (!knobs) { now?.over(); return null; }
    if (now) { now.quietMs = knobs.early.quietMs; return now; }
    return new EarlyThinkWatch(knobs.early.quietMs, ports());
  }

  /** One chunk, as the turn judge gets it: `voiced`, whether a sentence is being collected (`inTurn`), its length. */
  chunk(voiced: boolean, inTurn: boolean, ms: number): void {
    if (voiced || !inTurn) { this.over(); return; }
    this.quiet += ms;
    if (this.sent || this.quiet < this.quietMs || !this.ports.open()) return;
    const clip = this.ports.clip();
    if (!clip) return;
    this.sent = true;
    this.ports.send(clip);
  }

  /** The sentence was cut and goes to the host whole: the guess waits there for it. */
  cut(): void { this.sent = false; this.quiet = 0; }

  private over(): void { const sent = this.sent; this.cut(); if (sent) this.ports.send(null); }
}
