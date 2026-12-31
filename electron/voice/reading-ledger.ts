/**
 * The one place that settles whether a finished reply was read (2026-12-21, docs/claude/2026-12-21-reading-settled.md; first made on
 * 2026-11-24 for voice replies). A reply was shown, never read, and nothing
 * said why, because each road that dropped it had to remember to say so. The rule here does not depend on the roads:
 *
 *   While she reads aloud, every completed reply with words to read (`expect`) ends in exactly one of two ways: a reading row (its segment
 *   records came: `recorded`), or one 'unread' row with a closed reason. When nobody decided against it, it is read after all, once, late
 *   rather than never (`ReadingLedgerHost.readLate`), and the row says it was late and why.
 *
 * What is told in: `asked` (her voice got the first sentence, or a window holds the whole reply for its bubble), `heard` (it sounds),
 * `recorded`, `ended` (somebody or something ended it), `ownerGone` (its window died), `settled` (a row was written elsewhere). Only a
 * reason somebody gave counts: a cancel without one changes nothing here. A decision (the user stopped her, a newer message, a switch) is final; an accident
 * (READING_LOST_BYS: an error, a page that died, a window that was not ready, nobody came) is what the late reading is for.
 * Facts about a reply are kept before it is expected too: its first sentences are read while the rest is still written.
 *
 * Closed words only, never a text in a row. Electron-free, injected timers; a failure here never touches her voice.
 */
import { READING_LOST_BYS, type ReadingCancelBy } from '../../shared/voice';
import type { OverdueVerdict } from './reading-overdue';

/** What a late reading needs of a finished reply. Held in memory until it is settled, never written. */
export interface ReadingJob {
  replyId: string;
  /** The window that reads it (the late reading may choose another), and the reading scope (who, which model, which conversation) it was accepted in. */
  sender: number; scope: string; text: string;
  /** 'voice': read whole once its text has run out on screen, so its first sentence may take a while; the others start while they stream. */
  how: 'typed' | 'call' | 'voice';
  /** A call was on when it was finished. */
  inCall: boolean;
}
export interface OverdueState { asked: boolean; elapsedMs: number }
export interface ReadingLedgerHost {
  /** The reply has not been asked for (or has not sounded) in time: wait on, read it now, or the reason it will not be read. */
  overdue(job: ReadingJob, state: OverdueState): OverdueVerdict;
  /** Plan the reply again and tell a window to read it: that window's id. Null: there is no window that can. */
  readLate(job: ReadingJob): number | null;
  /** This reply is one that may be read late from here on (told before anything else happens to it). */
  expected?(job: ReadingJob): void;
  /** A line of hers is being made or sounds now: a reply that is being heard is never overdue. */
  sounding?(): boolean;
  /** The row says it was not read: whatever a window still holds of it ends too, so that stays true. */
  over?(replyId: string): void;
}
export interface ReadingLedgerPorts {
  timers: { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void };
  /** How long a reply read whole may wait for its first sentence (the journal's READING_IDLE_MS). */
  idleMs: number;
  /** One row, 'unread' with this cause. `preferNoted`: a cause a window noted since is used when there is one. `heard`: she had begun it. */
  write(by: ReadingCancelBy, preferNoted: boolean, replyId?: string, heard?: boolean): void;
}

export const READING_LEDGER_KNOBS = Object.freeze({
  /** A reply read while it streams is asked for at once; after this long without that, something dropped it. */
  firstMs: 3_000,
  tickMs: 1_000,
  /** Still waiting for good reasons (her bubble is not up, another line sounds) after this long: the row. */
  limitMs: 45_000,
  /** After the late reading was asked for. */
  lateLimitMs: 20_000,
  /** She has the sentence and nothing sounds, no record comes: far beyond a synthesis with its retry, and beyond a pause for you. */
  askedLimitMs: 5 * 60_000,
  /** A cancelled reading's own record is on its way from the window. */
  graceMs: 1_500,
});

const KEEP = 8, KNOWN = 64;
const LOST: ReadonlySet<string> = new Set(READING_LOST_BYS);
type Phase = 'none' | 'asked' | 'heard' | 'recorded' | 'settled';

interface Entry {
  readonly id: string; job: ReadingJob | null; expected: boolean; open: boolean; phase: Phase;
  cause: ReadingCancelBy | null; decided: boolean; late: boolean; lateAfter: ReadingCancelBy | null; elapsed: number; timer: unknown;
}

export class ReadingLedger {
  private readonly entries = new Map<string, Entry>();
  private host: ReadingLedgerHost | null = null;
  constructor(private readonly ports: ReadingLedgerPorts) {}

  /** The voice wiring: how to judge an overdue reply and how to read it late. Without it a reply not asked for only leaves its row. */
  connect(host: ReadingLedgerHost): void { this.host = host; }

  /** A completed reply with words to read, while she reads aloud. `noted`: it was not handed to her voice by accident, for this reason. */
  expect(replyId: string, job?: Omit<ReadingJob, 'replyId'>, noted?: ReadingCancelBy): void {
    const e = this.entry(replyId);
    if (!e || e.expected) return;
    e.expected = true;
    if (e.phase === 'recorded' || e.phase === 'settled') return;
    e.job = job ? { ...job, replyId } : null;
    if (e.job) this.host?.expected?.(e.job);
    if (e.phase !== 'none' && !e.job && !e.decided) return; // asked for already, and nothing to read late: its records are its row
    const open = [...this.entries.values()].filter(entry => entry.open);
    if (open.length >= KEEP) this.settle(open[0], open[0].cause ?? 'not-asked', !open[0].cause); // never more than KEEP waiting: the oldest is settled now
    e.open = true;
    if (noted && !e.cause) e.cause = noted;
    if (e.decided) { if (e.phase === 'none') this.settle(e, e.cause!); else this.arm(e, READING_LEDGER_KNOBS.graceMs); }
    else if (e.cause && e.phase === 'none') this.check(e);
    else this.arm(e, this.host && e.job && e.job.how !== 'voice' ? READING_LEDGER_KNOBS.firstMs : this.ports.idleMs);
  }

  /** Her voice asked for the first sentence of this reply (true when it was one the ledger waited for). */
  asked(replyId: string | undefined): boolean { return this.reach(replyId, 'asked'); }
  /** One of its sentences sounds. */
  heard(replyId: string | undefined): boolean { return this.reach(replyId, 'heard'); }
  /**
   * A record of it came: the reading row is written from the records. False: this record does not count, because its row exists already, or
   * it only says that a reading lost by accident was stopped before it sounded (`silent`): that reply is still read, late.
   */
  recorded(replyId: string | undefined, silent = false): boolean {
    const e = this.entry(replyId);
    if (!e) return true;
    if (e.phase === 'settled') return false;
    if (silent && e.phase === 'none' && e.cause && !e.decided && !e.late) {
      if (!e.open) { e.open = true; this.arm(e, READING_LEDGER_KNOBS.limitMs); } // still being written: known when it is whole, or this accident is its row
      return false;
    }
    e.phase = 'recorded'; this.close(e);
    return true;
  }
  /** A row about it was written. */
  settled(replyId: string | undefined): void { const e = this.entry(replyId); if (e) { e.phase = 'settled'; this.close(e); } }
  /** Whether a row about it exists already (then none may be written again). */
  isSettled(replyId: string | undefined): boolean { return !!replyId && this.entries.get(replyId)?.phase === 'settled'; }
  /** Why it had to be read late (null: it was not). */
  lateAfter(replyId: string | undefined): ReadingCancelBy | null { return (replyId ? this.entries.get(replyId)?.lateAfter : null) ?? null; }

  /**
   * The host ends a reading: of `replyId`, or (none given) of `current`, the one it plans now. A decision without an id is about everything
   * that still waits (a newer message, a stop); an accident is about the one it happened to. No reason: nobody decided, nothing is known.
   */
  ended(replyId: string | undefined, current: string | undefined, by: ReadingCancelBy | undefined): void {
    if (!by) return;
    if (replyId !== undefined) { this.cancelled(replyId, by); return; }
    if (current !== undefined) this.cancelled(current, by);
    if (!LOST.has(by)) this.cancelled(null, by);
  }

  /** The page of this window is gone: what it was to read is lost, unless it has its records already. */
  ownerGone(sender: number): void { for (const e of [...this.entries.values()]) if (e.open && e.job?.sender === sender) this.cancelled(e.id, 'window'); }

  /** The reading of `replyId` (null: whatever still waits) ended, for this reason. The first decision stands; an accident never replaces one. */
  cancelled(replyId: string | null | undefined, by: ReadingCancelBy): void {
    const targets = replyId ? [this.entry(replyId)] : [...this.entries.values()].filter(entry => entry.open);
    for (const e of targets) {
      if (!e || e.phase === 'recorded' || e.phase === 'settled' || e.decided) continue;
      const lost = LOST.has(by);
      if (lost) e.cause ??= by; else { e.cause = by; e.decided = true; }
      if (lost && e.phase === 'asked') e.phase = 'none'; // she had the sentence and nothing sounded: it can still be read
      if (!e.open) continue;
      if (!lost && e.phase === 'none') this.settle(e, by); else this.arm(e, READING_LEDGER_KNOBS.graceMs);
    }
  }

  /** The host did not hand the reply to her voice: the row now, for this reason. */
  notHanded(by: ReadingCancelBy, replyId?: string): void {
    const e = this.entry(replyId);
    if (e) { if (e.phase !== 'recorded' && e.phase !== 'settled') this.settle(e, e.decided ? e.cause! : by); return; }
    try { this.ports.write(by, false); } catch { /* journal only */ }
  }

  /** The app is closing: whatever still waits gets its row now. */
  closing(): void { for (const e of [...this.entries.values()]) if (e.open) this.settle(e, e.cause ?? 'window'); }

  /** How many replies still wait for their first sentence (tests and the developer view). */
  get waiting(): number { let n = 0; for (const e of this.entries.values()) if (e.open) n++; return n; }

  private entry(replyId: string | null | undefined): Entry | null {
    if (typeof replyId !== 'string' || !replyId) return null;
    let e = this.entries.get(replyId);
    if (!e) {
      e = { id: replyId, job: null, expected: false, open: false, phase: 'none', cause: null, decided: false, late: false, lateAfter: null, elapsed: 0, timer: null };
      this.entries.set(replyId, e);
      if (this.entries.size > KNOWN) for (const old of this.entries.values()) if (!old.open && old !== e) { this.entries.delete(old.id); break; }
    }
    return e;
  }

  private reach(replyId: string | undefined, phase: 'asked' | 'heard'): boolean {
    const e = this.entry(replyId);
    if (!e || e.phase === 'heard' || e.phase === 'recorded' || e.phase === 'settled') return false;
    const waited = e.open && e.phase === 'none';
    e.phase = phase;
    if (!e.decided) e.cause = null; // it sounds after all: what went wrong before is over
    if (e.open && !(this.host && e.job)) this.close(e);
    return waited;
  }

  private arm(e: Entry, ms: number): void {
    this.stop(e);
    e.timer = this.ports.timers.set(() => { e.timer = null; e.elapsed += ms; if (e.open) this.check(e); }, ms);
  }
  private stop(e: Entry): void { if (e.timer !== null) { try { this.ports.timers.clear(e.timer); } catch { /* journal only */ } e.timer = null; } }
  private close(e: Entry): void { this.stop(e); e.open = false; e.job = null; }

  private check(e: Entry): void {
    if (e.decided || (e.cause && e.phase === 'heard')) { this.settle(e, e.cause!); return; }
    if (!this.host || !e.job) { this.settle(e, e.cause ?? 'not-asked', !e.cause); return; }
    const asked = e.phase !== 'none', K = READING_LEDGER_KNOBS;
    if (e.phase === 'heard') { let sounds = false; try { sounds = this.host.sounding?.() === true; } catch { sounds = false; } if (sounds) e.elapsed = 0; } // a reply read whole gives its one record at its end
    if (e.elapsed >= (asked ? K.askedLimitMs : e.late ? K.lateLimitMs : K.limitMs)) {
      this.settle(e, e.cause ?? (e.phase === 'heard' ? 'unlogged' : asked ? 'never-started' : e.lateAfter ?? 'not-asked'));
      try { this.host.over?.(e.id); } catch { /* the row stands */ }
      return;
    }
    let verdict: OverdueVerdict;
    try { verdict = this.host.overdue(e.job, { asked, elapsedMs: e.elapsed }); } catch { verdict = 'wait'; }
    if (verdict === 'wait') { this.arm(e, K.tickMs); return; }
    if (verdict !== 'read') { this.settle(e, verdict); return; }
    if (e.late) { if (e.cause) this.settle(e, e.cause); else this.arm(e, K.tickMs); return; } // once, never a second time
    e.late = true; e.lateAfter = e.cause ?? 'not-asked'; e.cause = null; e.elapsed = 0;
    let reader: number | null = null;
    try { reader = this.host.readLate(e.job); } catch { reader = null; }
    if (!e.open) return;
    if (reader === null) { this.settle(e, e.lateAfter); return; }
    if (e.job) e.job.sender = reader;
    this.arm(e, K.tickMs);
  }

  private settle(e: Entry, by: ReadingCancelBy, preferNoted = false): void {
    const heard = e.phase === 'heard';
    this.close(e); e.phase = 'settled';
    try { this.ports.write(by, preferNoted, e.id, heard); } catch { /* journal only */ } // I-209 stage voice: the row is the reply's owner's
  }
}
