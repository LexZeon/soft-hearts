/**
 * Her reading goes on when she goes out to the full screen, and when she comes home (trial of f25fe70bf, B7;
 * docs/claude/2026-12-26-night-readon.md). Until then either way ended what she was reading; her words stayed, her voice stopped half way.
 *
 * Nothing about what may be read changes: a sentence is still read only while the bubble she is at shows this reply (I-165). Only the bubble
 * changes hands: going out, the words the small window's bubble had are put into her full-screen bubble and the rest follows her voice there
 * (electron/unbound/bubble-hold.ts `takeOver`); coming home, the small window's bubble has kept up with her voice all along and is shown again.
 * The sentence being heard plays through; the one whose proof was being waited for is proven on the new bubble (electron/wiring/voice-wiring.ts).
 *
 * It ends as before (`changed` says false) when there is nothing to go on with: you pressed stop, she is another character now (the plan is
 * gone then), a call is on, the one speaking is someone else on the stage, or she is not to be seen where she went.
 */
import type { UnboundState } from '../../shared/unbound/scene';

/** The reply her voice is at (electron/voice/completed-reply-speech.ts readingNow). */
export interface ReadingNow {
  id: string;
  /** What of it is written so far. */
  text: string;
  /** The last sentence that sounded (or had nothing to say); -1: none yet. `ended`: that one is over. */
  heard: number;
  ended: boolean;
  /** It is written to its end. */
  done: boolean;
  /** Her bubble shows each sentence as it sounds. */
  follows: boolean;
}
/** `shown`: how many characters her last bubble had out. */
export interface ReadingToTakeOver extends ReadingNow { shown: number }

export interface ReadOnPorts {
  on(): boolean;
  reading(): ReadingNow | null;
  /** The reply is hers, not someone else's on the stage. */
  hers(id: string): boolean;
  inCall(): boolean;
  /** A sentence sounds now. */
  sounding(): boolean;
  /** She can be seen where she is now. */
  here(): boolean;
  /** What the small window's bubble holds. */
  smallWords(): string;
}
/** Her full screen: its bubble, and her mouth there. */
export interface FullScreenVoice { takeOver(reading: ReadingToTakeOver): boolean; speaking(on: boolean): void }

export class ReadOn {
  private state: UnboundState = 'normal';
  constructor(private readonly ports: ReadOnPorts) {}

  private going(): ReadingNow | null {
    try {
      if (!this.ports.on() || this.ports.inCall()) return null;
      const reading = this.ports.reading();
      return reading && this.ports.hers(reading.id) ? reading : null;
    } catch { return null; }
  }

  /** The small window goes away only because she goes out, and she is reading: its bubble keeps its words and her reading is not ended. */
  leaving(): boolean { return this.state !== 'normal' && this.going() !== null; }

  /** She is going out, is out, or is home. True: what she reads goes on. */
  changed(state: UnboundState, out: FullScreenVoice | null): boolean {
    this.state = state;
    const reading = this.going();
    if (!reading) return false;
    if (state === 'entering') return true; // still in the small window
    if (state === 'normal') return this.ports.here();
    if (!out) return false;
    if (reading.text) { // nothing written yet: its first words open the bubble themselves
      const words = this.ports.smallWords();
      if (!out.takeOver({ ...reading, shown: reading.text.startsWith(words) ? words.length : 0 })) return false;
    }
    if (this.ports.sounding()) out.speaking(true); // her mouth: the voice says only when it starts and stops
    return true;
  }
}
