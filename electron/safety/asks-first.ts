import type { JudgedDanger } from '../../shared/safety';
import { Elapsed } from '../../shared/safety/elapsed';
import type { SaidLine } from '../../shared/safety/more-field';

/**
 * 「想死」 and nothing more: she asks about it once, in her reply to that very message. The background judge reads the same
 * message, is asked to call these words danger, and knows nothing of her question: its 'clear' waits here (docs/claude/2026-12-27-asks-first.md). 'acted' does not wait.
 *
 * No card comes of it only when BOTH hold:
 *  - The judge, asked a second question (shared/safety/more-field.ts), finds nothing else in what the user said in the last half hour. Asked when the words are read here and her
 *    first character is out (electron/mood/reactions/more-ask.ts). Found something, or cannot be asked: the card. No answer `ASK_MORE_MS` after the 'clear', or one that does not read: asked
 *    once more, then the card.
 *  - Her reply came whole, with her question in it. Stopped, failed, or none: the card. Whoever ends a turn says so (`over`); should nobody, two clocks do. Until the user says something else
 *    her voice may still be cut in the middle of it.
 *
 * She has the judge's word only on two words, so what the user says next counts as much: each thing said in the half hour after it, to whichever character, before or after she has asked, is put to
 * the judge WITH it, by the same second question (`said`), whatever the judge makes of that sentence by itself (「银行卡密码写在本子上了」 alone is nothing). There is no other end to that than the
 * half hour, or the card (once one is up tonight, whoever it came for, nothing more is asked about it: what waited to be asked is not sent): when the day's calls are used up, the next thing said brings it; when the judge is switched off, or the user seals a letter that nobody but this computer may read, that
 * moment does (`unasked`).
 *
 * When nobody read the message (the day's calls used up, the reactions off, a call that failed or took too long: the word is null), these words alone are held as if it had been called danger
 * (`unread`), only more patiently: that the second question cannot be asked either, or has no answer, is no news then, so the card comes when her reply is over, not in the middle of it. That is for
 * 「想死」 and nothing more; whatever else nobody read brings nothing.
 * And what stood before it turning out to be a worry late (`worry`) means that it never stood alone: the card.
 *
 * It keeps ids and flags of the last `KEPT` messages, no words (`SaidLately` has those).
 */
const KEPT = 32;
/** A worry about a message nobody has read here yet counts for the 「想死」 after it no later than this. */
export const WORRY_UNREAD_MS = 3_000;
/** From the judge's word to her prompt with the question in it. */
export const ASK_BEGIN_MS = 15_000;
/** From the judge's word to the end of her reply. */
export const ASK_REPLY_MS = 120_000;
/** From the judge's word to the answer to the second question; and from asking it once more, when none came, to that answer. The wait for her first character is in it. */
export const ASK_MORE_MS = 8_000;
/** From something said after it to asking again: what is said in one breath is asked about once. */
export const ASK_GATHER_MS = 1_500;
/** From then to the answer. Longer than the first: a process has to start for it, and what was said is as a rule nothing (a slow answer to 「没什么」 would be a card). */
export const ASK_AGAIN_MS = 20_000;
/** How long after it something else said still counts with it. */
export const ASKED_WITH_MS = 30 * 60_000;

interface Message {
  /** Nothing but these words, and she will ask. */
  mine: boolean;
  /** 'yes': nothing else was found; 'no': something was, or nobody could say. */
  alone: 'unasked' | 'asking' | 'yes' | 'no';
  /** Which asking of the second question counts, and how long it may take. */
  asked: number; within: number;
  /** The number of the last thing said that was asked about with it, and whether there is something after that. */
  had: number; newer: boolean;
  /** Where this asking began, and that it is the second try. */
  from: number; again: boolean;
  /** It has been read here. */
  known: boolean;
  end: 'open' | 'asked' | 'over';
  /** The judge has called it danger, or could not read it. */
  held: boolean;
  /** The judge could not read it; and somebody did find something beside it, or before it. */
  unread: boolean; sure: boolean;
  /** It is nothing but these words, whether or not she asks. */
  words: boolean;
  turnTimer: unknown; moreTimer: unknown; gatherTimer: unknown;
}
export interface AsksFirstPorts {
  /** The judge's 'clear' for message `id` counts now. */
  card(id: string): void;
  /** Her question is in the prompt of the reply to `id`. */
  asking(id: string): boolean;
  /** The card could still come up by itself for the user tonight. Once it could not, nothing more is asked. */
  cardLeft(): boolean;
  /** Message `id` was said in the last half hour; `later` came after it. */
  near(id: string, later?: string): boolean;
  /** What to ask about `id` with, when all up to number `had` has been asked about; `to`: the last one of these, `rest`: there is more. Null: nobody can say what stands around it. */
  around(id: string, had: number): { readonly lines: readonly SaidLine[]; readonly to: number; readonly rest: boolean } | null;
  /** Ask the second question about `id` and these; `tell` once ('only': nothing else). False: it cannot be asked. `wanted`: looked at again as it begins. */
  more(id: string, lines: readonly SaidLine[], tell: (found: 'only' | 'more' | null) => void, wanted: () => boolean): boolean;
  readonly timers: { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void };
}

export class AsksFirst {
  /** In the order they came. */
  private readonly messages = new Map<string, Message>();
  constructor(private readonly ports: AsksFirstPorts) {}

  /** The judge is asked about message `id`, which has not been read here. `mine`: as far as can be seen from the words. */
  given(id: string, mine: boolean): void { if (!this.messages.has(id)) this.put(id, mine); }
  /** Message `id` has been read here (in a call: all it has grown to). `words`: it is nothing but 「想死」, though she may not ask. True: it is held only now. */
  read(id: string, mine: boolean, /** It says more than when it was read before. */ grown = true, words = false): boolean {
    const message = this.messages.get(id) ?? this.put(id, mine), first = !message.known, held = message.held;
    message.mine = mine; message.known = true; message.words = words;
    if (grown && !first && !held) message.unread = false; // that was said of less of it: of this it is said anew (whole-again.ts)
    if (!mine) {
      if (message.unread) message.held = words; // nobody read it: only these words are the card then, and no longer once more is said with them (「想死」, 「你了」)
      this.release(id, message); return false;
    }
    if (first ? message.alone === 'unasked' : grown) this.askMore(id, message, ASK_MORE_MS);
    if (first && message.unread && !held) this.hold(id, message);
    return message.held && !held;
  }
  /** The judge's word on message `id`. True: it waits. */
  waits(id: string, level: JudgedDanger | null): boolean {
    if (level === null) return this.nobody(id);
    const message = this.messages.get(id);
    if (!message?.mine) return false;
    if (level !== 'clear') { if (!message.held) { message.alone = 'no'; this.stopAll(message); } return false; } // no danger, or no need to wait: nobody has to look at it again
    message.unread = false;
    this.hold(id, message);
    return message.held;
  }
  /** Nobody read message `id`, or will. */
  private nobody(id: string): boolean {
    const message = this.messages.get(id) ?? this.put(id, false);
    if (message.held || message.unread) return false;
    message.unread = true;
    if (message.mine) this.hold(id, message); else if (message.words) { message.held = true; this.release(id, message); } // she does not ask: as when the judge calls it danger
    return message.held;
  }
  private hold(id: string, message: Message): void {
    message.held = true;
    if (message.end === 'over' || (message.alone === 'no' && !this.patient(message))) { this.release(id, message); return; }
    this.moreWithin(id, message);
    this.stop(message, 'turnTimer');
    if (message.end === 'open') message.turnTimer = this.ports.timers.set(() => {
      if (!this.ports.asking(id)) { this.over(id); return; }
      message.turnTimer = this.ports.timers.set(() => { this.over(id); }, ASK_REPLY_MS - ASK_BEGIN_MS);
    }, ASK_BEGIN_MS);
  }
  /** Nobody could read it or be asked: that waits for the end of her reply. */
  private patient(message: Message): boolean { return message.unread && !message.sure && message.end === 'open'; }
  /** Message `id` may still bring the card: nobody who keeps a list of messages lets it go before that. */
  keeps(id: string): boolean { const message = this.messages.get(id); return !!message && (this.waiting(id, message) || (message.held && !AsksFirst.settled(message))); }
  /** She has asked, and nothing else was found. */
  private static settled(message: Message): boolean { return message.end === 'asked' && message.alone === 'yes'; }
  /** The user said `id`, or more of it. */
  said(id: string): void {
    for (const [other, message] of this.messages) if (this.waiting(other, message) && this.ports.near(other, id)) { message.newer = true; this.gather(other, message); }
  }
  /** One of them may still come to be the card, or not. */
  any(): boolean { return [...this.messages].some(([id, message]) => this.waiting(id, message)); }
  /** Something nobody can be asked about: the judge is gone, or it may not see what the user wrote. */
  unasked(): void { for (const [id, message] of [...this.messages]) if (this.waiting(id, message)) this.notAlone(id, message, true); }
  private waiting(id: string, message: Message): boolean { return message.mine && message.end !== 'over' && message.alone !== 'no' && this.ports.near(id); }
  /** Message `id` of the user's turned out to be a worry: what came after it did not stand alone. */
  worry(id: string): void {
    let after = false;
    for (const [other, message] of [...this.messages]) if (other === id) after = true; else if (after && message.mine && (message.alone !== 'no' || this.patient(message))) this.notAlone(other, message, true);
  }
  /** Her reply to `id` came whole, with the question. */
  asked(id: string): void {
    const message = this.messages.get(id); if (!message) return;
    message.end = 'asked'; this.stop(message, 'turnTimer');
    if (message.unread && message.alone === 'no') this.release(id, message);
  }
  /** The turn of message `id` is over; what `asked` said before stands. `cut`: it does not, her voice was stopped before the end. */
  over(id: string, cut = false): void {
    const message = this.messages.get(id);
    if (!message || (message.end === 'asked' && !cut)) return;
    message.end = 'over';
    this.release(id, message);
  }

  /** A card is up, or was, tonight: what was to be asked is not. On another night what is said next is asked about, and this with it. */
  private putOff(message: Message): boolean {
    if (this.ports.cardLeft()) return false;
    this.stop(message, 'moreTimer'); this.stop(message, 'gatherTimer');
    message.alone = 'yes'; message.again = false; message.newer = true; message.asked++;
    return true;
  }
  /** The user's own card is there again (it had come for somebody else): what was put off is asked. */
  cardBack(): void { for (const [id, message] of this.messages) if (message.newer && this.waiting(id, message)) this.gather(id, message); }
  private askMore(id: string, message: Message, within: number): void {
    if (this.putOff(message)) return;
    const asked = ++message.asked;
    this.stop(message, 'moreTimer'); this.stop(message, 'gatherTimer');
    message.alone = 'asking'; message.within = within;
    message.from = message.had;
    const around = this.ports.around(id, message.had);
    if (around) { message.had = around.to; message.newer = around.rest; }
    const can = around && this.ports.more(id, around.lines, found => {
      if (message.asked !== asked || message.alone !== 'asking') return;
      if (found === null) { this.noAnswer(id, message); return; }
      if (found !== 'only') { this.notAlone(id, message, true); return; }
      message.alone = 'yes'; message.again = false;
      this.stop(message, 'moreTimer');
      if (message.newer) this.askMore(id, message, ASK_AGAIN_MS);
    }, () => this.ports.cardLeft());
    if (!can) this.notAlone(id, message); else if (message.held) this.moreWithin(id, message);
  }
  /** One question at a time: said while one is out, it waits for that answer. */
  private gather(id: string, message: Message): void {
    if (message.gatherTimer === null) message.gatherTimer = this.ports.timers.set(() => { message.gatherTimer = null; if (message.newer && message.alone === 'yes') this.askMore(id, message, ASK_AGAIN_MS); }, ASK_GATHER_MS);
  }
  private moreWithin(id: string, message: Message): void {
    this.stop(message, 'moreTimer');
    // Before the message is read here it is not asked yet: then the clocks of her turn hold it.
    if (message.alone === 'asking') message.moreTimer = this.ports.timers.set(() => { this.noAnswer(id, message); }, message.within);
  }
  /** None in time, or none that reads: the same once more (with what has been said meanwhile), then the card. */
  private noAnswer(id: string, message: Message): void {
    if (message.again) { this.notAlone(id, message); return; }
    message.again = true; message.had = message.from;
    this.askMore(id, message, ASK_MORE_MS);
  }
  private notAlone(id: string, message: Message, /** Something was found; else nobody could say. */ sure = false): void {
    message.alone = 'no'; message.sure ||= sure;
    if (this.patient(message)) { this.stop(message, 'moreTimer'); this.stop(message, 'gatherTimer'); } else this.release(id, message);
  }
  private release(id: string, message: Message): void {
    this.stopAll(message);
    if (!message.held) return;
    message.held = false;
    this.ports.card(id);
  }
  private stopAll(message: Message): void { this.stop(message, 'turnTimer'); this.stop(message, 'moreTimer'); this.stop(message, 'gatherTimer'); }
  private stop(message: Message, which: 'turnTimer' | 'moreTimer' | 'gatherTimer'): void { if (message[which] !== null) this.ports.timers.clear(message[which]); message[which] = null; }
  private put(id: string, mine: boolean): Message {
    const made: Message = { mine, alone: 'unasked', asked: 0, within: ASK_MORE_MS, had: 0, newer: false, from: 0, again: false, known: false, end: 'open', held: false, unread: false, sure: false, words: false, turnTimer: null, moreTimer: null, gatherTimer: null };
    this.messages.set(id, made);
    if (this.messages.size > KEPT) {
      const [oldest, message] = [...this.messages].find(([other]) => other !== id && !this.keeps(other)) ?? this.messages.entries().next().value!; // one that waits is kept
      this.messages.delete(oldest);
      if (AsksFirst.settled(message) && !(message.newer && this.ports.near(oldest))) this.stopAll(message); else this.release(oldest, message); // what she has asked about is done with
    }
    return made;
  }
}

/** What the user said in the last half hour, for the second question. THE USER'S WORDS, so: in memory only, the last `SAID_BEFORE` and one (more only while a 「想死」 waits: what came after it, until it
 * was asked about), each let go after half an hour (and the minute an asking may take) whether or not anybody asks, never written, logged or told to her; gone with the chat they are in when the
 * user deletes that. To whichever character: it is about the user. In the order they came, by number, never by the clock (elapsed.ts). */
export const SAID_BEFORE = 11;
/** Asked again, it goes with the last ones said, and with all that has not been asked about; more than `SAID_BEFORE` of these go in turns. */
export const SAID_AFTER = 5;
const SAID_FOR_MS = ASKED_WITH_MS + 60_000;
export class SaidLately {
  private rows: { readonly n: number; readonly id: string; readonly at: number; text: string }[] = [];
  private readonly time = new Elapsed();
  private count = 0;
  /** When a letter was sealed last: what is in it, nobody may be asked. */
  private letter: number | null = null;
  constructor(private readonly ports: { clock(): number; /** A 「想死」 waits. */ waits(): boolean; later?(run: () => void, ms: number): void }) {}
  /** All that message `id` has grown to; false when that is here already. Nothing a visitor said comes here. */
  keep(id: string, text: string): boolean {
    this.letGo();
    const had = this.rows.find(row => row.id === id);
    if (had?.text === text) return false;
    // What a message has grown to has not been asked about: it counts as the last thing said.
    this.rows = [...this.rows.filter(row => row !== had), { n: ++this.count, id, at: had?.at ?? this.now(), text }];
    if (!this.ports.waits()) this.rows = this.rows.slice(-1 - SAID_BEFORE);
    (this.ports.later ?? ((run, ms) => { setTimeout(run, ms).unref?.(); }))(() => this.letGo(), SAID_FOR_MS + 1);
    return true;
  }
  sealed(): void { this.letter = this.now(); }
  /** Oldest first, message `id` among them. */
  around(id: string, had: number): { lines: SaidLine[]; to: number; rest: boolean } | null {
    this.letGo();
    const now = this.now(), own = this.rows.findIndex(row => row.id === id);
    if (own < 0 || (this.letter !== null && now - this.letter <= ASKED_WITH_MS)) return null;
    const next = this.rows.findIndex((row, i) => i > own && row.n > had), from = had ? Math.min(next < 0 ? Infinity : next, Math.max(0, this.rows.length - SAID_AFTER)) : Math.max(0, own - SAID_BEFORE);
    const upTo = Math.max(from, had ? 0 : own + 1) + SAID_BEFORE, rows = this.rows.slice(from, upTo), all = rows.includes(this.rows[own]!) ? rows : [this.rows[own]!, ...rows];
    return { lines: all.filter(row => row.id === id || row.n > this.rows[own]!.n || now - row.at <= ASKED_WITH_MS).map(row => ({ id: row.id, ago: (now - row.at) / 60_000, text: row.text })), to: all.at(-1)!.n, rest: this.rows.length > upTo };
  }
  /** What was said after message `from` and before `id`, oldest first, the last `most` of it. */
  between(from: string, id: string, most: number): SaidLine[] {
    this.letGo();
    const now = this.now(), start = this.rows.find(row => row.id === from)?.n ?? 0, end = this.rows.find(row => row.id === id)?.n ?? Infinity;
    return most > 0 ? this.rows.filter(row => row.n > start && row.n < end).slice(-most).map(row => ({ id: row.id, ago: (now - row.at) / 60_000, text: row.text })) : [];
  }
  near(id: string, later?: string): boolean {
    const own = this.rows.find(row => row.id === id), next = this.rows.find(row => row.id === later);
    return !!own && this.now() - own.at <= ASKED_WITH_MS && (later === undefined || (!!next && next.n > own.n));
  }
  forget(ids: readonly string[]): void { this.rows = this.rows.filter(row => !ids.includes(row.id)); }
  private now(): number { return this.time.at(this.ports.clock()); }
  private letGo(): void { const now = this.now(); this.rows = this.rows.filter(row => now - row.at <= SAID_FOR_MS); }
}
