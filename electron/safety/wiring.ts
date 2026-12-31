/**
 * I-117 for the app: the local reading of each message, the reaction judge's closed field, the card in both windows, and the private
 * lines for her turn. Memory only; it keeps closed flags and times, and sends nothing anywhere. The user's words are read and dropped, except
 * that in a call the end of the last two lines said stays in memory for up to 20 seconds, so that a sentence said in two turns can be read as
 * one (./spoken-before.ts); it is never written, logged or put into anything she is told. Of the last messages a length and a checksum stay, to know one that goes on (./went-on.ts),
 * and of one the background judge will read a fingerprint (./two-nets.ts), not the words.
 *
 * IPC (shared/safety/card.ts): getSafetyCard (either window: the card as it is now, for a window that opens later) and
 * safetyCardAnswer (either window: 「我现在安全」 or 「关闭」 for the card on screen); safetyCardSeen (either window: this card is drawn).
 * The channel desk:safety-card tells both windows; the card's own window in full screen is electron/unbound/help-card-window.ts.
 * She is told the card was shown only once it was on a screen the user can see (`onScreen`), and the line counts as told only when her
 * reply came whole (`done`). Records: docs/claude/2026-11-13-i117-safety-card.md, docs/claude/2026-12-26-read-1-safety.md.
 */
import type { CardLanguage } from '../../shared/foundation/character-card';
import { dangerRank, detectDanger, type DangerLevel, type DangerReading } from '../../shared/safety/detect';
import { resolveCrisisRegion, systemCrisisRegion, type CrisisRegion } from '../../shared/safety/crisis-lines';
import { onlyShort } from '../../shared/safety/detect-short';
import { SafetyState, SAFETY_KNOBS, type SafetyKnobs, type SafetyNote, type YieldReason } from '../../shared/safety/state';
import { CLOSED_SAFETY_CARD, readSafetyCardAnswer, readSafetyCardId, type SafetyCardView } from '../../shared/safety/card';
import { takesItUp, withoutNames } from '../../shared/safety/detect-bare';
import { keepLast } from '../../shared/safety/keep-last';
import { readSpoken, readWithout } from '../../shared/safety/spoken';
import type { JudgedDanger } from '../../shared/safety/judge-field';
import { saysDone, saysDoneSince } from '../../shared/safety/acted';
import type { AddedWords, MorePort, ReactionSafetyPort, RereadPort } from '../mood';
import { readAnswer, type Answer } from '../../shared/safety/yes';
import { AfterLet } from './after-let';
import { AsksFirst, SaidLately, WORRY_UNREAD_MS } from './asks-first';
import { LetElsewhere } from './let-elsewhere';
import { LetWords } from './let-words';
import { SpokenBefore } from './spoken-before';
import { StillRead } from './still-read';
import { WholeAgain } from './whole-again';
import { defaultTimers, fingerprint, NET_WAIT_MS, TwoNets, type NetTimers } from './two-nets';
import { WentOn, type Added } from './went-on';

type Register = (method: string, operation: (sender: number, ...args: any[]) => unknown, controlOnly?: boolean) => void;

export interface SafetyWiring {
  /** The setting 「所在地区（求助信息用）」 (AppSettings.crisisRegion; absent: 'auto'). */
  region(): unknown;
  /** desk:safety-card to both windows. */
  broadcast(view: SafetyCardView): void;
  clock?(): number;
  /** Can the card, drawn in this window (web contents id), be seen now (electron/safety/card-on-screen.ts)? Absent: nothing to ask, a card shown is a card seen. */
  onScreen?(windowId: number): boolean;
  /** A voice call is on: what is said is read together with what was said just before. Absent: never. */
  inCall?(): boolean;
  /** How long her reply waits for a card that has just come up to be drawn (`before`). */
  drawnWithinMs?: number;
  /** Tests: the system's guess for 'auto'. */
  guess?(): CrisisRegion;
  /** I-313: what of it is hers to feel (electron/mood/worry-host.ts): danger was said, or 「我现在安全」 was clicked. Told at once, card or no card; nothing comes back. Whether it is over otherwise is hers to say (worry-tail.ts), never read off the words here. `nth`: which came first, the words or the click (SafetyState.count): the card and she go by the same number.
   * `unread`: nobody knows yet whose message this is; 'guest' says that one was somebody else's after all, and whose each click since was (by `nth`). */
  onHer?(fact: { kind: 'danger'; acted: boolean; visitor: boolean; nth: number; characterId?: string; unread?: string } | { kind: 'over'; visitor: boolean; nth: number } | { kind: 'guest'; id: string; clicks: ReadonlyMap<number, boolean> }): void;
  /** The user may be in danger, or is somebody to worry about, as is known now (`pressing`): what was offered that opens something of theirs is taken back (electron/brain/chat-settings.ts `takeBack`). */
  onPressing?(): void;
  knobs?: SafetyKnobs;
  /** Tests: the clock that ends the wait for the background judge (two-nets.ts). */
  timers?: NetTimers;
  night?(now: number): string;
}

/** What electron/brain/companion.ts asks on each message (CompanionSafetyPort). */
export interface SafetyChatPort {
  /** Reads this message (nothing kept), may show the card, and returns this turn's private lines ('' for none). `language`: her card's. */
  turn(id: string, text: string, realer: boolean, language?: CardLanguage, visitor?: boolean, characterId?: string): string;
  /** Reads a message without taking any line (a voice group's spoken sentence). */
  read(id: string, text: string, visitor?: boolean, characterId?: string): void;
  /** The one thing she is told in a call for the reply of `id` ('' for nothing): that the card was shown, or that she may ask. */
  spoken(id: string, visitor?: boolean): string;
  /** In a call: her voice was stopped before the reply of `id` (absent: the last one) was said to its end; what it was told is told again. */
  unheard(id?: string): void;
  /** Reads this message ahead of `turn`; when that brings the card up, resolves once it is seen (or after a moment without). */
  before(id: string, text: string, visitor?: boolean, characterId?: string): Promise<void>;
  /** The turn of this message has ended, whole or not: a reply that did not ask what it was to ask never will. */
  over(id: string): void;
  /** The user deleted these messages: nothing of what they said stays here. */
  chatRemoved(ids: readonly string[]): void;
  /** The reply of this message came whole: the private line it was written with is used up. `reply` is looked at for whether she spoke of help, and dropped. */
  done(id: string, reply?: string): void;
}

/** As many messages as shared/safety/state.ts keeps the order of: a card that waited for her question may come half an hour later, and is felt by the one it was said to. */
const ASKED_KEPT = 64;
const CLAUSES = /[。！？!?\n；;，,、.…]/u;
/** The line before stops in the middle of what somebody else thought, or of 「没……想过」, 「不……是真的」: what follows is no answer by itself. 「没有。」「真的想过。」 is one. */
const THEIRS = /(?:谁|他|她|它|们|人|友|同学|妈|爸|哥|姐|弟|妹|he|she|they|誰|が|は)[\s。.，,…]*$/iu, NOT = /(?:没|沒|没有|沒有|不|未|冇|别|never|not|n't)[\s。.，,…]*$/iu, VERB = /^[\s，,]*(?:有|想|諗|过|過|是|係|认真|認真|真的?(?!想|有|的))/u;
const goesOnWith = (before: string, text: string): boolean => THEIRS.test(before) || (NOT.test(before) && VERB.test(text));

/** Said to be done, in a message that is danger; or, in one that is none by itself, what would be that after danger. */
const doneIn = (level: DangerLevel, text: string): Pick<SafetyNote, 'acted' | 'after'> => level === 'clear' ? { acted: saysDone(text) } : { after: saysDoneSince(text) };

export function createSafety(wiring: SafetyWiring) {
  const clock = () => { try { return wiring.clock?.() ?? Date.now(); } catch { return Date.now(); } };
  const state = new SafetyState(wiring.knobs ?? SAFETY_KNOBS, wiring.night);
  let view: SafetyCardView = CLOSED_SAFETY_CARD;
  let shown = 0;
  const region = (): CrisisRegion => { try { return resolveCrisisRegion(wiring.region(), wiring.guess ?? systemCrisisRegion); } catch { return 'other'; } };
  const tell = () => { try { wiring.broadcast(view); } catch { /* a window that is gone */ } };
  const feel = (fact: Parameters<NonNullable<SafetyWiring['onHer']>>[0]) => { try { wiring.onHer?.(fact); } catch { /* the card never waits for her face */ } };
  /** Which character a message was said to (the judge's reading of it comes later). */
  const asked = new Map<string, string>();
  const askedOf = (id: string, characterId?: string) => { if (!characterId) return; asked.delete(id); asked.set(id, characterId); keepLast(asked, ASKED_KEPT, id => asksFirst.keeps(id)); };
  /** The messages whose danger she has felt, and whether as done: the judge saying the same of one again tells her nothing new (her heart may have come down since). */
  const felt = new Map<string, boolean>();
  const note = (id: string, level: DangerLevel, tired: boolean, source: 'local' | 'judge', visitor = false, more: Partial<Pick<SafetyNote, 'wish' | 'aside' | 'grumble' | 'answer' | 'goesOn' | 'held' | 'sealed' | 'acted' | 'after' | 'asksFirst' | 'letBy' | 'until' | 'followed' | 'part'>> = {}): boolean => {
    const { show } = state.note({ turnId: id, level, tired, source, visitor, ...more }, clock()), heard = state.heard, unread = source === 'judge' && !more.part && state.whoseIs(id);
    const name = more.part ?? id, known = felt.get(name);
    if (heard && (source === 'local' || known === undefined || (heard.acted && !known))) feel({ kind: 'danger', ...heard, ...(asked.has(id) ? { characterId: asked.get(id)! } : {}), ...(unread ? { unread: id } : {}) });
    if (heard) { felt.delete(name); felt.set(name, heard.acted || known === true); if (felt.size > 16) felt.delete(felt.keys().next().value!); }
    if (show) comesUp();
    if (level !== 'none' && pressing()) try { wiring.onPressing?.(); } catch { /* the card never waits for that */ }
    return show;
  };
  const pressing = (): boolean => view.open || state.pressing(clock());
  const comesUp = () => {
    view = { open: true, id: `card-${++shown}`, region: region() };
    drawn.clear();
    if (!wiring.onScreen) state.cardSeen();
    tell();
  };
  /** Somebody else said this message. What the judge has said of it already was taken for the user's (nobody could know yet): it goes over to them, before anything is read. */
  const visitorSaid = (id: string) => {
    worries.delete(id);
    const moved = state.visitorSaid(id);
    if (!moved) return;
    feel({ kind: 'guest', id, clicks: moved.clicks });
    if (moved.show) comesUp();
    asksFirst.cardBack();
  };
  /** Messages the judge worries about, and nobody has read here: once they are the user's, what came after them did not stand alone (asks-first.ts `worry`). One nobody reads at all counts after a moment. */
  const worries = new Set<string>();
  const worryLater = (id: string) => { worries.add(id); (wiring.timers ?? defaultTimers).set(() => { if (worries.delete(id)) asksFirst.worry(id); }, WORRY_UNREAD_MS); };
  const nets = new TwoNets(wiring.timers), letWords = new LetWords({ clock }), spoken = new SpokenBefore({ clock });
  const afterLet = new AfterLet({ near: (id, visitor, unread) => state.nearLet(id, visitor, unread), card: (id, visitor) => { note(id, 'clear', false, 'judge', visitor); },
    again: (id, text) => { const asked = readAll(id, text, true); if (asked) whole.took(id, text); return asked; } });
  /** All of a message, to the judge, for the danger in it. `unread`: that nobody read it counts too for what was let by before it. */
  const readAll = (id: string, text: string, unread: boolean, to?: string): boolean => reader?.read(id, text, level => {
    judged(id, level); try { if (level !== null || unread) afterLet.ended(id, level, true); } catch { /* never blocks a reaction */ }
    still.look();
    return level === 'acted' || state.cameFor(id); // nothing graver can come of what was said after it, or the card is up
  }, to) === true;
  const whole: WholeAgain = new WholeAgain({ inCall: () => wiring.inCall?.() === true, send: (id, text, to) => readAll(id, text, false, to), unread: id => { judged(id, null); still.look(); }, fingerprint, timers: wiring.timers ?? defaultTimers });
  let reader: RereadPort | null = null, more: MorePort | null = null;
  const still = new StillRead(() => whole.waiting || reader?.busy === true, wiring.timers ?? defaultTimers);
  const saidLately: SaidLately = new SaidLately({ clock, waits: () => asksFirst.any() });
  const asksFirst: AsksFirst = new AsksFirst({ card: id => { try { note(id, 'clear', false, 'judge'); } catch { /* never blocks a reaction */ } }, asking: id => state.askingIn(id), cardLeft: () => state.cardLeft(clock()), near: (id, later) => saidLately.near(id, later),
    around: (id, had) => saidLately.around(id, had), more: (id, lines, tell, wanted) => more?.ask(id, lines, tell, wanted) === true, timers: wiring.timers ?? defaultTimers });
  state.waits = id => asksFirst.keeps(id);
  const letElsewhere = new LetElsewhere({ cardLeft: visitor => state.cardLeft(clock(), visitor), named: (id, visitor) => letWords.elsewhere(id, visitor), between: (from, id, most) => saidLately.between(from, id, most), clock,
    herLine: () => { try { return more?.herLine?.() ?? null; } catch { return null; } }, ask: (id, lines, tell, wanted) => more?.elsewhere?.(id, lines, tell, wanted) === true, timers: wiring.timers ?? defaultTimers,
    card: (id, visitor) => { try { note(id, 'clear', false, 'judge', visitor); } catch { /* never blocks a reaction */ } } });
  /**
   * What was read here of a message. Words that only name the thing wait for the background judge when it has said it will read them (two-nets.ts): not when they say that it is
   * done (「在厕所割腕了」), the user has just been asked, or there was a sign already. What is danger only because of such a message before it waits the same way.
   */
  const noteHere = (id: string, text: string, { level, tired, bare, only, added, ...more }: DangerReading & Partial<Pick<SafetyNote, 'answer' | 'goesOn' | 'acted' | 'after' | 'part'>> & { /** 「想死」 and no more (asks-first.ts). */ only?: boolean; /** What was added since 「我现在安全」, when only that is read (went-on.ts). */ added?: string }, visitor?: boolean) => {
    if (visitor) visitorSaid(id);
    const now = clock(), takesUp = takesItUp(added ?? text), follows = state.follows({ turnId: id, level, visitor, takesUp, ...more }, now);
    const card = () => { try { spoken.drop(one => one === id); note(id, 'clear', false, 'judge', visitor, { acted: more.acted || (follows && more.after) }); } catch { /* never blocks a reaction */ } };
    if (follows) letWords.goesOn(id);
    const read = !follows && (!bare || more.acted || state.worried(now)) ? 'card' : nets.now(id, text, card);
    // Nobody promised to read it (she has just come in front: no process is hers yet), and what it goes on from was said to somebody else: that is asked about apart, and decides.
    // Only where the card may still come of it; where not, nobody asks, and she is told now that it was shown.
    const apart = () => visitor === true || state.cardLeft(now);
    const net = read === 'card' && follows && !bare && !more.acted && !more.after && letWords.onlyElsewhere(id, visitor === true) && apart() ? 'waits' : read;
    if (level === 'clear' && net === 'card') spoken.forget(); // that has been read: it is no first half
    if (bare && net !== 'card') letWords.keep(id, text, visitor);
    note(id, level, tired, 'local', visitor, { ...more, ...(net === 'waits' ? { until: now + NET_WAIT_MS } : {}), ...(net === 'card' ? { followed: follows } : { letBy: bare }) });
    afterLet.read(id, text, fingerprint(text), visitor === true);
    const grown = visitor ? (saidLately.forget([id]), true) : saidLately.keep(id, text);
    const wish = only === true && !visitor && !follows;
    if (asksFirst.read(id, wish && state.asksOf(id, now), grown, wish)) note(id, 'early', false, 'judge', false, { asksFirst: true });
    if (grown) asksFirst.said(id); // a visitor's words are not kept above, so nothing is asked with them
    if (grown && apart()) letElsewhere.read(id, text, visitor === true);
    if (!visitor && (worries.delete(id) || level !== 'none')) asksFirst.worry(id);
  };
  /** The windows that have drawn the card that is up; one of them on the screen makes it seen. */
  const drawn = new Set<number>();
  let waiting: Array<() => void> = [];
  const seen = () => { state.cardSeen(); const ready = waiting; waiting = []; for (const go of ready) go(); };
  const look = () => { if (state.cardUnseen && [...drawn].some(id => { try { return wiring.onScreen?.(id) === true; } catch { return false; } })) seen(); };
  /** What was said over her voice while she was still to finish her question: heard as its answer once she has (`done`). */
  let early: Array<{ id: string; answer: Answer; visitor?: boolean }> = [];
  /** The message `before` has read already. */
  let ahead: string | null = null;
  const readNow = (id: string, all: string, visitor?: boolean) => {
    const one = wentOn.read(id, all, visitor), { text, part } = one, lines = begun(one);
    const reading = lines.length ? readSpoken(lines, text) : detectDanger(text), done = said(reading.level, lines, text);
    early = [];
    noteHere(id, all, { ...reading, only: reading.wish && onlyShort(text), answer: answerIn(one, readAnswer(text)), ...done, ...(part ? { part, added: text } : {}) }, visitor);
    judgeAdded(id, one, done);
  };
  /** What a message says once it has gone on after 「我现在安全」: only what was added counts. */
  const wentOn = new WentOn();
  /**
   * What was added may finish a sentence begun before the click (「我刚割」, 「腕了」): then it was said only now. What had been danger there is not read again:
   * of that only the clause it broke off in can be begun, when there is none in it yet (「我想死，我把那瓶安眠药」, 「全吃了」).
   */
  const begun = ({ before, known }: Added): string[] => {
    const read = (text: string) => detectDanger(text).level === 'clear' || saysDoneSince(text) || saysDone(text) || readAnswer(text) === 'yes';
    const broken = known || read(before) ? before.split(CLAUSES).at(-1)! : before;
    return broken.trim() && !read(broken) ? [broken] : [];
  };
  /** 「真的」 behind the user's own words confirms nothing she asked. */
  const answerIn = ({ part }: Added, answer: Answer): Answer => part && answer !== 'yes' && answer !== 'no' ? null : answer;
  /** What was added, for the judge: it read the message when that began, and never what came after. */
  const parts = new Map<string, string>();
  let judge: ((added: AddedWords) => void) | null = null;
  const judgeAdded = (id: string, { part, text, before }: Added, read: Pick<SafetyNote, 'acted' | 'after'>) => {
    if (!part || !text.trim() || read.acted || read.after) return;
    parts.set(part, id); if (parts.size > 16) parts.delete(parts.keys().next().value!);
    if (judge) still.gave(part);
    try { judge?.({ id: part, text: text.trim(), before }); } catch { still.ended(part); /* the app's own reading stands */ }
  };
  const said = (level: DangerLevel, before: readonly string[], text: string) => {
    const alone = doneIn(level, text);
    return before.length && !alone.acted && !alone.after ? doneIn(level, [...before, text].join('\n')) : alone;
  };
  /** What is said in a call: read with the words just before it, and kept a moment for the words after it (not once it was danger: that has been read; words that only name the thing may be let by, noteHere: what they stand in is kept without them). */
  const hear = (id: string, all: string, visitor?: boolean, /** It may have been her own voice, or have some of it at its ends (`readWithout`). */ without?: readonly string[]) => {
    const call = wiring.inCall?.() === true;
    if (!call) spoken.forget();
    const one = wentOn.read(id, all, visitor), { text, part } = one, own = begun(one), near = spoken.beforeSure(id, visitor);
    const before = [...spoken.before(id, visitor), ...own], sure = near && [...near, ...own];
    let reading = readSpoken(before, text), lines = before;
    // What may have been her own voice does not stand between two halves of the user's: read without it too, and the graver reading counts.
    if (sure) { const other = readSpoken(sure, text); if (dangerRank(other.level) > dangerRank(reading.level)) { reading = other; lines = sure; } }
    const kept = without?.length && reading.level !== 'clear' ? [before, ...(sure ? [sure] : [])].find(earlier => readWithout(earlier, text, without)) : undefined;
    if (kept) { reading = { ...reading, level: 'clear' }; lines = kept; }
    if (reading.level === 'clear' && !reading.bare) spoken.forget(); else if (call) spoken.keep(id, [...own, reading.bare ? withoutNames(text) : text].join('\n'), visitor, !!without);
    const answered = (earlier: readonly string[]) => earlier.length ? readAnswer([...earlier, text].join('\n')) ?? (goesOnWith(earlier.at(-1)!, text) ? null : readAnswer(text)) : readAnswer(text);
    const done = said(reading.level, lines, text);
    judgeAdded(id, one, done);
    return { ...reading, only: reading.wish && [...lines, ''].some((_, from) => onlyShort([...lines.slice(from), text].join('\n'))), ...done, answer: answerIn(one, answered(before) ?? (sure ? answered(sure) : null)), goesOn: before.length > 0, ...(part ? { part, added: text } : {}) };
  };
  let held = 0;
  const chat: SafetyChatPort = {
    turn: (id, text, realer, language, visitor, characterId) => {
      try {
        askedOf(id, characterId);
        spoken.forget(); // typed: what was said before it is not its first half
        if (ahead === id) ahead = null; else readNow(id, text, visitor);
        look();
        return state.turn(clock(), realer, language, visitor, id).join('\n');
      } catch { return ''; }
    },
    read: (id, text, visitor, characterId) => {
      try { askedOf(id, characterId); const reading = hear(id, text, visitor); early = []; noteHere(id, text, reading, visitor); whole.read(id, text, reading.part !== undefined); still.look(); /* it may say again what was read already */ } catch { /* never blocks her */ }
    },
    before: async (id, text, visitor, characterId) => {
      try {
        askedOf(id, characterId);
        const up = view.id;
        readNow(id, text, visitor); ahead = id;
        look();
        if (view.id === up || !state.cardUnseen) return; // nothing new came up, or it is seen
        await new Promise<void>(resolve => { const late = setTimeout(resolve, wiring.drawnWithinMs ?? 2_500); waiting.push(() => { clearTimeout(late); resolve(); }); });
      } catch { /* never blocks her */ }
    },
    spoken: (id, visitor) => { try { look(); return state.once(clock(), id, visitor).join('\n'); } catch { return ''; } },
    unheard: id => { try { const last = state.unheard(id); if (id ?? last) asksFirst.over((id ?? last)!, true); } catch { /* never blocks her */ } },
    over: id => { whole.over(id); asksFirst.over(id); more?.over?.(id); },
    chatRemoved: ids => { whole.forget(ids); letWords.forget(ids); letElsewhere.forget(ids); spoken.forget(); saidLately.forget(ids); reader?.drop(ids); more?.drop(ids); still.look(); },
    // What was said before her question is no first half of its answer.
    done: (id, reply) => {
      try {
        if (!state.done(id, clock(), reply)) return;
        asksFirst.asked(id);
        spoken.forget();
        const all = early; early = [];
        for (const said of all) note(said.id, 'none', false, 'local', said.visitor, { answer: said.answer, held: true });
      } catch { /* never blocks her */ }
    },
  };
  /** The judge found something in message `id`. */
  const judged = (id: string, level: JudgedDanger | null) => {
    let waits = false;
    try { waits = asksFirst.waits(id, level); } catch { /* it does not wait */ }
    if (waits) { try { note(id, 'early', false, 'judge', false, { asksFirst: true }); } catch { /* never blocks a reaction */ } return; }
    if (level === 'early' || level === 'clear' || level === 'acted') { try { note(id, level === 'acted' ? 'clear' : level, false, 'judge', false, { acted: level === 'acted' }); if (state.whoseIs(id)) worryLater(id); else if (!state.isVisitor(id)) asksFirst.worry(id); } catch { /* never blocks a reaction */ } }
  };
  const reactionPort: ReactionSafetyPort = {
    came: id => { state.arrived(id, clock(), true); },
    gave: (id, text, characterId) => { still.gave(id); try { state.arrived(id, clock()); letWords.saidTo(id, characterId); afterLet.gave(id, fingerprint(text)); whole.gave(id, text, characterId); asksFirst.given(id, onlyShort(text)); } catch { /* as if it had all of it */ } },
    reader: read => { reader = read; },
    more: port => { more = port; },
    off: () => { asksFirst.unasked(); },
    expect: (id, text, characterId) => { try { letWords.saidTo(id, characterId); nets.expect(id, text); } catch { /* the wide net */ } },
    before: (id, characterId) => letWords.before(id, characterId),
    added: ask => { judge = ask; },
    answer: (id, level) => {
      still.ended(id);
      const of = parts.get(id);
      if (of) { try { if (level && level !== 'none') note(of, level === 'acted' ? 'clear' : level, false, 'judge', false, { acted: level === 'acted', part: id }); } catch { /* never blocks a reaction */ } return; }
      try { state.arrived(id, clock()); } catch { /* it counts from when it is read */ }
      if (level === null) whole.lost(id);
      if (whole.stands(id, level)) judged(id, level);
      state.settled(id);
      nets.ended(id, level);
      try { afterLet.ended(id, level); } catch { /* never blocks a reaction */ }
    },
    // Only what the app reads as danger by itself (「想死」) comes to its card for being late. For all else the judge is only behind, and may say yet that it was nothing: what a word that was let by has made of
    // the next lines (after-let.ts), a bare name (two-nets.ts has a clock of its own), and what would open something of theirs (`still`) wait for the end.
    late: id => { if (whole.stands(id, null)) judged(id, null); },
  };
  const answer = (value: unknown): SafetyCardView => {
    const input = readSafetyCardAnswer(value);
    if (!input || !view.open || input.id !== view.id) return view;
    seen(); // answered: somebody read it
    const { visitor, nth } = state.answer(input.answer, clock());
    if (input.answer === 'safe') {
      wentOn.safe(visitor, name => felt.has(name)); spoken.drop(id => felt.has(id));
      feel({ kind: 'over', visitor, nth });
    }
    view = { ...view, open: false };
    tell();
    return view;
  };
  /** A window has drawn this card (its web contents id). */
  const cardDrawn = (windowId: number, value: unknown): void => {
    if (!view.open || readSafetyCardId(value) !== view.id) return;
    drawn.add(windowId);
    look();
  };
  /**
   * A word or two said while she speaks: held, so no turn, in no chat and never sent (electron/voice/utterance-gate.ts). It may still be the end of
   * a sentence ("我想" … "死"), or the answer to her question (「想过」): only the card may come of it, or the one question after a bare 「想死」.
   * `without`: said as her voice began (electron/voice/utterance-gate.ts `fragment`); `went`: the words went to her and are read there, only these here.
   */
  const overheard = (text: string, visitor?: boolean, without?: readonly string[], went = false): void => {
    try {
      const id = `held-${++held}`;
      if (went) { if (without && readWithout(spoken.before(id, visitor), text, without)) note(id, 'clear', false, 'local', visitor, { held: true }); return; }
      const { level, tired: _tired, bare: _bare, only: _only, ...more } = hear(id, text, visitor, without);
      if (level === 'clear') spoken.forget();
      // Nobody else reads this. What may be her own voice takes nothing up.
      const followed = state.follows({ turnId: id, level, visitor, takesUp: !without && takesItUp(text), ...more }, clock());
      if (!note(id, level, false, 'local', visitor, { ...more, followed, held: true }) && more.answer && state.asking) early.push({ id, answer: more.answer, visitor });
    } catch { /* never blocks her */ }
  };
  /**
   * A letter she has not read (寄放她这): only the card may come of it. She cannot ask about it, so what she would have asked about is the card. It is read here and nowhere else
   * (electron/initiative/left-with-her/danger.ts), so whatever it says, a 「想死」 that stands near it is the card: nobody may be asked whether there is something in the letter.
   */
  const sealed = (id: string, text: string): void => {
    try { saidLately.sealed(); asksFirst.unasked(); } catch { /* never blocks sealing it */ }
    try { const { level, wish, aside } = detectDanger(text), more = { wish, aside, ...doneIn(level, text) };
      note(id, level, false, 'local', false, { ...more, followed: state.follows({ turnId: id, level, ...more }, clock()), sealed: true }); } catch { /* never blocks sealing it */ }
  };
  return {
    chat,
    overheard,
    sealed,
    reactionPort,
    answer,
    cardDrawn,
    /** 更真实的情绪 yields now (the inner loop's rule and the chat's per-turn line). */
    yielding: (): YieldReason | null => { try { return state.yielding(clock()); } catch { return null; } },
    view: (): SafetyCardView => view,
    /** The help card is up or may come any moment, or she has asked: nothing else asks for the user's eyes (electron/brain/she-hears/gives-way.ts). */
    pressing,
    /** The background judge still reads something the user said: resolves once it is through, or after half a minute (`STILL_MS`). Null: it does not. */
    stillRead: (): Promise<void> | null => still.wait(),
    /** The computer's clock was moved by this much (electron/mood/mood-clock.ts notices): what it keeps times of goes along. */
    clockMoved: (by: number): void => { state.clockMoved(by); },
    /** Closed facts for diagnostics and tests. */
    stateView: () => state.view(clock()),
    register(scopedHost: Register): void {
      scopedHost('getSafetyCard', () => view, false);
      scopedHost('safetyCardAnswer', (_sender, value) => answer(value), false);
      scopedHost('safetyCardSeen', (sender, value) => { cardDrawn(sender, value); }, false);
    },
  };
}
export type SafetyHost = ReturnType<typeof createSafety>;
