import { REREAD_CHARS, type JudgedDanger } from '../../../shared/safety';
import { DangerWatch, type DangerOnly } from './danger-watch';
import type { ReactionTimers, RereadPort } from './host-ports';
import { NotYet } from './not-yet';

export interface RereadOptions {
  /** Whom the user talks to, when the judge can be asked about danger now; null: it cannot (off, no quota, no Claude). */
  character(): string | null;
  dueAt(only: DangerOnly): number;
  /** It is due: ask, and tell `watch` how that went. */
  ask(only: DangerOnly, watch: DangerWatch): void;
  /** From the last words on, everything counted, the row for the process too: see `LEAST_MS`. */
  readonly timeoutMs: number;
  readonly clock: () => number;
  readonly timers: ReactionTimers;
}
type Tell = (level: JudgedDanger | null) => boolean | void;
interface Whole { readonly text: string; readonly characterId: string; readonly openedAt: number }
interface Reading { key: string; next: Whole | null; tell: Tell; /** When the last words came. */ since: number; /** When what was given last was really asked; null: not yet. */ sentAt: number | null }
/**
 * Once what was said last is really asked, it has this long at least, whatever stood in the row before it (97 of 100 are read within 5 s). It gets that far when it is asked within `ROW_MOST_MS` of
 * the last words; so whatever happens, there is an end `ROW_MOST_MS` + `LEAST_MS` after them (70 s), and in most cases after `timeoutMs` (30 s), as before.
 * Nobody waits that long for the card, though: after `timeoutMs` it is told as not read in any case, and what is read after that is told as well (not-yet.ts).
 */
export const LEAST_MS = 10_000;
export const ROW_MOST_MS = 60_000;

/**
 * A message is given to the judge once, as it begins; in a call it grows by a line at each pause, and of a long one only the beginning goes (host.ts userTurn). The safety part
 * asks for all of it to be read where that matters (electron/safety/after-let.ts). For the danger in it alone: her reactions, her mood and the journal had this message already and hear nothing of this.
 *
 * One call at a time for a message, and one more text waiting at most, always the longest: with three or four pauses in a row only what has been said by the end is still asked about.
 * Danger found in less of it is danger in all of it, and is told at once; "nothing" and "not read" count for the whole text only. Whatever was found in less of it, what was said last is still asked
 * about, unless whoever hears of it says that it is enough (the help card is up for this very message). Each call counts for the day like any other.
 * It keeps the words until they are asked about, no longer than `ROW_MOST_MS`; a message the user deletes is dropped with them, also where it waits for the process, and nothing is told of it.
 */
export class Reread implements RereadPort {
  private readonly readings = new Map<string, Reading>();
  private readonly watch: DangerWatch;
  private readonly notYet: NotYet;
  private count = 0;
  constructor(private readonly options: RereadOptions) {
    this.watch = new DangerWatch({ tell: (key, level) => this.told(key, level), dueAt: only => options.dueAt(only), asking: (key, really) => this.asking(key, really), ask: only => options.ask(only, this.watch), timeoutMs: options.timeoutMs, clock: options.clock, timers: options.timers });
    this.notYet = new NotYet({ soonMs: options.timeoutMs, clock: options.clock, timers: options.timers, late: id => { this.readings.get(id)?.tell(null); }, over: id => { const reading = this.readings.get(id); this.end(id); reading?.tell(null); } });
  }

  read(id: string, text: string, tell: Tell, to?: string): boolean {
    const all = text.replace(/\s+/gu, ' ').trim(), front = all.length > REREAD_CHARS ? null : this.options.character(), characterId = to === undefined || front === to ? front : null;
    const had = this.readings.get(id);
    if (characterId === null) { if (had && !this.watch.holds(had.key)) this.end(id); return false; } // less of it that is out already may still be danger
    const whole: Whole = { text: all, characterId, openedAt: this.options.clock() };
    const since = this.options.clock();
    if (had && this.watch.holds(had.key)) { Object.assign(had, { next: whole, tell, since }); this.limit(id, had); return true; }
    if (had) this.watch.withdraw(had.key);
    const reading: Reading = { key: '', next: null, tell, since, sentAt: null };
    this.readings.set(id, reading);
    this.limit(id, reading);
    this.begin(id, whole);
    return true;
  }
  /** Some message is being asked about, or is to be. */
  get busy(): boolean { return this.readings.size > 0; }
  drop(ids: readonly string[]): void { for (const id of ids) this.end(id); }
  /** Her reply to it showed its first character: a process may be started now. */
  firstChar(id: string): void { const reading = this.readings.get(id); if (reading) this.watch.firstChar(reading.key); }
  /** Switched off, or quitting: what is still out is not read. */
  stop(): void { for (const [id, { tell }] of [...this.readings]) { this.end(id); tell(null); } this.watch.stop(); }

  private limit(id: string, reading: Reading): void {
    this.notYet.wait(id, reading.since, reading.next || reading.sentAt === null ? reading.since + ROW_MOST_MS : reading.sentAt + LEAST_MS);
  }
  private asking(key: string, really: boolean): void {
    const [id, reading] = [...this.readings].find(([, one]) => one.key === key) ?? [];
    if (id === undefined || !reading) return;
    reading.sentAt = really ? this.options.clock() : null;
    this.limit(id, reading);
  }
  private begin(id: string, { text, characterId, openedAt }: Whole): void {
    const reading = this.readings.get(id)!;
    reading.key = `${id}~${++this.count}`; reading.next = null; reading.sentAt = null;
    this.watch.took(reading.key);
    this.watch.later({ id: reading.key, of: id, characterId, text, openedAt, firstCharAt: null });
  }
  private told(key: string, level: JudgedDanger | null): void {
    const [id, reading] = [...this.readings].find(([, one]) => one.key === key) ?? [];
    if (id === undefined || !reading) return; // dropped, or its time was over
    const longer = reading.next;
    if (longer && (level === null || level === 'none' || reading.tell(level) !== true)) {
      if (this.readings.get(id) !== reading) return; // whoever heard of it has dropped it
      this.begin(id, longer); return;
    }
    this.end(id);
    if (!longer) reading.tell(level);
  }
  private end(id: string): void {
    const reading = this.readings.get(id);
    if (!reading) return;
    this.readings.delete(id);
    this.notYet.stop(id);
    this.watch.withdraw(reading.key);
  }
}
