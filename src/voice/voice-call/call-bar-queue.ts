/**
 * I-258 (第②块 "要，一起收拾"): the call's hints take turns under the call button.
 * Before, the headphone hint, the headset-microphone note and the change-microphone question could all sit on screen at once.
 * Now one at a time:
 *  - the change-microphone question (the card) goes first; unanswered after `noticeMs` it folds to one line with 「看看」, which opens it again;
 *  - plain lines (the headphone hint with 「不再提醒」, the headset note) show for `noticeMs`, fold away, and the next one comes;
 *  - nothing shows right after the call connects: the first one waits until the first turn is done (the user spoke, she answered)
 *    or `settleMs` passed with nobody talking;
 *  - hanging up empties the queue.
 * It sits between the advisor (call-mic.ts, which decides what is shown and when; once a day, 「不再提醒」 and the rest are unchanged)
 * and the drawing (call-devices-card.ts). Pure apart from the injected timers. Numbers: shared/behaviors/call-devices/knobs.ts.
 */
import { CALL_DEVICE_TEXT } from '../../../shared/voice/call-devices';
import type { CallBarPorts, CardAnswer } from './call-mic';

type Item =
  | { kind: 'line'; text: string; action?: { label: string; run(): void } }
  | { kind: 'card'; text: string; answer: (value: CardAnswer) => void };

export interface CallBarQueueOptions {
  /** The drawing: shows what it is given (it keeps every line it was given until clear(), so the queue clears it between items). */
  inner: CallBarPorts;
  timers: { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void };
  noticeMs: number;
  settleMs: number;
}

export class CallBarQueue implements CallBarPorts {
  private waiting: Item[] = [];
  private shown: Item | null = null;
  private ready = false;
  private noticeTimer: unknown = null;
  private settleTimer: unknown = null;
  constructor(private readonly options: CallBarQueueOptions) {}

  /** The text on screen now (null: nothing), and how many are waiting; for tests and the status of the queue. */
  get current(): string | null { return this.shown?.text ?? null; }
  get pending(): number { return this.waiting.length; }

  // The advisor's side (call-mic.ts).
  line(text: string, action?: { label: string; run(): void }): void { this.waiting.push({ kind: 'line', text, action }); this.pump(); }
  /** One question at a time: Claude's reading replaces the keyword card (shown or still waiting) instead of adding a second one. */
  card(text: string, answer: (value: CardAnswer) => void): void {
    const item: Item = { kind: 'card', text, answer };
    const at = this.waiting.findIndex(waiting => waiting.kind === 'card');
    if (this.shown?.kind === 'card') { this.shown = item; this.stopNotice(); this.draw(); this.foldLater(); return; }
    if (at >= 0) this.waiting[at] = item; else this.waiting.unshift(item);
    this.pump();
  }
  /** What is on screen is finished (answered, or 「不再提醒」 clicked): show the next one. */
  clear(): void { this.dismiss(); this.pump(); }

  // The call's side (call-controls.ts).
  /** The call connected: nothing shows until the first turn is done or `settleMs` passes. */
  connected(): void {
    this.hangUp(); this.ready = false;
    this.settleTimer = this.options.timers.set(() => { this.settleTimer = null; this.release(); }, this.options.settleMs);
  }
  /** The first turn is done (the user spoke and her reply was written): the hints may show now. */
  firstTurnDone(): void { if (!this.ready) this.release(); }
  /** Hung up: the queue is emptied. */
  hangUp(): void {
    this.waiting = []; this.dismiss(); this.ready = false;
    if (this.settleTimer !== null) { this.options.timers.clear(this.settleTimer); this.settleTimer = null; }
  }

  private release(): void {
    this.ready = true;
    if (this.settleTimer !== null) { this.options.timers.clear(this.settleTimer); this.settleTimer = null; }
    this.pump();
  }
  private dismiss(): void {
    this.stopNotice();
    if (this.shown) { this.shown = null; this.options.inner.clear(); }
  }
  private pump(): void {
    if (!this.ready) return;
    if (this.shown?.kind === 'line' && this.waiting.some(item => item.kind === 'card')) { // the question goes first; the plain line waits its turn again
      this.waiting.push(this.shown); this.dismiss();
    }
    if (this.shown) return;
    const next = this.waiting.shift(); // a question was put at the front when it arrived (card()), plain lines queue behind it
    if (!next) return;
    this.shown = next; this.draw();
    if (next.kind === 'card') this.foldLater();
    else this.noticeTimer = this.options.timers.set(() => { this.noticeTimer = null; this.dismiss(); this.pump(); }, this.options.noticeMs);
  }
  private stopNotice(): void {
    if (this.noticeTimer !== null) { this.options.timers.clear(this.noticeTimer); this.noticeTimer = null; }
  }
  /** Nothing clicked: the question shrinks to a line, still there to be opened; opened again, it stays. */
  private foldLater(): void {
    this.noticeTimer = this.options.timers.set(() => {
      this.noticeTimer = null;
      if (this.shown?.kind !== 'card') return;
      this.options.inner.clear();
      this.options.inner.line(CALL_DEVICE_TEXT.folded, { label: CALL_DEVICE_TEXT.look, run: () => this.draw() });
    }, this.options.noticeMs);
  }
  private draw(): void {
    const { inner } = this.options, item = this.shown;
    inner.clear();
    if (item?.kind === 'line') inner.line(item.text, item.action);
    else if (item?.kind === 'card') inner.card(item.text, item.answer);
  }
}
