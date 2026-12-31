/**
 * T is held while she reads aloud (docs/claude/2026-12-27-voice-walk.md, 1): the host's side. The window makes her fall silent (src/voice/talk-yield.ts)
 * and says so here, because a paused voice sounds like a finished one: without this a word or two said over her would be an ordinary turn and end
 * her reply, against the rule for talking over her (three characters, or a stop word). It holds no sound and no words, and only for the capture that is open.
 */
export interface TalkOverPorts {
  /** The open capture (null: none): a hold of an older one counts for nothing. */
  capture(): string | null;
  /** She is reading aloud, between two sentences of it, or about to begin. */
  reading(): boolean;
  /** What she is reading, as far as it is known, for the echo check. */
  text(): string;
  now?(): number;
}
/** The window says it again every two seconds while she holds (src/voice/talk-yield.ts TALK_AGAIN_MS); this long without a word, its page or its last word was lost. */
export const HOLD_LOST_MS = 6_000;

export class TalkOver {
  private held: { capture: string; reading: boolean; at: number } | null = null;
  constructor(private readonly ports: TalkOverPorts) {}

  /** The window's word for its open capture: she holds for T (true), or goes on or was stopped (false). */
  signal(capture: string, holding: boolean): boolean {
    if (!holding) { this.held = null; return true; }
    if (capture !== this.ports.capture()) return false;
    const known = this.now();
    this.held = { capture, reading: known?.capture === capture && known.reading || this.reading(), at: this.clock() };
    return true;
  }
  /**
   * The window's word is for the call's own hold (./voice-call/over-her.ts): one that lets go lets go here too. A call can begin on the capture T was
   * held on, before what was said is recognized; the hold from before it would stand, and every word or two of yours be taken for words over her.
   */
  toCall<T>(holding: T): T { if (holding === false) this.held = null; return holding; }
  /** What is said now is said over her, although no sound of hers comes. */
  over(): boolean {
    const held = this.now();
    return !!held && held.capture === this.ports.capture() && (held.reading || this.reading());
  }
  private now(): { capture: string; reading: boolean; at: number } | null {
    if (this.held && this.clock() - this.held.at >= HOLD_LOST_MS) this.held = null;
    return this.held;
  }
  private clock(): number { return this.ports.now?.() ?? Date.now(); }
  text(): string { try { return this.ports.text(); } catch { return ''; } }
  private reading(): boolean { try { return this.ports.reading() === true; } catch { return false; } }
}
