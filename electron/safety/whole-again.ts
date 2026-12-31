import { REREAD_CHARS, type JudgedDanger } from '../../shared/safety/judge-field';
import type { NetTimers } from './two-nets';

/**
 * In a call the user pauses and goes on, and what they say grows by a line each time (「我把安眠药」, 「一整板都抠出来摆好了」). The app reads all of it here each time; the background
 * judge was given only how it began. So what it has grown to, or what the recognizer has made of it since, is given to it once more, for the danger in it alone
 * (electron/mood/reactions/reread.ts): her reactions and her mood had this message already.
 *
 * At most `WHOLE_TIMES` more for a message: the first time it says more, at once; after that only when nothing has been added for `WHOLE_REST_MS`, or her turn is over. A hum or a full stop is
 * nothing more. Once her turn is over nothing is begun. What is read once more because of a message let by before it (after-let.ts) is not read a second time, and counts.
 *
 * Where it will not be read whole after all (nobody can be asked, the times are used up, no call, her turn is over, the judge never had this message), that is said, as it is of a message nobody read
 * from the start (`unread`): the app's own reading has the last word then (asks-first.ts).
 *
 * What the judge says of the beginning alone, when that is "nothing" or nothing at all, does not stand for a message that is to be read whole (`stands`); a worry does.
 *
 * Of a message it keeps a fingerprint, and the words only while they wait to be sent. Whether somebody else at the
 * computer said it goes by its id (shared/safety/state.ts). The last `KEPT` messages; memory only.
 */
export const WHOLE_TIMES = 2;
export const WHOLE_REST_MS = 4_000;
const KEPT = 32;

/** What stands in a message besides hums, particles and punctuation: two with the same of it say the same. */
export const saidIn = (text: string): string => text.toLowerCase().replace(/\b(?:u+h*m*|e+r+m*|h+m+)\b|えっと|えーと/gu, '').replace(/[嗯啊呃哦喔唔额呣诶欸哎唉呀吧呢啦嘛哈嘿]|[^\p{L}\p{N}\p{Extended_Pictographic}]/gu, '');

interface Message { /** The judge was never given any of it: it is not given the rest. */ readonly lost?: true; /** Whom it was said to, as the judge was told; it is never given to another. */ readonly to: string | undefined; /** The fingerprint of what the judge was given last. */ words: string; /** It was given more than the beginning, or is to be. */ grown: boolean; times: number; rest: string | null; timer: unknown; over: boolean }
export interface WholeAgainPorts {
  /** The user is in a call. */
  inCall(): boolean;
  /** Have it read for danger. False: it cannot be, now, or `to` is not in front any more. */
  send(id: string, text: string, to: string | undefined): boolean;
  /** Nobody will read message `id` as it stands now. */
  unread(id: string): void;
  fingerprint(text: string): string;
  readonly timers: NetTimers;
}

export class WholeAgain {
  private readonly messages = new Map<string, Message>();
  constructor(private readonly ports: WholeAgainPorts) {}

  /** What the judge is asked about as message `id`, should it be asked. */
  gave(id: string, text: string, to?: string): void {
    if (this.messages.has(id)) return;
    this.put(id, { to, words: this.print(text) });
  }
  /** Nobody is asked about message `id`, from the start. */
  lost(id: string): void { if (!this.messages.has(id)) this.put(id, { to: undefined, words: '', lost: true }); }
  /** All of message `id`, as it stands now. `apart`: what was added is given to the judge by itself (after 「我现在安全」). */
  read(id: string, text: string, apart = false): void {
    const message = this.messages.get(id);
    if (!message) return;
    if (this.print(text) === message.words) { this.stop(message); return; }
    if (apart) { this.took(id, text, false); return; }
    if (message.lost || message.over || !this.ports.inCall() || message.times >= WHOLE_TIMES) { this.ports.unread(id); return; }
    if (message.times === 0) { this.give(id, message, text); return; }
    this.stop(message);
    message.rest = text;
    message.timer = this.ports.timers.set(() => { this.give(id, message, text); }, WHOLE_REST_MS);
  }
  /** It was given all of this elsewhere. `read`: under the message's own name. */
  took(id: string, text: string, read = true): void {
    const message = this.messages.get(id);
    if (!message) return;
    this.stop(message);
    message.words = this.print(text);
    if (read) { message.times++; message.grown = true; }
  }
  /** Her turn is over: what still waits goes now, and nothing after it. */
  over(id: string): void {
    const message = this.messages.get(id);
    if (!message) return;
    if (message.rest !== null) this.give(id, message, message.rest);
    message.over = true;
  }
  /** The judge's word on how message `id` began counts for the message. */
  stands(id: string, level: JudgedDanger | null): boolean { return (level !== null && level !== 'none') || this.messages.get(id)?.grown !== true; }
  /** The user deleted these messages. */
  forget(ids: readonly string[]): void { for (const id of ids) { const message = this.messages.get(id); if (message) { this.stop(message); this.messages.delete(id); } } }

  /** What a message has grown to waits to be sent. */
  get waiting(): boolean { return [...this.messages.values()].some(({ rest }) => rest !== null); }
  private put(id: string, how: Pick<Message, 'to' | 'words' | 'lost'>): void {
    this.messages.set(id, { ...how, grown: false, times: 0, rest: null, timer: null, over: false });
    if (this.messages.size > KEPT) this.forget([this.messages.keys().next().value!]);
  }
  private give(id: string, message: Message, text: string): void {
    this.stop(message);
    if (this.ports.send(id, text.length > REREAD_CHARS ? text.slice(-REREAD_CHARS) : text, message.to)) this.took(id, text); else this.ports.unread(id);
  }
  private stop(message: Message): void { if (message.timer !== null) this.ports.timers.clear(message.timer); message.timer = null; message.rest = null; }
  private print(text: string): string { return this.ports.fingerprint(saidIn(text)); }
}
