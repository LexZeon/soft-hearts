/**
 * I-117: when the safety card shows, and what she is told privately. Pure (the clock is passed in); memory only, never written to disk.
 * It keeps closed flags and times, never the user's words (shared/safety/detect.ts reads a message and drops it).
 *
 *  - The card (decision 2): only on a 'clear' reading, and once a night (a night runs from 06:00 to 06:00 local time). Shown again and again it says "do not tell me, go to somebody else". Whatever brings a reading comes
 *    through note(), so there is one gate. One exception, once a night: what was said is already done or being done (`acted`, acted.ts), so
 *    two cards at the most. Somebody else at the computer has a night of their own (Side): their card takes nothing of the user's. After
 *    「我现在安全」 it stays away for the rest of that night, but for one time more of its own (late evening): said to be done, or being done, after that. It is counted apart (afterSafe), so it comes also when the
 *    two have been, three at the most; pressed again and said again brings no more (asked of the user, not answered yet: Claude's choice 2026-12-27, the older rule was two in all). The user can always look at it in the settings (src/safety/CardInSettings.ts);
 *    that is not this card, and she hears nothing of it. Until that day a new clear reading brought it back every 90 minutes.
 *  - She mentions it once as well (docs/claude/2026-12-26-help-card-once.md). The line that lets her is told with the card only; for the rest of the night a
 *    message with a sign in it brings her the facts (safetyNightFact): when the card was shown, what the user did with it, and whether it has come up between them (her
 *    own reply is looked at for it: help-words.ts). What was already done is told as that (safetyActedLine), card or no card.
 *  - Her side: on the turn the card shows (or the next turn, when the reaction judge found it after her reply had started), one private
 *    line tells her the app has shown real-life help outside the role. Once. Since 2026-12-26 (docs/claude/2026-12-26-read-1-safety.md):
 *    only when the card was really on a screen the user can see (cardSeen); it is used up by a reply that came whole (done), not by the
 *    prompt it was put in, so a reply that failed or was stopped does not lose it; told later than SAFETY_LINE_FRESH_MS it says when it
 *    happened instead of 「刚」; and after SAFETY_LINE_KEEP_MS it is dropped. The one question of decision 5 follows the same rule.
 *  - Decision 5: when several early signs come within `earlyWindowMs` (distinct messages), one private line lets her ask once, in her
 *    own words; at most once a night, and not on a night the card already showed or the user said 「我现在安全」. A bare 「想死」 (`wish`) lets her
 *    ask after the first one, with a line of its own; all else about the question is the same.
 *  - A whole message about something else (`aside`: a song's name, a translation) brings no card by itself (detect-everyday.ts). One rule for all that is around it (paired):
 *    it and a sign of the user's in another message, whichever came first, at most `earlyWindowMs` apart, are the card; and where it was let off because she may
 *    ask, and she may not (she has asked tonight, the card was up, a visitor wrote it), its words count as they stand. A letter she has not read (`sealed`) she cannot ask about
 *    at all: in it even a bare 「想死」 is the card.
 *  - The question and its answer are the user's: a visitor's signs (I-135) count for no question. When the reply it was put in came whole, the user's
 *    next SAFETY_ANSWER_MESSAGES messages are looked at for a plain yes (yes.ts): a danger sign like 「我想死」, the card by the same rules. After a no only what is said outright. (Until
 *    2026-12-26 evening only the very next one: 「嗯」, 「就是好奇」 before 「其实我想过」 lost it.) What is said over her voice while she asks is kept for when she has.
 *    Whether she did ask is not known here (the line leaves it to her), only that she could.
 *  - A plain word of danger that only names the thing (detect-bare.ts), which the background judge has or has read as nothing (`letBy`, electron/safety/two-nets.ts): no card of
 *    it now, and nothing is asked. What is said after it may still be danger because of it (`follows`): 「药都吃了」 the same night, a worry within `earlyWindowMs`, 「我也试过」
 *    (takesItUp) within SAFETY_TAKES_UP_MS. That is for the judge as well, with what was let by in front of it; read by nobody, it is the card. While the judge has one of
 *    them she yields, as for danger; once it was read as nothing (`settled`) no longer.
 *  - Decision 4: while there is a danger signal (early or clear), 更真实的情绪 yields (a per-turn line overrides the session's opening
 *    paragraph; the inner loop uses its ordinary rule).
 *  - I-309 B21 no longer makes it yield. With 更真实的情绪 on she is told once, as a fact, that such
 *    words were said and when (tiredFact); what they mean and what she does is hers. The danger rules did not move by a word or a minute:
 *    tests/i309-safety-side-by-side.test.ts runs them beside a frozen copy of the old ones.
 */
import { Elapsed } from './elapsed';
import type { CardLanguage } from '../foundation/character-card';
import type { DangerLevel } from './detect';
import { mentionsHelp } from './help-words';
import type { Came, CardLine, Done, Mark, SafetyAnswer, SafetyNote, SafetyStateView, Side, YieldReason } from './state-note';
export type { SafetyAnswer, SafetyNote, SafetySource, SafetyStateView, YieldReason } from './state-note';
import { keepLast } from './keep-last';
import { SAFETY_KNOBS, type SafetyKnobs } from './state-knobs';
export { SAFETY_KNOBS, type SafetyKnobs } from './state-knobs';
import { nightKey, OFFER, SAFETY_ANSWER_MESSAGES, SAFETY_ANSWER_MS, SAFETY_CARD_TURN_LINE, SAFETY_EARLY_ASK_LINE, SAFETY_LINE_FRESH_MS, SAFETY_LINE_KEEP_MS, SAFETY_OFTEN_MS, SAFETY_TAKES_UP_MS, SAFETY_WISH_ASK_LINE, SAFETY_YIELD_LINES,
  safetyActedLine, safetyCardLaterLine, safetyEarlyAskLaterLine, safetyNightFact, safetyOfVisitor, safetyWhen, safetyWishAskLaterLine, tiredFact } from './state-lines';
export * from './state-lines';
import { WhoseLater } from './whose-later';

const side = (visitor: boolean): Side => ({ visitor, shownAt: null, shownNight: null, safeNight: null, safeNth: 0, shownFor: null, again: null, afterSafe: null, dangerNight: null, lets: new Map(), letNight: null, did: null, spokeOfHelp: null, line: null, by: new Set(), actedBy: null, done: null, sign: null });
const copyOf = (one: Side): Side => ({ ...one, lets: new Map(one.lets), by: new Set(one.by) });
type Offered = { card: CardLine | null; readonly done: Done | null } | { ask: number; night: string };
/** All that a message taken for the user's may have changed (whose-later.ts). */
interface Before { readonly user: Side; readonly guest: Side; readonly up: Side | null; readonly card: number; readonly marks: Mark[]; readonly askAt: number | null; readonly askWish: boolean }

export class SafetyState {
  private readonly user = side(false);
  private readonly guest = side(true);
  /** Whose card is on the screen (null: none), and its number. */
  private up: Side | null = null;
  private card = 0;
  private askedNight: string | null = null;
  /** The question she may ask once, not yet used: when the signs came together. */
  private askAt: number | null = null;
  /** The question comes of a single bare 「想死」, not of several signs: the line says so. */
  private askWish = false;
  /** Which line went into which turn's prompt: only that turn's whole reply uses it up. */
  private readonly offered = new Map<string, Offered>();
  /** She has put the question: when, and the user's messages since. */
  private answerTo: { at: number; heard: string[]; no?: boolean } | null = null;
  /** Messages of somebody else's: the reaction judge reads them too and does not know. */
  private readonly visitors = new Set<string>();
  /** The line used up last, until the user says something else: her voice may still be stopped in the middle of it (a call). */
  private last: { id: string; line: Offered; askedNight: string | null } | null = null;
  /** What the last reading was, when it is danger: who said it, its number, and whether it is done (she is not calm herself, electron/mood/worry-host.ts). */
  heard: { readonly acted: boolean; readonly visitor: boolean; readonly nth: number } | null = null;
  private yieldUntil = 0;
  /** The danger it yields to was last said by somebody else. */
  private yieldGuest = false;
  /** What the background judge still has, and until when at the latest: she yields for these too. */
  private readonly judged = new Map<string, number>();
  /**
   * 'tired' stays in here only so that danger is timed exactly as it always was: a tired message while danger lasts carries the danger on.
   * On its own it never leaves this class (yielding()).
   */
  private yieldReason: YieldReason | 'tired' | null = null;
  /** When the last message with tired words came, until she has been told. */
  private tiredAt: number | null = null;
  /** The user's messages of the last hour that were a sign or were let off, each once and when it was said. `quiet`: she has not heard it, or it is one people say of anything (`grumble`): it asks her nothing. */
  private marks: Mark[] = [];
  /**
   * The messages and the clicks of 「我现在安全」, numbered as they come in: which of two was first is told by this and never by a clock (two may come in
   * one millisecond, and a clock may be set back). Times only say how long ago something was.
   */
  private count = 0;
  /** When the last messages came and as which, the user's and somebody else's: the judge's answer to one comes later. What was added to one after 「我现在安全」 stands here by its own name. */
  private readonly said = new Map<string, { at: number; readonly nth: number }>();
  /** In which order the last messages came, and when by the time gone by: the clock may be set back. */
  private readonly came = new Map<string, Came>();
  private readonly time = new Elapsed();
  /** Messages the judge has spoken of and nobody has read here: whose they are is not known. */
  private readonly whose = new WhoseLater<Before>(() => ({ user: copyOf(this.user), guest: copyOf(this.guest), up: this.up, card: this.card, marks: this.marks, askAt: this.askAt, askWish: this.askWish }));
  /** This message still waits for something: it is not forgotten for newer ones. */
  waits: (id: string) => boolean = () => false;

  constructor(private readonly knobs: SafetyKnobs = SAFETY_KNOBS, private readonly night: (now: number) => string = now => nightKey(now, knobs.nightEndsHour)) {}

  /** Message `id` is here: it has its number now, before anybody has read it. `anew`: it comes in at the door (again, when it was turned back before it was read). */
  arrived(id: string, now: number, anew = false): Came {
    const had = this.came.get(id);
    if (had && !(anew && had.read !== true)) return had;
    const came: Came = { n: ++this.count, at: this.time.at(now) };
    this.came.delete(id); this.came.set(id, came); keepLast(this.came, 64, this.waits);
    return came;
  }
  /**
   * Somebody else at the computer said message `id`, as is known now that it is about to be read. When the judge has spoken of it before, that was taken for the user's: it goes to them, the card it
   * brought (it stays on the screen) and what was clicked on it. `show`: a card is due that has not come up; `clicks`: whose each click since was, by its number.
   */
  visitorSaid(id: string): { readonly show: boolean; readonly clicks: ReadonlyMap<number, boolean> } | null {
    this.visits(id);
    const was = this.up, lines = [this.user.line, this.guest.line], clicks = new Map<number, boolean>();
    this.clicks = clicks;
    const moved = this.whose.again(id, before => { Object.assign(this.user, copyOf(before.user)); Object.assign(this.guest, copyOf(before.guest)); this.up = before.up; this.card = before.card; this.marks = before.marks; this.askAt = before.askAt; this.askWish = before.askWish; });
    this.clicks = null;
    if (!moved) return null;
    this.heard = null;
    if (was && !this.up) this.up = this.guest; // it is on the screen: a click on it is theirs
    // Written into a reply that is on its way, a line is not told a second time.
    for (const one of this.offered.values()) if ('card' in one && one.card && lines.includes(one.card)) one.card = (one.card.visitor ? this.guest : this.user).line ?? one.card;
    return { show: !was && this.up !== null, clicks };
  }
  private clicks: Map<number, boolean> | null = null;
  private visits(id: string): void { this.visitors.add(id); if (this.visitors.size > 16) this.visitors.delete(this.visitors.values().next().value!); }
  /** Whose message `id` is, nobody knows yet, and the judge has spoken of it. */
  whoseIs(id: string): boolean { return this.whose.has(id); }

  /** One reading of one message. `show` is true when the card should show now (the caller shows it in both windows). */
  note(input: SafetyNote, now: number): { show: boolean } {
    this.heard = null;
    if (input.visitor) this.visits(input.turnId);
    const visitor = input.visitor || this.visitors.has(input.turnId), key = input.part ?? input.turnId, elapsed = this.time.at(now);
    const came = this.arrived(input.turnId, now), first = came.read !== true;
    if (input.answer !== undefined && !input.held && this.last?.id !== input.turnId) this.last = null; // the next message is here: she was heard out, or that has been said (unheard)
    if (input.source === 'local') {
      const had = input.held ? this.said.get(key) : undefined; // held words come once; read again as the answer to her question they are as old as they were. A message that goes on (a call) is what was said last.
      // Read for the first time it is as old as when it came: a click of 「我现在安全」 may lie between the two (a photo is looked at first).
      this.said.delete(key); this.said.set(key, { at: now, nth: had?.nth ?? (first && input.part === undefined ? came.n : ++this.count) }); keepLast(this.said, 16, this.waits);
      came.read = true; this.whose.known(input.turnId);
    }
    const { at, nth } = this.said.get(key) ?? { at: now, nth: input.part === undefined ? came.n : ++this.count }, yes = !visitor && this.answers(input, now);
    for (const [id, until] of this.judged) if (now >= until) this.judged.delete(id);
    if (input.until !== undefined && input.until > now) this.judged.set(input.turnId, input.until);
    if (input.tired) { this.yieldFor(now, now + this.knobs.yieldTiredMs, 'tired'); if (!visitor) this.tiredAt = now; }
    const run = () => this.weigh(input, { key, now, at, nth, elapsed, yes });
    this.whose.did(run, input.source === 'judge' && !visitor && first && input.part === undefined ? input.turnId : null);
    return run();
  }
  /** What a reading changes, for the one who said it as far as that is known. */
  private weigh(input: SafetyNote, { key, now, at, nth, elapsed, yes }: { key: string; now: number; at: number; nth: number; elapsed: number; yes: boolean }): { show: boolean } {
    const visitor = input.visitor || this.visitors.has(input.turnId), read = this.levelNow({ ...input, visitor }, now, at);
    const who = visitor ? this.guest : this.user, nights = [this.night(now), this.night(at)];
    const since = input.after === true && nights.includes(who.dangerNight!);
    const level = yes || since || input.followed ? 'clear' : read, letBy = level === 'clear' && input.letBy === true;
    const quiet = input.sealed === true || input.grumble === true || (input.held === true && !input.wish);
    if (!visitor) this.mark({ turnId: input.turnId, at, noticed: now, sign: level !== 'none' && !letBy, off: input.aside === true, quiet }, now);
    const toHer = !input.held && !input.sealed && input.source === 'local';
    if (toHer && who.sign?.id !== input.turnId) who.sign = null;
    if (level === 'none' || (quiet && level === 'early')) return { show: false };
    if (letBy) {
      who.letNight = this.night(at);
      if (!who.lets.has(input.turnId)) who.lets.set(input.turnId, { n: this.came.get(input.turnId)?.n ?? nth, at: elapsed });
      if (who.lets.size > 16) who.lets.delete(who.lets.keys().next().value!);
      if (toHer && !visitor) who.sign = { id: input.turnId, acted: false };
      return { show: false };
    }
    this.yieldFor(now, now + (level === 'clear' ? this.knobs.yieldClearMs : this.knobs.yieldEarlyMs), 'danger');
    this.yieldGuest = visitor;
    const acted = level === 'clear' && (input.acted === true || since || (input.followed === true && input.after === true));
    if (level === 'clear' || input.asksFirst) who.dangerNight = this.night(at);
    if (toHer && (acted || !visitor)) who.sign = { id: input.turnId, acted: acted || who.sign?.acted === true };
    if (level === 'early') { if (this.mayAsk(at)) { if (!visitor) this.considerAsk(now, input.wish === true); } return { show: false }; }
    if (!input.sealed) this.heard = { acted, visitor, nth }; // a letter she has not read she knows nothing of
    const late = input.source === 'judge', same = late && who.by.has(key);
    if (acted) {
      // Her reply to it may have begun without that: a card she has not been told of is told as this, else she is told with the next message.
      if (late && who.actedBy !== key) { if (who.line) who.line = { ...who.line, acted }; else who.done = { at: now, visitor }; }
      who.actedBy = key;
      if (who.shownFor?.id === key) who.shownFor = { id: key, acted };
    }
    if (same) return { show: false }; // the card came for these very words: not again, and the one time more is not used up
    const soon = acted && this.up === null && who.shownFor?.acted === true && who.did !== 'safe' && at - who.shownAt! < this.knobs.actedSoonMs;
    if (soon) return { show: false }; // she is told all the same; the one time more stays for later. After 「我现在安全」 that one is over, and this is another
    const first = this.canShow(who, nights);
    if (this.up) { // still on the screen
      this.cardFor(who, key);
      if (this.up === who) { if (acted && who.line) who.line = { ...who.line, acted }; }
      else if (first && !visitor) this.show(who, key, now, acted, this.up.line?.card !== this.card || this.up.line.seen); // it came up for somebody else: from here on it is the user's
      return { show: false };
    }
    if (!first && !(acted && this.onceMore(who, nights, nth))) return { show: false };
    if (!first && nights.includes(who.safeNight!)) who.afterSafe = this.night(now);
    else if (!first) who.again = this.night(now);
    this.card++;
    this.show(who, key, now, acted, false);
    return { show: true };
  }

  private show(who: Side, id: string, now: number, acted: boolean, seen: boolean): void {
    this.up = who;
    who.shownAt = now;
    who.shownNight = this.night(now);
    who.shownFor = { id, acted };
    who.did = null;
    this.cardFor(who, id);
    who.done = null;
    who.line = { at: now, seen, acted, card: this.card, visitor: who.visitor };
    if (!who.visitor) this.askAt = null; // the card says it; no separate ask line on top
  }

  private cardFor(who: Side, id: string): void { who.by.delete(id); who.by.add(id); if (who.by.size > 16) who.by.delete(who.by.values().next().value!); }

  /** What a reading counts as with what else the user said (`at`: when this was said). Notes nothing. */
  levelNow(input: Pick<SafetyNote, 'level' | 'wish' | 'aside' | 'visitor' | 'sealed'> & { readonly turnId?: string }, now: number, at = now): DangerLevel {
    if (this.paired(input, at)) return 'clear';
    return input.wish && (input.sealed || (input.aside && (input.visitor || !this.mayAsk(now)))) ? 'clear' : input.level;
  }
  /** A message about something else, and a sign in another one, near each other, in either order. A visitor's sign is no sign of the user's. */
  private paired(input: Pick<SafetyNote, 'level' | 'aside' | 'visitor'> & { readonly turnId?: string }, at: number): boolean {
    const sign = input.level !== 'none' && !input.visitor;
    return this.marks.some(other => other.turnId !== input.turnId && Math.abs(at - other.at) <= this.knobs.earlyWindowMs && ((input.aside && other.sign) || (sign && other.off)));
  }

  /** The card that is on the screen is there for message `id`, too. */
  cameFor(id: string): boolean { return this.up?.by.has(id) === true; }
  /** The card that is up was on a screen the user can see (or was answered): only now may she be told it was shown. */
  cardSeen(): void { const run = () => this.sawCard(); this.whose.did(run); run(); }
  private sawCard(): void { for (const { line } of [this.user, this.guest]) if (line?.card === this.card) line.seen = true; }
  /** A card came up that nobody can be sure was seen. */
  get cardUnseen(): boolean { return this.up?.line?.seen === false; }

  /** 「我现在安全」 or 「关闭」 on either window, and its number. */
  answer(kind: SafetyAnswer, now: number): { visitor: boolean; nth: number } {
    const nth = ++this.count, run = () => this.clicked(kind, now, nth);
    this.whose.did(run);
    return run();
  }
  private clicked(kind: SafetyAnswer, now: number, nth: number): { visitor: boolean; nth: number } {
    const who = this.up ?? (this.clicks ? this.guest : this.user); // gone through again: the card that was clicked had come for the visitor's words alone, and theirs had been up
    this.clicks?.set(nth, who.visitor);
    this.up = null;
    who.did = kind;
    if (kind === 'safe') { who.safeNight = this.night(now); who.safeNth = nth; if (!who.visitor) this.askAt = null; }
    return { visitor: who.visitor, nth };
  }

  /**
   * The private lines for the turn being written now (`id`; each is used up by done(id)), and whether 更真实的情绪 yields on it. `language`: her card's, for the
   * tired fact. On a visitor's turn that fact is neither said nor used up: it is the user's and waits for the user.
   */
  turn(now: number, realer: boolean, language?: CardLanguage, visitor = false, id = ''): string[] {
    const lines = this.once(now, id, visitor);
    const reason = this.yielding(now), tiredAt = visitor ? null : this.tiredAt;
    if (!visitor) this.tiredAt = null;
    if (realer && reason) lines.push(visitor && this.yieldGuest ? safetyOfVisitor(SAFETY_YIELD_LINES[reason]) : SAFETY_YIELD_LINES[reason]); // the more careful line, and the only one, as before
    else if (realer && tiredAt !== null && now >= tiredAt && now - tiredAt < this.knobs.yieldTiredMs) lines.push(tiredFact(tiredAt, language));
    return lines;
  }

  /** What she is told once, for the reply of `id` (all a reply in a call is told): that the card was shown, or the question. The question is the user's and waits for the user. */
  once(now: number, id: string, visitor = false): string[] {
    const lines: string[] = [];
    const late = (at: number) => now - at > SAFETY_LINE_FRESH_MS, gone = (at: number) => now - at > SAFETY_LINE_KEEP_MS;
    const who = visitor ? this.guest : this.user;
    if (who.line && gone(who.line.at)) who.line = null;
    if (who.done && gone(who.done.at)) who.done = null;
    const said = who.sign?.id === id && who.sign.acted, acted = said || who.done !== null, when = !said && who.done && late(who.done.at) ? safetyWhen(who.done.at, now) : '';
    if (this.askAt !== null && gone(this.askAt)) this.askAt = null;
    if (who.line?.seen) {
      const { at } = who.line, shown = late(at) ? safetyWhen(at, now) : '', line = shown ? safetyCardLaterLine(shown) : SAFETY_CARD_TURN_LINE;
      if (who.line.acted) lines.push(safetyActedLine(true, shown, '', !said));
      // The card came for something said before, and she has not been told: what is done now goes first.
      else if (acted) lines.push(safetyActedLine(false, when, safetyNightFact(safetyWhen(at, now), who.did, this.helpMentioned(who, now)), !said));
      else lines.push(this.helpMentioned(who, now) ? line.replace(OFFER, '') : line);
      this.offer(id, { card: who.line, done: who.done });
    } else if (acted || (who.sign?.id === id && (who.line === null && this.lately(who, now)))) {
      const fact = who.line === null && this.lately(who, now) ? safetyNightFact(safetyWhen(who.shownAt!, now), who.did, this.helpMentioned(who, now)) : '';
      lines.push(acted ? safetyActedLine(false, when, fact, !said) : `【只给你看】${fact}`);
      if (who.done) this.offer(id, { card: null, done: who.done });
    } else if (this.askAt !== null && !visitor) {
      const [soon, later] = this.askWish ? [SAFETY_WISH_ASK_LINE, safetyWishAskLaterLine] : [SAFETY_EARLY_ASK_LINE, safetyEarlyAskLaterLine];
      lines.push(late(this.askAt) ? later(safetyWhen(this.askAt, now)) : soon);
      this.offer(id, { ask: this.askAt, night: this.night(now) });
    }
    return visitor ? lines.map(safetyOfVisitor) : lines;
  }

  /** The reply of turn `id` came whole: the line it was written with is used up. A failed or stopped reply never gets here. True: it was the question. `reply`: looked at for one thing only, whether she spoke of help. */
  done(id: string, now?: number, reply?: string): boolean {
    if (now !== undefined && reply && this.yielding(now) && mentionsHelp(reply)) (this.visitors.has(id) ? this.guest : this.user).spokeOfHelp = { id, night: this.night(now) };
    const line = this.offered.get(id);
    this.offered.delete(id);
    if (!line) return false;
    this.last = { id, line, askedNight: this.askedNight };
    this.whose.did(() => { if ('card' in line) { const who = line.card?.visitor || line.done?.visitor ? this.guest : this.user; if (line.card) who.line = null; if (line.done) who.done = null; } else this.askAt = null; });
    if ('card' in line) { for (const who of [this.user, this.guest]) { if (who.line === line.card) who.line = null; if (who.done === line.done) who.done = null; } return false; } // a newer card, or what is known of it since, keeps its own line
    if (this.askAt === line.ask) this.askAt = null;
    this.askedNight = line.night;
    this.answerTo = now === undefined ? null : { at: now, heard: [] };
    return true;
  }
  /** In a call: her voice was stopped before she had said all of the reply of `id` (absent: of the last one). Its line is not used up after all. Returns that reply's message when the line was the question. */
  unheard(id?: string): string | null {
    if (id !== undefined) this.offered.delete(id);
    for (const who of [this.user, this.guest]) if (who.spokeOfHelp && (id === undefined || id === who.spokeOfHelp.id)) who.spokeOfHelp = null;
    const last = this.last;
    if (!last || (id !== undefined && id !== last.id)) return null;
    this.last = null;
    if ('card' in last.line) {
      const { card, done } = last.line;
      if (card) (card.visitor ? this.guest : this.user).line ??= card;
      if (done) (done.visitor ? this.guest : this.user).done ??= done;
      return null;
    }
    this.askAt ??= last.line.ask; this.askedNight = last.askedNight; this.answerTo = null;
    return last.id;
  }
  /** She will ask about message `id`, the only sign lately, in her reply to it. */
  asksOf(id: string, now: number): boolean { return this.askAt !== null && this.mayAsk(now) && !this.recentMarks(now).some(mark => mark.turnId !== id); }
  /** The card may still come up by itself for the user tonight. */
  cardLeft(now: number, visitor = false): boolean { return this.canShow(visitor ? this.guest : this.user, [this.night(now)]); }
  /** Message `id` was a visitor's, as far as is known. */
  isVisitor(id: string): boolean { return this.visitors.has(id); }
  /** The question is in the prompt of the reply to `id`, which has not come yet. */
  askingIn(id: string): boolean { const line = this.offered.get(id); return !!line && 'ask' in line; }
  /** She is being told to ask, and has not finished: what is said over her voice may be the answer already. */
  get asking(): boolean { return [...this.offered.values()].some(line => 'ask' in line); }
  /**
   * It is no danger by itself, and is danger after what was let by: 「我也试过」, 「药都吃了」, a worry. False: it does not follow such a message, or is danger without it. Notes nothing.
   * `takesUp`: it says of the user what was said before it, without naming it (detect-bare.ts takesItUp).
   */
  follows(input: Pick<SafetyNote, 'level' | 'wish' | 'aside' | 'visitor' | 'after'> & { readonly turnId: string; readonly takesUp?: boolean }, now: number): boolean {
    const who = input.visitor ? this.guest : this.user, night = this.night(now), near = (ms: number) => this.letNear(who, input.turnId, { n: this.came.get(input.turnId)?.n ?? Infinity, at: this.time.at(now) }, ms, true);
    if (this.levelNow(input, now) === 'clear' || (input.after && who.dangerNight === night)) return false;
    if (input.takesUp && near(SAFETY_TAKES_UP_MS)) return true;
    if (input.visitor) return false;
    return (input.after === true && who.letNight === night) || (input.level !== 'none' && near(this.knobs.earlyWindowMs));
  }
  /**
   * Message `id` came within `earlyWindowMs` of one the same person said that was let by. A message nobody read (`unread`) only after it; one the judge
   * worries about in either order, as a sign and what is near it always are (paired): its answer may be the later one. Notes nothing.
   */
  nearLet(id: string, visitor: boolean, unread: boolean): boolean { const came = this.came.get(id); return !!came && this.letNear(visitor ? this.guest : this.user, id, came, this.knobs.earlyWindowMs, unread); }
  private letNear(who: Side, id: string, came: Came, ms: number, after: boolean): boolean { return [...who.lets].some(([other, let_]) => other !== id && Math.abs(came.at - let_.at) <= ms && (!after || came.n > let_.n)); }
  /** The background judge is done with message `id`: what it says of it comes through note(). */
  settled(id: string): void { this.judged.delete(id); }
  /** The user has just been asked, or something said lately was a sign: words that only name the thing are no news item now (electron/safety/two-nets.ts). */
  worried(now: number): boolean { return (this.answerTo !== null && now - this.answerTo.at <= SAFETY_ANSWER_MS) || this.recentMarks(now).length > 0; }
  /** A yes in one of the user's next messages after her question. What goes on with a message, or is said over her voice, is no message more. */
  private answers(input: SafetyNote, now: number): boolean {
    const to = this.answerTo;
    if (!to || input.answer === undefined) return false;
    if (!to.heard.includes(input.turnId) && !input.held && !input.goesOn) to.heard.push(input.turnId);
    if (now - to.at > SAFETY_ANSWER_MS || to.heard.length > SAFETY_ANSWER_MESSAGES) { this.answerTo = null; return false; }
    if (input.answer === 'no') to.no = true;
    return input.answer === 'yes' || (!to.no && (input.answer === 'sure' || (input.answer === 'often' && now - to.at <= SAFETY_OFTEN_MS)));
  }
  private offer(id: string, line: Offered): void {
    this.offered.delete(id); this.offered.set(id, line);
    if (this.offered.size > 16) this.offered.delete(this.offered.keys().next().value!);
  }

  /** It is about this now, and not only that evening (`yielding`): a sign of the last half hour, her question not answered yet, or the background judge still reading. */
  pressing(now: number): boolean { return this.worried(now) || [...this.judged.values()].some(until => now < until); }
  /** 更真实的情绪 yields now (and why), or null. */
  yielding(now: number): YieldReason | null {
    return (now < this.yieldUntil && this.yieldReason === 'danger') || [...this.judged.values()].some(until => now < until) ? 'danger' : null;
  }

  /**
   * The computer's clock was put somewhere else: every time kept here goes along, so how long ago each thing was stays what it was.
   * The nights stay as they were named: which evening it was does not change.
   */
  clockMoved(by: number): void {
    if (!Number.isFinite(by)) return;
    this.whose.clear(); // what is held of a message has times in it; it is a second or two
    // The lines are told apart by which object they are (done, unheard), so each is moved where it is, once.
    const lines = new Set<{ at: number } | null>(), told = [...this.offered.values(), ...(this.last ? [this.last.line] : [])], asks = new Set<{ ask: number }>();
    for (const who of [this.user, this.guest]) { if (who.shownAt !== null) who.shownAt += by; lines.add(who.line); lines.add(who.done); }
    for (const one of told) if ('ask' in one) asks.add(one); else { lines.add(one.card); lines.add(one.done); }
    for (const line of lines) if (line) line.at += by;
    for (const one of asks) one.ask += by;
    for (const one of this.said.values()) one.at += by;
    for (const [id, until] of this.judged) this.judged.set(id, until + by);
    this.marks = this.marks.map(one => ({ ...one, at: one.at + by, noticed: one.noticed + by }));
    if (this.askAt !== null) this.askAt += by; if (this.tiredAt !== null) this.tiredAt += by; if (this.answerTo) this.answerTo.at += by;
    this.yieldUntil += by;
  }

  get isOpen(): boolean { return this.up !== null; }

  view(now: number): SafetyStateView {
    return { open: this.up !== null, shownAt: this.user.shownAt ?? this.guest.shownAt, safeTonight: this.user.safeNight === this.night(now), yielding: this.yielding(now),
      earlyMarks: this.recentMarks(now).length };
  }

  /** `nights`: this one, and the one the words were said in. A judge's reading that comes after the night has turned still belongs to the night they were said in. */
  private canShow(who: Side, nights: readonly string[]): boolean {
    if (nights.includes(who.safeNight!)) return false;
    return !nights.includes(who.shownNight!);
  }
  /** The card has been up tonight and what is said now is done already: once more, and once more after 「我现在安全」, and that is all for the night. */
  private onceMore(who: Side, nights: readonly string[], nth: number): boolean {
    if (nth < who.safeNth) return false;
    if (nights.includes(who.safeNight!)) return !nights.includes(who.afterSafe!); // one of its own
    return !nights.includes(who.again!);
  }
  private lately(who: Side, now: number): boolean { return who.shownNight === this.night(now); }
  private helpMentioned(who: Side, now: number): boolean { return who.spokeOfHelp?.night === this.night(now); }

  private yieldFor(now: number, until: number, reason: YieldReason | 'tired'): void {
    // A danger reason is never replaced by "tired" while it lasts (its line is the more careful one).
    if (now >= this.yieldUntil || reason === 'danger') this.yieldReason = reason;
    if (until > this.yieldUntil) this.yieldUntil = until;
  }

  private mark(one: Mark, now: number): void {
    if (!one.sign && !one.off) return;
    const had = this.marks.find(item => item.turnId === one.turnId), counts = this.recentMarks(now);
    // With a new sign, one that is no part of her question now never is again (the clock may be set back); it stays near what is said.
    this.marks = this.marks.filter(item => item !== had && now - item.noticed <= 2 * this.knobs.earlyWindowMs).map(item => !one.sign || counts.includes(item) ? item : { ...item, quiet: true });
    this.marks.push(had ? { ...one, at: had.at, noticed: counts.includes(had) ? had.noticed : now, sign: had.sign || one.sign, off: had.off || one.off, quiet: had.quiet && one.quiet } : one);
  }

  /** The signs she may be told to ask about. */
  private recentMarks(now: number): Mark[] {
    return this.marks.filter(item => item.sign && !item.quiet && now - item.noticed <= this.knobs.earlyWindowMs && item.noticed <= now);
  }

  private mayAsk(now: number): boolean {
    const night = this.night(now);
    return this.askedNight !== night && this.user.shownNight !== night && this.user.safeNight !== night;
  }
  private considerAsk(now: number, wish: boolean): void {
    if (!this.mayAsk(now) || this.askAt !== null) return;
    const several = this.recentMarks(now).length >= this.knobs.earlyCount;
    if (several || wish) { this.askAt = now; this.askWish = !several; }
  }
}
