/**
 * The window's half of "read late, once" (2026-12-21, docs/claude/2026-12-21-reading-settled.md; the host's half is
 * electron/voice/reading-ledger.ts). The host found that a finished reply was not read although nobody decided against it, planned it again
 * and tells this window. It is read here unless this window knows better: it already sounded, the sentence was cut on purpose, a new turn
 * has begun, she is not shown or read-aloud is off; then the host is told the word. Never twice: a reply that sounded here is remembered.
 */
import type { ReadingDropWhy } from './reading-dropped';

export interface LateReadingPorts {
  /** Why it cannot be read here now, or null (src/voice/reading-dropped.ts speechDropWhy). */
  obstacle(): ReadingDropWhy | null;
  /** Another reply this window is reading (null: none, or this one). */
  readingOther(replyId: string): boolean;
  /** You began to speak and this reply was cut on purpose. */
  cut(replyId: string): boolean;
  /** Reads the reply the host has planned; resolves when it is over. */
  read(replyId: string): Promise<void>;
  /** Its reading is over, read or not: her bubble shows the rest. */
  over(replyId: string): void;
  failed(error: unknown): void;
  report(why: ReadingDropWhy, replyId: string): void;
}

const KEEP = 32, ID = /^[A-Za-z0-9_-]{1,100}$/;

export class LateReading {
  private readonly sounded = new Set<string>();
  constructor(private readonly ports: LateReadingPorts) {}

  /** A sentence of this reply sounds here. */
  heard(replyId: string | undefined): void {
    if (!replyId) return;
    this.sounded.delete(replyId); this.sounded.add(replyId);
    if (this.sounded.size > KEEP) this.sounded.delete(this.sounded.values().next().value!);
  }

  /** The host asks for a late reading. True when it began here. */
  receive(replyId: unknown): boolean {
    if (typeof replyId !== 'string' || !ID.test(replyId) || this.sounded.has(replyId)) return false;
    const why = this.ports.cut(replyId) ? 'voice-input' : this.ports.obstacle() ?? (this.ports.readingOther(replyId) ? 'chat-busy' : null);
    if (why) { this.ports.report(why, replyId); return false; }
    this.ports.read(replyId).catch(error => { this.ports.failed(error); }).finally(() => { this.ports.over(replyId); });
    return true;
  }
}
