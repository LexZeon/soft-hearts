// soft hearts gem: one started agy and what it said so far. A session is made the moment agy starts (a conversation's own, or the one
// kept ready for the next turn: slot.ts), so nothing agy writes before a conversation takes it is lost: its init is kept, every other
// event waits until the conversation listens. Its exit is kept too.
import type { AgyExit, AgyProcess } from './process';
import { readInit, type AgyInit } from './tool-rules';

/** One event of agy's stream-json output (untrusted data: only `event` is relied on). */
export type AgyEvent = { readonly event: string } & Record<string, unknown>;

export class AgySession {
  /** The latest init event, once one came. */
  init: AgyInit | null = null;
  /** How the process ended, once it did. */
  exit: AgyExit | null = null;
  private listener: ((event: AgyEvent) => void) | null = null;
  private exitListener: ((exit: AgyExit) => void) | null = null;
  private backlog: AgyEvent[] = [];

  constructor(readonly process: AgyProcess, readonly startedAt: number = Date.now()) {
    process.onLine(line => this.line(line));
    process.onExit(exit => { this.exit = exit; this.exitListener?.(exit); });
  }

  get alive(): boolean { return !this.exit && this.process.alive; }

  /** The conversation listens from now on (events that came before are handed over first, in order). */
  attach(listener: (event: AgyEvent) => void, onExit: (exit: AgyExit) => void): void {
    this.listener = listener;
    this.exitListener = onExit;
    const waiting = this.backlog;
    this.backlog = [];
    for (const event of waiting) listener(event);
    if (this.exit) onExit(this.exit);
  }

  write(content: string): boolean {
    return this.process.write(JSON.stringify({ event: 'user', message: { content } }) + '\n');
  }

  stop(): void { this.process.stop(); }

  private line(line: string): void {
    let event: unknown;
    try { event = JSON.parse(line); } catch { return; }
    if (!event || typeof event !== 'object' || typeof (event as { event?: unknown }).event !== 'string') return;
    const value = event as AgyEvent;
    if (value.event === 'init') this.init = readInit(value.init);
    if (this.listener) this.listener(value);
    else if (value.event !== 'init' && this.backlog.length < 1_000) this.backlog.push(value);
  }
}
