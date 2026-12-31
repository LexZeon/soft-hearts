/**
 * 2026-12-23 (docs/claude/2026-12-23-fullscreen-thinking.md): while you wait for her reply, full-screen Unbound shows the same three dots as
 * the small window's bubble. There is no clock here: the wait is the reply's own life, told by the events that drive the small window's dots.
 *  - starts: the reply was accepted (a typed line: `desk:chat-started`, electron/wiring/page-life-wiring.ts; spoken words: the voice host's
 *    'start', voice-bubble.ts);
 *  - ends: its first words, "……" held for her voice, or its end (done, stopped, failed, a character switch), which reach the page's bubble as
 *    ever (src/unbound/bubbles.ts). Going home closes the window, and the dots with it.
 * It carries no text and no revision (nothing to prove, the floor and her cues do not move), and goes to the window of whoever answers.
 * In a voice call nothing is added: a call has its own way of showing that she is thinking.
 * She may come out while you are already waiting (the small window and its dots go away then), so which reply is awaited is kept here, from
 * the same events, and her page is told once she is out.
 */
import type { UnboundBubble } from '../../shared/unbound/scene';

/** The reply's start as a stream event of her bubble (UnboundHost.stream). */
export const waitingEvent = (id: string): { id: string; kind: 'chat'; type: 'waiting'; text: string } => ({ id, kind: 'chat', type: 'waiting', text: '' });

export class ReplyWaits {
  /** The accepted reply that has no words yet and has not ended. */
  private awaited: string | null = null;
  /** A reply begun in a call: her page was told nothing of it (no dots there), so it cannot tell that this reply is a new one. */
  private silent: string | null = null;
  constructor(private readonly ports: { inCall?(): boolean; send(dots: UnboundBubble): void }) {}

  /** Every stream event of hers, whether she is out or not. True: it was the start of a wait (nothing else of the host reads it). */
  take(event: { id: string; kind: string; type: string; text: string }): boolean {
    if (event.kind !== 'chat') return false;
    const id = String(event.id).slice(0, 100);
    if (event.type === 'waiting') { this.awaited = id && !this.inCall() ? id : null; this.silent = this.awaited ? null : id || null; this.tell(); return true; }
    if (id === this.awaited && (event.type === 'done' || event.type === 'error' || (event.type === 'delta' && !!String(event.text).trim()))) this.awaited = null;
    return false;
  }
  /** True for the end of a reply begun silently that never had a word: the end of a new reply, not of an older one (UnboundBubble.opens). */
  unseen(event: { id: string; kind: string; type: string; text: string }): boolean {
    if (!this.silent || event.kind !== 'chat' || String(event.id).slice(0, 100) !== this.silent) return false;
    const end = event.type === 'done' || event.type === 'error';
    if (end || (event.type === 'delta' && !!String(event.text).trim())) this.silent = null;
    return end;
  }
  /** A line of hers went up in the bubble since: the silent reply ending must not take it off. */
  spoke(): void { this.silent = null; }
  /** Her page is told which reply is awaited (at its start, and as she comes out in the middle of it). */
  tell(): void { if (this.awaited && !this.inCall()) this.ports.send({ id: this.awaited, type: 'waiting', text: '' }); }
  private inCall(): boolean { try { return this.ports.inCall?.() === true; } catch { return false; } }
}
