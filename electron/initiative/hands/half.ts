/**
 * 半个暗号, host side (docs/claude/2026-12-23-half-gesture.md; the rules are shared/behaviors/hands/half.ts). Default off (早开登记 'half-gesture').
 *
 *  - Her reply to you carried ⟪half-five⟫ / ⟪half-pinky⟫ / ⟪half-palm⟫: her hand goes out a moment after the reply. You touch it: closed, and she
 *    waves. You do not: she takes it back. Either way the half she held out stays open for when you come back.
 *  - You come back after a real absence (or the app starts again after one): the ask she gets about your return has one more option, raising the
 *    same hand (`reachLine` / `reach`, I-309 B2: hers to choose; no dice). While her hand is out nothing else of hers greets or speaks over it.
 *  - Closed: O and D up, M down (the moments 'half-parting' / 'half-return'), and that gesture weighs a little more between the two of you. Not
 *    closed: nothing anywhere. Kept on disk only while 「允许记录」 is on. Settled: one line in 我们的小东西; deleting that line forgets it all.
 *
 * The reach itself (her body, the page, the click) is HandsHost.offerHalf. No model call, no capture, nothing about what was said is read or kept.
 */
import {
  HALF_KNOBS, closedOnce, halfClosedLine, halfManner, halfMarkOf, halfMarksLine, halfReachLine, openStill, settledSign, type HalfHer, type HalfWhen, type OurSigns,
} from '../../../shared/behaviors/hands/half';
import type { PresenceView } from '../../../shared/senses';
import type { HandOutcome, HandUse } from '../../../shared/behaviors/hands/knobs';
import { moveTimes } from '../../../shared/foundation/mood-clock';
import type { HandsRefusal } from '../../../shared/behaviors/hands/interface';
import type { HandsHost } from './host';
import type { HandsStore } from './store';

type Quiet = Pick<PresenceView, 'still' | 'talked'>;

export interface HalfHostOptions {
  /** The feature is on (early register). Off: nothing here does or says anything. */
  on(): boolean;
  hands: Pick<HandsHost, 'offerHalf' | 'cancel'>;
  store: Pick<HandsStore, 'load' | 'loaded' | 'ours' | 'setOurs' | 'clockMoved'>;
  characterId(): string;
  /** Her mood and character now; null: not known (then she does it the ordinary way). */
  her(characterId: string): HalfHer | null;
  /** 「允许记录」. */
  recording(): boolean;
  /** Is the user here, and for how long were they away (electron/senses user activity). */
  presence(): (Quiet & { readonly presence: string; readonly awayMinutes?: number }) | null;
  /** Not in a call, and she can be seen. */
  ready(): boolean;
  moment(kind: 'half-parting' | 'half-return', characterId: string, key: string): void;
  /** A small action of hers by id (a wave after a closed parting; a nod and a wink on a model whose hands cannot do it). */
  act?(id: 'goodbye-wave' | 'nod' | 'wink'): void;
  things?: {
    /** One line in 我们的小东西 (its id); null: not kept. */
    keep(characterId: string, use: HandUse): Promise<string | null>;
    /** Is that line still there (null: not read yet)? */
    there(characterId: string, id: string): boolean | null;
  };
  language?(): string | null;
  clock?: () => number;
  random?: () => number;
  timers?: { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void };
}

interface Pending { readonly characterId: string; readonly when: HalfWhen; readonly use: HandUse; readonly at: number; readonly until: number; timer: unknown }
/** You are just back: what her one ask about it may offer (until `until`). */
interface Back extends Quiet { readonly characterId: string; readonly use: HandUse; readonly awayMinutes: number; readonly open: boolean; readonly closed: boolean; readonly restarted: boolean; readonly until: number }

/** Her window was not ready: asked again this long after (ms; the one-second tick does it). */
const AGAIN_MS = 900;
/** Her hand on its way there and back, at most (ms). */
const OUT_SLACK_MS = 6_000;
/** The app starting again counts as a return only this soon after it started (ms). */
const START_MS = 3 * 60_000;

export class HalfGestureHost {
  private pending: Pending | null = null;
  private backSeen = false;
  private back: Back | null = null;
  /** Her hand is out for your return until here at the latest (its own "back at rest" ends it sooner). */
  private outUntil = 0;
  /** Whose return that hand is out for. */
  private returnFor = '';
  private outFrom = 0;
  /** Her hand is held out by this host now and not yet answered. */
  private held = false;
  /** How often she held her hand out at a parting today (this run): told to her, so that it stays rare by her own judgment. */
  private readonly reached = new Map<string, { day: string; times: number; at: number }>();
  private closed: { characterId: string; use: HandUse; when: HalfWhen; at: number } | null = null;
  private telling: { characterId: string; use: HandUse; when: HalfWhen; at: number } | null = null;
  private started: number;
  private startSeen = new Set<string>();
  private disposed = false;
  private keys = 0;
  readonly stats = { asked: 0, closed: 0, passed: 0, cannot: 0 };

  constructor(private readonly o: HalfHostOptions) { this.started = this.now(); }

  private now(): number { return (this.o.clock ?? Date.now)(); }
  private safe<T>(read: () => T, fallback: T): T { try { return read(); } catch { return fallback; } }
  private get timers() {
    return this.o.timers ?? { set: (callback: () => void, ms: number) => { const handle = setTimeout(callback, ms); handle.unref?.(); return handle; },
      clear: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>) };
  }
  /** The computer's clock was set (electron/mood/mood-clock.ts): a hand on its way, what just closed and the half held out keep their age. */
  clockMoved(by: number): void {
    moveTimes(by, this.pending, 'at', 'until'); moveTimes(by, this.back, 'until'); moveTimes(by, this.closed, 'at');
    if (this.telling !== this.closed) moveTimes(by, this.telling, 'at');
    for (const one of this.reached.values()) moveTimes(by, one, 'at');
    this.started += by;
    if (this.outUntil) { this.outFrom += by; this.outUntil += by; }
    this.o.store.clockMoved(by);
  }
  private on(): boolean { return !this.disposed && this.safe(() => this.o.on(), false); }
  private who(): string { return this.safe(() => this.o.characterId(), ''); }

  /** What the two of you do, as it is now: its line in 我们的小东西 deleted → all of it forgotten. */
  private ours(characterId: string): OurSigns {
    const ours = this.o.store.ours(characterId, this.recording());
    if (!ours.kept || this.safe(() => this.o.things?.there(characterId, ours.kept!) ?? null, null) !== false) return ours;
    const none: OurSigns = { signs: [], open: null, kept: null };
    this.save(characterId, none);
    return none;
  }
  private save(characterId: string, ours: OurSigns): void { void this.o.store.setOurs(characterId, ours, this.recording()).catch(() => false); }
  private recording(): boolean { return this.safe(() => this.o.recording(), false); }

  /** Her private line for a turn of the user's with her: the markers, and once a gesture of yours that just closed. '' when off, in a call or for someone else. */
  turnLine(owner: string | null): string {
    const characterId = this.who();
    if (!this.on() || !characterId || (owner !== null && owner !== characterId) || !this.safe(() => this.o.ready(), false)) return '';
    if (!this.o.store.loaded(characterId)) void this.o.store.load(characterId).catch(() => undefined);
    const language = this.safe(() => this.o.language?.() ?? null, null), closed = this.closed?.characterId === characterId ? this.closed : null;
    this.telling = closed;
    return [closed ? halfClosedLine(closed, language, this.now() - closed.at) : '', halfMarksLine(settledSign(this.ours(characterId)), language, this.reachedToday(characterId), this.lastReachMinutes(characterId))].filter(Boolean).join('\n');
  }

  private day(): string { return new Date(this.now()).toDateString(); }
  private reachedToday(characterId: string): number { const one = this.reached.get(characterId); return one && one.day === this.day() ? one.times : 0; }
  private lastReachMinutes(characterId: string): number | undefined { const ago = this.reachedToday(characterId) ? this.now() - this.reached.get(characterId)!.at : -1; return ago < 0 ? undefined : Math.round(ago / 60_000); } // before it: the clock was set back

  /** The fact for the one more option of her ask ('' when you are not just back, she cannot be seen, or a call is on). */
  reachLine(characterId: string): string {
    const back = this.offered(characterId);
    return back ? halfReachLine(back, this.safe(() => this.o.language?.() ?? null, null)) : '';
  }
  /** She chose it: the same hand goes up. false: it can no longer. */
  reach(): boolean {
    const characterId = this.who(), back = this.offered(characterId);
    if (!back) return false;
    this.back = null;
    this.ask(characterId, 'return', back.use);
    return true;
  }
  private offered(characterId: string): Back | null {
    const back = this.back;
    return this.on() && back && back.characterId === characterId && this.who() === characterId && this.now() < back.until && back.until - this.now() <= HALF_KNOBS.offerMs && this.safe(() => this.o.ready(), false) ? back : null;
  }

  /** A turn that was not the user's: her reply to it confirms nothing the user's last turn was told. */
  notTold(): void { this.telling = null; }

  /** Her reply to the user completed: `marks` the ⟪…⟫ bodies the filter took out of it. */
  replyDone(marks: readonly string[], owner: string | null): void {
    const characterId = this.who();
    if (!this.on() || !characterId || (owner !== null && owner !== characterId)) return;
    if (this.telling?.characterId === characterId) { // told on her reply that finished; a turn that failed leaves it for the next
      if (this.closed === this.telling) this.closed = null;
      this.telling = null;
    }
    this.back = null; // you are talking: the moment of coming back is over
    const use = halfMarkOf(marks), now = this.now();
    if (use) { this.ask(characterId, 'parting', use); return; }
    const ours = this.ours(characterId);
    if (ours.open && !openStill(ours, now)) this.save(characterId, { ...ours, open: null }); // still talking long after: not a parting
  }

  /** The one-second clock, right after the user's presence was judged and before anyone greets. */
  tick(): void {
    if (!this.on()) { this.drop(); this.endReturn(); if (this.held) this.safe(() => this.o.hands.cancel(), undefined); return; } // switched off: a hand held out comes down now
    const characterId = this.who();
    if (this.pending && this.pending.characterId !== characterId) this.drop();
    if (this.returnFor !== characterId) this.endReturn(); // the hand out for a return was that one's
    if (!characterId) return;
    if (!this.o.store.loaded(characterId)) { void this.o.store.load(characterId).catch(() => undefined); return; }
    this.lookForReturn(characterId);
    const pending = this.pending, now = this.now();
    if (!pending || now < pending.at) return;
    this.goOut(pending);
  }

  /** This return is met by her hand (or she is about to): nothing else of hers greets it. */
  met(): boolean { return this.meeting(); }

  /** Her hand is about to meet you or is out for it now: what she kept to say while you were away waits until it is back (seconds), never spoken over it. */
  meeting(): boolean { return this.on() && (this.pending?.when === 'return' || this.outStill()); }

  private outStill(): boolean { const now = this.now(); return now >= this.outFrom && now < this.outUntil; }

  /** The character changed, she was hidden: what was about to happen does not. (A hand already out is HandsHost's.) */
  drop(): void {
    this.back = null;
    const pending = this.pending;
    if (!pending) return;
    this.timers.clear(pending.timer);
    this.pending = null;
  }
  private endReturn(): void { this.outUntil = 0; this.returnFor = ''; }
  dispose(): void { this.drop(); this.disposed = true; }

  private lookForReturn(characterId: string): void {
    const presence = this.safe(() => this.o.presence(), null), now = this.now(), ours = this.ours(characterId);
    const first = !this.startSeen.has(characterId);
    if (presence?.presence === 'back') {
      this.startSeen.add(characterId);
      if (this.backSeen) return;
      this.backSeen = true;
      this.returned(characterId, ours, presence.awayMinutes ?? 0, presence);
      return;
    }
    this.backSeen = false;
    // The computer was off meanwhile: no "back" is ever judged; the half she held out before is what tells.
    if (!first || presence?.presence === 'away' || !this.safe(() => this.o.ready(), false)) return;
    this.startSeen.add(characterId);
    if (ours.open && now - this.started <= START_MS) this.returned(characterId, ours, (now - ours.open.at) / 60_000, 'restart');
  }

  private returned(characterId: string, ours: OurSigns, awayMinutes: number, source: Quiet | 'restart'): void {
    const settled = settledSign(ours), use = ours.open?.use ?? settled, alone = !ours.open;
    if (!use || awayMinutes < HALF_KNOBS.awayMinutes) return;
    if (ours.open) this.save(characterId, { ...ours, open: null }); // whatever happens now, this half is over: never brought up again
    // Only the closing of the hand that is still open: an earlier one is another hand.
    const closed = this.closed?.characterId === characterId && this.closed.when === 'parting' && !!ours.open && this.closed.at >= ours.open.at;
    const { still, talked }: Quiet = source === 'restart' ? {} : source;
    this.back = { characterId, use, awayMinutes, open: !alone, closed, restarted: source === 'restart', still, talked, until: this.now() + HALF_KNOBS.offerMs };
  }

  private her(characterId: string): HalfHer { return this.safe(() => this.o.her(characterId), null) ?? { mood: null, low: false, personality: null }; }

  private ask(characterId: string, when: HalfWhen, use: HandUse): void {
    if (this.pending) this.timers.clear(this.pending.timer);
    const at = this.now() + halfManner(when, use, this.her(characterId)).delayMs;
    const pending: Pending = { characterId, when, use, at, until: at + HALF_KNOBS.tryMs[when], timer: null };
    this.pending = pending;
    pending.timer = this.timers.set(() => { if (this.pending === pending && this.on() && this.who() === characterId) this.goOut(pending); }, at - this.now());
  }

  /** Her hand goes out now, if it can; else the next second tries again until `until`. */
  private goOut(pending: Pending): void {
    const { characterId, when } = pending;
    // Judged here, for the timer and the one-second clock alike: too late (the computer slept), or you left again before your return was met.
    if (this.now() > pending.until || when === 'return' && this.safe(() => this.o.presence(), null)?.presence === 'away') { this.drop(); return; }
    if (!this.o.store.loaded(characterId) || !this.safe(() => this.o.ready(), false)) return;
    const manner = halfManner(when, pending.use, this.her(characterId)), asked = this.now();
    let ended: HandOutcome | null = null, unmoved = false, undo: (() => void) | null = null;
    const sent = this.safe(() => this.o.hands.offerHalf({ characterId, use: manner.use, when, waitMs: manner.waitMs, closeMs: manner.closeMs, low: manner.low, wave: manner.bye === 'wave', style: manner.style,
      ended: (outcome, refused) => { ended = outcome; this.held = false; if (refused === 'later' || refused === 'cannot') { unmoved = true; undo?.(); undo = null; } // a hand that never moved is not one she held out
        if (refused === 'later') this.again(pending); else this.ended(characterId, manner.use, when, outcome, refused); },
      back: () => { if (when === 'return') this.outUntil = 0; if (ended === 'taken' && manner.bye === 'after' && this.on() && this.who() === characterId) this.safe(() => this.o.act?.('goodbye-wave'), undefined); } }), false);
    if (!sent) return;
    this.timers.clear(pending.timer);
    if (this.pending === pending) this.pending = null;
    this.stats.asked++;
    this.held = ended === null;
    if (when === 'parting' && !unmoved) {
      const before = this.reached.get(characterId);
      this.reached.set(characterId, { day: this.day(), times: this.reachedToday(characterId) + 1, at: asked });
      undo = () => { if (before) this.reached.set(characterId, before); else this.reached.delete(characterId); };
    }
    if (when === 'return' && ended === null) { this.returnFor = characterId; this.outFrom = asked; this.outUntil = asked + manner.waitMs + manner.closeMs + OUT_SLACK_MS; }
    // The half she held out as you part: open until you are back (the use she wrote, not what a low mood made of it).
    if (when === 'parting') this.save(characterId, { ...this.ours(characterId), open: { use: pending.use, at: asked } });
  }

  /** Her window was not ready for it (her model still loading, a drag): her hand never moved, so the next second asks again until `until`. */
  private again(pending: Pending): void {
    if (pending.when === 'parting') this.save(pending.characterId, { ...this.ours(pending.characterId), open: null }); // she has not held one out yet
    if (this.pending && this.pending !== pending) return; // she wrote another one meanwhile
    const still = this.on() && this.who() === pending.characterId && this.now() < pending.until;
    this.pending = still ? { ...pending, at: this.now() + AGAIN_MS, timer: null } : null;
  }

  private ended(characterId: string, use: HandUse, when: HalfWhen, outcome: HandOutcome, refused?: HandsRefusal): void {
    if (!this.on()) return; // switched off meanwhile: as if it had never been
    if (refused === 'cannot') { // this body cannot raise a hand: she nods and winks instead
      this.stats.cannot++;
      for (const id of ['nod', 'wink'] as const) this.safe(() => this.o.act?.(id), undefined);
      return;
    }
    if (outcome !== 'taken') return; // not closed: nothing is written, nothing is said
    this.stats.closed++;
    this.safe(() => this.o.moment(when === 'parting' ? 'half-parting' : 'half-return', characterId, `half-${this.started.toString(36)}-${++this.keys}`), undefined);
    this.closed = { characterId, use, when, at: this.now() };
    const before = this.ours(characterId), after = closedOnce(before, use);
    // Closed as you part: the other half waits for you to come back all the same.
    const next: OurSigns = when === 'parting' ? { ...after, open: before.open } : after;
    this.save(characterId, next);
    const settled = settledSign(next);
    if (settled && !next.kept && this.recording()) void Promise.resolve(this.o.things?.keep(characterId, settled) ?? null)
      .then(id => { if (id && this.o.store.loaded(characterId)) this.save(characterId, { ...this.o.store.ours(characterId, this.recording()), kept: id }); }).catch(() => undefined); // turned off meanwhile: what the file has is not taken along
  }
}
