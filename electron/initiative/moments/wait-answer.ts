// I-304 she waits for the user's answer, the host side (docs/claude/2026-12-22-i304-wait-for-answer.md; the note's field and the words: shared/behaviors/
// alarms/wait.ts). One wait at a time, in memory only: whoever answered the user last is the only one who can be waiting. The app never judges whether a line
// deserves waiting; it keeps the time she asked for and then tells her what happened.
//
//  set      the private note about her finished reply to the user says she hopes for an answer, and for how long she waits (field, take): the note
//           comes after the reply, so one about a reply the user has answered meanwhile is not used. Lines she says on her own have no such note, so
//           there is at most one follow-up per message of the user's.
//  telling  the time does not run while the user has not had all of it: the last character has to be on screen (shown: a window says so,
//           src/brain/reply-presentation.ts) and nothing of hers may sound or still wait to be read (sounding: electron/voice/reading-ledger.ts and
//           the playback). With reading off only the text counts.
//  waiting  any answer ends it (userTurn: a message, a voice message; a call). A touch does not: it is one of the facts. While the user is answering
//           and the words are not there yet (writing, speaking, being recognised: user-answering.ts) nothing is asked, and a line still being thought
//           of is given up (someone else's on stage waits: her words in the conversation end it).
//  due      nobody at the computer (or it only just woke from a sleep that began in this wait): nothing is said and Claude is not asked; the fact is kept for the user's next message (chatTurn, once). Her quiet
//           hours: nothing. Else the moments' one path asks once (MomentHost: kind 'wait-answer', the same gates; a shut gate is tried again for
//           graceMinutes, without a Claude call), or, for someone else on the full-screen stage, her own line there (speakOnStage, one call).
//
// Off: not one character more in any prompt, nothing read, nothing kept. On, her own chat prompt is the same too (but for the away fact, once). It has no timer: the moments host's one-second tick runs it, and with nothing
// waiting that is one null check. Nothing is stored, so a restart brings nothing back. The journal gets closed words only.
import type { PresenceView } from '../../../shared/senses';
import { contactVerb, isHerContact } from '../../../shared/mood';
import { ALARM_KNOBS, type AlarmKnobs } from '../../../shared/behaviors/alarms/knobs';
import { lineStart, readWait, waitedAwayLine, waitedLine, waitFieldSentence, WAIT_FIELD, type WaitTouch } from '../../../shared/behaviors/alarms/wait';
import type { MomentOutcome, MomentWhy } from '../../../shared/behaviors/moments/interface';
import type { MomentJournalRow } from './host';
import { moveTimes } from '../../../shared/foundation/mood-clock';

export type StageFollowUp = 'said' | 'quiet' | 'dropped' | 'failed' | 'unreadable' | 'busy' | 'not-shown';

export interface WaitAnswerPorts {
  /** The switch 「她会等你回答」 (default off). */
  on(): boolean;
  /** The desktop companion. */
  characterId(): string | null;
  /** The conversation `owner` is in now; null: she is neither the desktop companion nor on stage. */
  conversation(owner: string): string | null;
  /** A voice call is on. */
  call(): boolean;
  /** The user is answering now, in any way, and the words are not in the conversation yet (user-answering.ts). */
  answering?(): boolean;
  /** Something of hers sounds, is being made, or still waits to be read. */
  sounding(): boolean;
  presence(): PresenceView | null;
  /** Her quiet hours (night, drowsy, asleep), for this character. */
  quiet(owner: string): boolean;
  /** The user's touches of the last moments (the desktop companion's): kind, time, and for a poke or a pull what it was, in words. */
  contacts?(owner: string): readonly { readonly kind: string; readonly at: number; readonly words?: string }[];
  /** Someone else on the full-screen stage says one line of her own about these facts, or stays silent: one Claude call at most. Her line waits while not `clear`. */
  speakOnStage?(owner: string, facts: string, signal: AbortSignal, clear: () => boolean): Promise<StageFollowUp>;
  /** Something of the user's after `at` (moved with the clock already, `clockMoved`) that is not words in the chat: a touch, her hand, what she gave, a wave. */
  respondedSince?(owner: string, at: number): boolean;
  /** I-306: she waited, then chose to say nothing: the same small let-down as a line of hers left unanswered (its cooldown is shared). */
  unanswered?(owner: string, key: string): void;
  journal?(row: MomentJournalRow): void;
  clock?(): number;
  knobs?: AlarmKnobs;
}

interface Wait {
  readonly id: string; readonly owner: string; readonly companion: string; readonly conversation: string; readonly ms: number; readonly setAt: number;
  /** What the user had said, which her line answered: in memory while she waits, for her own prompt only. */
  readonly about: string;
  shownAt: number | null; lastSound: number; startedAt: number | null;
  readonly touched: Map<string, { readonly words: string; readonly at: number }>;
  /** The moments host has it (it ends it), or she is being asked on stage. */
  taken: 'moment' | 'stage' | null;
  /** The moments host has it and it must not be said any more. */
  over: Ended | null;
}
interface Ended { readonly outcome: MomentOutcome; readonly why: MomentWhy }
/** Waited in vain while nobody was there: told once with the user's next message. */
interface Kept { readonly owner: string; readonly conversation: string; readonly ms: number; readonly touched: readonly WaitTouch[]; readonly at: number; turnAt: number | null }

/** Quiet this long after the last character and the last sound: the user has had all of it (a gap between two sentences is not the end). */
export const WAIT_SETTLE_MS = 2_000;

/** How many of her last beginnings she is told. */
const BEGAN_KEPT = 3;

/** The one-second tick stopped for longer than this: the computer slept. */
const SLEPT_MS = 30_000;
/** The computer woke this recently: whoever pressed the key was not there for her wait, and has not had a chance to answer. */
export const JUST_WOKE_MS = 60_000;

/** Whether the user is at the computer, for a line nobody asked for: "not known" is no (I-066). A still screen the app would first have to look at counts by its input alone. */
export function atComputer(view: PresenceView | null): boolean {
  return !!view && (view.presence === 'idle' || view.presence === 'busy' || view.presence === 'back' || view.presence === 'meeting');
}

/** The switch counts only as an explicit true, and only while she speaks by herself at all (the inner loop, her expressions). */
export function waitSwitchOn(input: { readonly waitForAnswer: unknown; readonly speaksByHerself: boolean }): boolean { return input.speaksByHerself && input.waitForAnswer === true; }

/** The user has not heard all of her yet: a voice is being made or held for a reply, audio plays, or a finished reply still waits to be read. */
export function stillSounding(input: { readonly replyBusy: boolean; readonly playing: boolean; readonly unread: number | undefined }): boolean { return input.replyBusy || input.playing || (input.unread ?? 0) > 0; }

export class WaitForAnswer {
  private wait: Wait | null = null;
  /** Each one's own, by owner: two on stage may both have waited in vain. */
  private readonly kept = new Map<string, Kept>();
  private stage: AbortController | null = null;
  private lastShown: { id: string; at: number } | null = null;
  /** The user's newest turn, by its id (her reply to it has the same one); null: none yet, or one without an id. */
  private turn: string | null = null;
  private ticked = Infinity;
  /** When the tick came back after a sleep, last. */
  private woke = -Infinity;
  /** How her last lines of this kind began, newest first, by character: in memory, gone with the switch and with a restart. */
  private readonly began = new Map<string, string[]>();
  /** What kept her from saying it on stage, last. */
  private shut: MomentWhy | null = null;
  private readonly knobs: AlarmKnobs;

  constructor(private readonly ports: WaitAnswerPorts) { this.knobs = ports.knobs ?? ALARM_KNOBS; }

  get on(): boolean { return this.read(() => this.ports.on() === true, false); }

  /** The note's field, asked about each of her replies to the user ; null with the switch off: not asked. */
  field(): { key: string; sentence: string } | null { return this.on ? { key: WAIT_FIELD, sentence: waitFieldSentence(this.knobs) } : null; }

  /**
   * The private line of one of the user's chat turns with `owner`: what she waited for in vain while nobody was there (once); else ''.
   * `turnAt`: when this turn's message was archived (userTurn heard the same number).
   */
  chatTurn(owner: string | null, turnAt?: number | null): string {
    const who = owner ?? this.read(() => this.ports.characterId(), null);
    if (!this.on) { this.kept.clear(); return ''; }
    const kept = who ? this.kept.get(who) : undefined;
    if (who && kept) { // a turn to someone else leaves it for hers
      this.kept.delete(who);
      const first = kept.turnAt === null || typeof turnAt !== 'number' || kept.turnAt === turnAt; // a voice message in between was the first one
      if (first && this.now() - kept.at <= this.knobs.wait.awayKeepHours * 3_600_000 && this.read(() => this.ports.conversation(who), null) === kept.conversation) {
        this.row(who, 'asked', 'away');
        return waitedAwayLine(kept);
      }
    }
    return '';
  }

  /** The note about her finished reply to the user came: what its field held. `about`: what the user had said. True when she waits now. */
  take(owner: string | null, replyId: string, value: unknown, about = ''): boolean {
    if (!this.on || replyId !== this.turn) return false; // the user has said something since
    const ms = readWait(value, this.knobs);
    if (ms === null) return false;
    const companion = this.read(() => this.ports.characterId(), null), who = owner ?? companion;
    const conversation = who ? this.read(() => this.ports.conversation(who), null) : null;
    if (!companion || !who || conversation === null) return false;
    this.shut = null;
    this.stop('cancelled', 'answered'); // the user's turn this replies to ended it already; never two
    const now = this.now();
    this.wait = { id: replyId, owner: who, companion, conversation, ms, setAt: now, about, shownAt: this.lastShown?.id === replyId ? this.lastShown.at : null, lastSound: now, startedAt: null, touched: new Map(), taken: null, over: null };
    this.row(who, 'set');
    return true;
  }

  /** A window painted the last character of this finished reply (the first one that says so counts). */
  shown(replyId: string): void {
    const at = this.now();
    this.lastShown = { id: replyId, at };
    if (this.wait?.id === replyId) this.wait.shownAt ??= at;
  }

  /** The user said something (any way, to anyone): nobody waits any more, and a line of hers on its way does not come. `id`: the turn's; `to`: whom it was said to. */
  userTurn(at: number, id?: string, visitor = false, to?: string): void {
    this.turn = id ?? null;
    if (!visitor) for (const kept of this.kept.values()) if (to === undefined || to === kept.owner) kept.turnAt ??= at; // the first one back to her: not someone else's, not to someone else
    this.stop('cancelled', 'answered');
    this.stage?.abort('user');
  }

  /**
   * The computer's clock was moved (the moments host tells): she waits as long as she meant to, and a clock put ahead is not a sleep. A kept fact's `turnAt` stays:
   * it names a turn by the time it was archived with.
   */
  clockMoved(by: number): void {
    const w = this.wait;
    moveTimes(by, w, 'setAt', 'shownAt', 'lastSound', 'startedAt'); for (const kept of this.kept.values()) moveTimes(by, kept, 'at'); moveTimes(by, this.lastShown, 'at');
    for (const [kind, one] of w?.touched ?? []) w!.touched.set(kind, { ...one, at: one.at + by });
    this.ticked += by; this.woke += by;
  }

  /** The moments host's one-second tick. `gate`: its one gate (null: open). */
  tick(now: number, gate: () => MomentWhy | null): void {
    if (now - this.ticked > SLEPT_MS) this.woke = now;
    this.ticked = now;
    const w = this.wait;
    if (this.began.size && !this.on) this.began.clear();
    if (!w) { if (!this.on) this.kept.clear(); return; }
    if (w.over) return;
    const ended = this.ended(w);
    if (ended) { this.stop(ended.outcome, ended.why); this.stage?.abort('user'); return; }
    this.answering(); // looked at each second, so the gap between two ways of answering is seen
    if (w.taken) return;
    for (const contact of this.read(() => this.ports.contacts?.(w.owner) ?? [], [])) {
      const words = contact.words ?? (isHerContact(contact.kind) ? contactVerb(contact.kind) : '');
      if (words && w.shownAt !== null && contact.at >= w.shownAt) w.touched.set(contact.kind, { words, at: contact.at });
    }
    if (w.startedAt === null) {
      const unheard = this.knobs.wait.unheardMinutes * 60_000;
      // A voice that never ends (a stuck playback or reading) is given up too, counted from when the wait was set.
      if (this.read(() => this.ports.sounding() === true, false)) { w.lastSound = now; if (now - w.setAt > unheard) this.stop('cancelled', 'unheard'); return; }
      if (w.shownAt === null) { if (now - w.lastSound > unheard) this.stop('cancelled', 'unheard'); return; }
      const from = Math.max(w.shownAt, w.lastSound);
      if (now - from >= WAIT_SETTLE_MS) w.startedAt = from;
      return;
    }
    if (now >= w.startedAt + w.ms && this.justWoke(w, now)) { this.keep(w, now); this.stop('skipped', 'away'); return; } // it slept while she waited: nobody was there
    if (now > this.until(w)) { this.stop('expired', this.shut ?? 'cap'); return; } // the way was never free in time
    if (w.owner !== w.companion) this.stageDue(w, now, gate);
  }

  /** Her time came with nobody answering: the desktop companion's wait, handed to the moments host (which then says how it ended). Null: not now. */
  due(characterId: string, now: number): { readonly id: string; readonly until: number } | null {
    const w = this.wait;
    if (!w || w.taken || w.over || w.owner !== characterId || w.owner !== w.companion || !this.ready(w, now)) return null;
    w.taken = 'moment';
    return { id: w.id, until: this.until(w) };
  }

  /** The moments host, each second it has this wait: why it must end now, or null. `asked`: she has been told already (then only an answer counts). */
  over(id: string | undefined, asked: boolean): Ended | null {
    const w = this.wait;
    if (!w || w.id !== id) return { outcome: 'cancelled', why: 'answered' };
    if (w.over) return w.over;
    const ended = this.ended(w);
    if (ended) return ended;
    const now = this.now();
    if (!asked && (this.justWoke(w, now) || (!this.answering() && !atComputer(this.read(() => this.ports.presence(), null))))) { this.keep(w, now); return { outcome: 'skipped', why: 'away' }; }
    return null;
  }

  /** The user is answering: nothing is asked, and her line does not come (a fact that cannot be read counts as answering). */
  answering(): boolean { return this.read(() => this.ports.answering?.() === true, true); }

  /** The facts for her prompt, as they are now ('' when it is over). */
  line(id: string | undefined, now: number): string {
    const w = this.wait;
    return w && w.id === id && w.startedAt !== null && !this.over(id, true) ? this.facts(w, now) : '';
  }

  /** The facts went to her (the one Claude call). */
  told(id: string | undefined): void { if (this.wait?.id === id) this.row(this.wait!.owner, 'asked'); }
  /** Her line then came out: only how it begins is kept, for the next time. */
  spoke(id: string | undefined, said: unknown): void {
    const w = this.wait, start = w && w.id === id && typeof said === 'string' ? lineStart(said) : '';
    if (w && start) this.began.set(w.owner, [start, ...(this.began.get(w.owner) ?? [])].slice(0, BEGAN_KEPT));
  }
  /** The moments host: asked with these facts, she chose to say nothing. */
  silent(id: string | undefined): void { if (this.wait && this.wait.id === id) this.letGo(this.wait); }
  /** The moments host is done with it (it writes the row). */
  finished(id: string | undefined): void { if (this.wait?.id === id) this.wait = null; }

  /** Tests and the developer view. */
  view(): { owner: string; phase: 'telling' | 'waiting' | 'asked' } | null {
    const w = this.wait;
    return w ? { owner: w.owner, phase: w.taken ? 'asked' : w.startedAt === null ? 'telling' : 'waiting' } : null;
  }

  // ---------------------------------------------------------------- inside

  /** Not held against anyone when nobody was there, she sleeps, the switch is off, the user is answering, or did something meanwhile. */
  private letGo(w: Wait): void {
    if (w.over || !this.on || this.answering() || w.touched.size || !atComputer(this.read(() => this.ports.presence(), null))) return;
    if (this.read(() => this.ports.quiet(w.owner) === true, true)) return;
    if (w.shownAt !== null && this.read(() => this.ports.respondedSince?.(w.owner, w.shownAt!) === true, false)) return;
    this.read(() => this.ports.unanswered?.(w.owner, w.id), undefined);
  }

  private touches(w: Wait, now: number): WaitTouch[] { return [...w.touched.values()].sort((a, b) => a.at - b.at).map(one => ({ words: one.words, agoMs: now - one.at })); }
  private facts(w: Wait, now: number): string { return waitedLine({ ms: now - w.startedAt!, about: w.about, touched: this.touches(w, now), began: this.began.get(w.owner) ?? [] }); }

  private until(w: Wait): number { return w.startedAt! + w.ms + this.knobs.wait.graceMinutes * 60_000; }

  /** What ends a wait whoever has it: the switch, a call, another character or conversation. */
  private ended(w: Wait): Ended | null {
    if (!this.on) return { outcome: 'cancelled', why: 'switch' };
    if (this.read(() => this.ports.characterId(), null) !== w.companion) return { outcome: 'cancelled', why: 'switch' };
    const conversation = this.read(() => this.ports.conversation(w.owner), null);
    if (conversation !== w.conversation) return { outcome: 'cancelled', why: conversation === null ? 'switch' : 'new-chat' };
    if (this.read(() => this.ports.call() === true, true)) return { outcome: 'cancelled', why: 'call' };
    return null;
  }

  /** Its time came and it may be told now. Nobody there, or her quiet hours: it ends here, without a call. */
  private ready(w: Wait, now: number): boolean {
    if (w.startedAt === null || now < w.startedAt + w.ms) return false;
    if (this.answering()) { this.shut = 'answering'; return false; } // before "nobody there": who talks has not touched a key
    if (!atComputer(this.read(() => this.ports.presence(), null))) { this.keep(w, now); this.stop('skipped', 'away'); return false; }
    if (this.read(() => this.ports.quiet(w.owner) === true, true)) { this.stop('skipped', 'quiet-hours'); return false; }
    return true;
  }

  /** The computer slept during this wait and woke a moment ago. */
  private justWoke(w: Wait, now: number): boolean { return w.startedAt !== null && this.woke > w.startedAt && now - this.woke < JUST_WOKE_MS; }

  private keep(w: Wait, now: number): void {
    this.kept.set(w.owner, { owner: w.owner, conversation: w.conversation, ms: Math.min(now - w.startedAt!, w.ms), touched: this.touches(w, now), at: now, turnAt: null });
  }

  /** Ends the wait: here with its row, or by a word to the moments host when it has it. */
  private stop(outcome: MomentOutcome, why: MomentWhy): void {
    const w = this.wait;
    if (!w || w.over) return;
    if (w.taken === 'moment') { w.over = { outcome, why }; return; }
    this.wait = null;
    this.row(w.owner, outcome, why);
  }

  /** Someone else on the full-screen stage: the same gate, then one line of her own there. */
  private stageDue(w: Wait, now: number, gate: () => MomentWhy | null): void {
    if (now < w.startedAt! + w.ms || !this.ports.speakOnStage) return;
    this.shut = gate();
    if ((this.shut && this.shut !== 'away') || !this.ready(w, now)) return; // tried again next second; tick gives it up
    w.taken = 'stage';
    const facts = this.facts(w, now), controller = new AbortController();
    this.stage = controller;
    this.row(w.owner, 'asked');
    const done = (outcome: StageFollowUp) => {
      if (this.stage === controller) this.stage = null;
      if (outcome === 'said') this.row(w.owner, 'spoke');
      if (this.wait !== w) return; // answered (or ended) meanwhile: that row is written
      if (outcome === 'quiet') this.letGo(w);
      this.wait = null;
      if (outcome !== 'said') this.row(w.owner, 'quiet', outcome === 'quiet' ? 'not-said' : 'refused');
    };
    void Promise.resolve().then(() => this.ports.speakOnStage!(w.owner, facts, controller.signal, () => !this.answering())).then(done, () => done('failed'));
  }

  private row(characterId: string, outcome: MomentOutcome, why?: MomentWhy): void { try { this.ports.journal?.({ characterId, kind: 'wait-answer', outcome, ...(why ? { why } : {}) }); } catch { /* the journal never changes what she does */ } }
  private read<T>(get: () => T, fallback: T): T { try { return get(); } catch { return fallback; } }
  private now(): number { const value = this.read(() => (this.ports.clock ?? Date.now)(), NaN); return Number.isFinite(value) ? value : Date.now(); }
}
