/**
 * 话到嘴边: her chat box in the small window, between what you do in it (src/wiring/nearly-said-wiring.ts) and who hears of it: her stage two words,
 * the host one closed word, and only of what she was there to see. It gets the length of the text, never the text. No DOM.
 */
import { DraftWatch, nearlyFactOf, type NearlyFact } from '../../shared/mood';

export interface NearlyPorts {
  /** Seconds. */
  now(): number;
  later(seconds: number, run: () => void): () => void;
  /** Her stage: whether she saw it. */
  cue(cue: 'emptied' | 'over'): boolean;
  tell(fact: NearlyFact): void;
}
/** One change of the box as the page tells it: only how it was made. */
export const boxChange = (event: Pick<InputEvent, 'inputType' | 'isComposing'>): { composing: boolean; cut: boolean; pasted: boolean } => {
  const how = event.inputType ?? '';
  return { composing: event.isComposing === true, cut: how === 'deleteByCut' || how === 'deleteByDrag', pasted: how.startsWith('insertFromPaste') || how === 'insertFromDrop' };
};
/** What you do in her box. `box`: the box, or null while the whole thing is off. */
export function watchBox(link: NearlySaidLink, page: EventTarget, box: () => { value: string } | null): void {
  const mine = (event: Event) => { const input = box(); return input && event.target === (input as unknown) ? input : null; };
  const on = (type: string, run: (event: any) => void) => page.addEventListener(type, run, true);
  on('beforeinput', event => { const input = mine(event); if (input) link.changing(input.value.trim().length); });
  on('input', event => { const input = mine(event); if (input) link.typed(input.value.trim().length, boxChange(event)); });
  on('compositionend', event => { const input = mine(event); if (input?.value.trim()) link.typed(input.value.trim().length); });
  on('keydown', event => { const input = mine(event); if (input?.value.trim() && event.key === 'Enter' && !event.shiftKey && !event.isComposing) link.sent(); });
  on('submit', event => { const input = box(); if (input?.value.trim() && event.target?.contains?.(input)) link.sent(); });
}
export class NearlySaidLink {
  private readonly watch = new DraftWatch();
  private seen = false;
  private shown = false;
  private stop: (() => void) | null = null;
  constructor(private readonly ports: NearlyPorts) {}

  private who: string | undefined;
  /** Who is with you now (`seed`: asked, so it gives way to what was pushed). What you put away was for the one you wrote to. */
  with(id: string, seed = false): void {
    if (seed && this.who !== undefined) return;
    if (this.who !== undefined && id !== this.who) this.reset();
    this.who = id;
  }
  /** Just before a change of yours: the length the box has now. */
  changing(length: number): void { if (this.watch.found(length)) { this.over(); this.await(); this.seen = false; } }
  typed(length: number, how: { composing?: boolean; cut?: boolean; pasted?: boolean } = {}): void {
    const emptied = this.watch.typed(length, this.ports.now(), how);
    if (emptied) { const saw = this.ports.cue('emptied'); this.shown = saw || this.shown; if (saw) this.seen = true; else this.watch.unseen(); } else if (length > 0) this.over();
    this.await();
  }
  sent(): void { const after = this.watch.sent(this.ports.now()); this.over(); this.await(); this.seen = false; if (after) this.ports.tell('said'); }
  reset(): void { this.watch.reset(); this.over(); this.await(); this.seen = false; }

  private over(): void { if (this.shown) { this.shown = false; this.ports.cue('over'); } }
  private await(): void {
    this.stop?.(); this.stop = null;
    const due = this.watch.due;
    if (due !== null) this.stop = this.ports.later(Math.max(0, due - this.ports.now()) + 0.05, () => this.settle());
  }
  private settle(): void {
    this.stop = null;
    const away = this.watch.settled(this.ports.now());
    if (!away) { this.await(); return; }
    if (this.seen) this.ports.tell(nearlyFactOf(away)); else this.watch.reset(); // she never saw it: she is not told of it, nor glad later that you spoke
    this.seen = false;
  }
}
