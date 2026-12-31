import { createHash, randomBytes } from 'node:crypto';
import type { JudgedDanger } from '../../shared/safety';

/**
 * Which of the two nets a message is read with (docs/claude/2026-12-27-two-nets.md). The only place that decides it.
 *
 * The words of danger are read here at once (shared/safety/detect.ts). Some of them only name the thing (detect-bare.ts: 「割腕」, 「吞药」): the wide net brings the card for
 * them at once, the narrow one leaves them to the background judge, which reads the sentence about a second later (electron/mood/reactions/danger-watch.ts).
 *
 * The narrow net is used only for a message the judge has said it WILL read (`expect`), in the very words it was given: in a call the same message grows by a line at each
 * pause, and what it has grown to, nobody but us has read. No word from it, or other words: the wide net. And a message it promised to read always comes to one end: it was read, or it was not (it said so, or `waitMs` went by), and then the wide
 * net's card comes after all. So whatever becomes of the judge, no message is read by neither.
 *
 * It keeps ids, closed readings and a fingerprint of the words, for `NET_KEPT_MS`; never the words. The fingerprint is salted anew at each start, so that a list of sentences
 * cannot be tried on it later. A message that is let go is read with the wide net, should it come again.
 */
export interface NetTimers { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void }
/** How long a card waits for the judge, from when the message came (measured: median 1.5 s, 97 of 100 within this). */
export const NET_WAIT_MS = 5_000;
/** How long a message is known here: long enough for the words to be read here after the judge has them (a photo is looked at first), and for what grows out of them. */
export const NET_KEPT_MS = 3 * 60_000;

interface Message { readonly words: string; /** null: still to come. */ end: JudgedDanger | 'unread' | null; timer: unknown; card: (() => void) | null }
const SALT = randomBytes(16);
export const fingerprint = (text: string): string => createHash('sha256').update(SALT).update(text.replace(/\s+/gu, ' ').trim()).digest('base64').slice(0, 16);

export const defaultTimers: NetTimers = {
  set: (callback, ms) => { const handle = setTimeout(callback, ms); handle.unref?.(); return handle; },
  clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export class TwoNets {
  private readonly messages = new Map<string, Message>();
  constructor(private readonly timers: NetTimers = defaultTimers, private readonly waitMs = NET_WAIT_MS) {}

  /** The judge will read message `id`, all of it, in these words, for this character. */
  expect(id: string, text: string): void {
    if (this.messages.has(id)) return;
    this.messages.set(id, { words: fingerprint(text), end: null, card: null, timer: this.timers.set(() => { this.ended(id, null); }, this.waitMs) });
    this.timers.set(() => { this.ended(id, null); this.messages.delete(id); }, Math.max(NET_KEPT_MS, this.waitMs));
  }

  /**
   * Message `id` holds nothing but a bare name, or is danger only after one (state.ts `follows`). 'card': the card now. 'waits': the judge has it, and `card` is called should it come to that. 'nothing': it has read it, as nothing.
   * What the judge found to be danger before it was read here is 'card' too: only here is it known who said it.
   */
  now(id: string, text: string, card: () => void): 'card' | 'waits' | 'nothing' {
    const message = this.messages.get(id);
    if (!message || message.words !== fingerprint(text)) return 'card';
    if (message.end !== null) return message.end === 'none' ? 'nothing' : 'card';
    message.card = card;
    return 'waits';
  }

  /** What became of message `id` (null: it was not read). Only the first word on it counts. */
  ended(id: string, level: JudgedDanger | null): void {
    const message = this.messages.get(id);
    if (!message || message.end !== null) return;
    message.end = level ?? 'unread';
    this.timers.clear(message.timer);
    const card = message.card;
    message.card = null;
    // 'early': the judge finds that the user is somebody to worry about, and the words name what about.
    if (level === null || level === 'early') card?.();
  }
}
