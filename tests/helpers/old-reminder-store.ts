// How reminders.json was read and written by the build before repeating reminders (kept for tests only: saved by an older build, then upgraded again).
// I-188 #13: the reminders the user asked her for ("明天八点提醒我交报告"), local only, in `<profile>/reminders.json`. They are the user's: each is filed
// with the character on the desktop when it was asked, and whoever is on the desktop when it comes says it (her own alarms stay each their own).
// What is kept: the time, the user's own short words of what to remind (they go nowhere but her own prompt when it is time), whether the
// time was a guess, and the state. A reminder fires at most once: it is marked 'fired' in memory the moment her line is delivered, before
// the write, and a fired, cancelled or missed one is never due again (kept two days so a restart cannot bring it back). Unreadable file:
// left as it is; nothing is added or fired this session (fail closed).
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { atomicWriteFile, type AtomicFileWriter } from '../../electron/foundation/atomic-file';
import type { HeldFile } from '../../electron/foundation/held-file';
import { MOMENT_KNOBS, type MomentKnobs } from '../../shared/behaviors/moments/knobs';
import { spokenLineMax } from '../../shared/foundation/spoken-line';
import { moveTimes } from '../../shared/foundation/mood-clock';

export const REMINDER_STATES = ['due', 'fired', 'cancelled', 'missed'] as const;
export type ReminderState = (typeof REMINDER_STATES)[number];
export interface StoredReminder {
  readonly id: string;
  readonly characterId: string;
  readonly dueAt: number;
  readonly what: string;
  readonly guessed: boolean;
  readonly createdAt: number;
  state: ReminderState;
  tries: number;
  nextTryAt: number;
  endedAt?: number;
  /** A clock put ahead jumped over its hour: it counts as late from here, not from its hour (kept in the file, so a restart does not give it up). */
  lateFrom?: number;
  /** Whom the user said it to, when that was someone else on stage than the one it is filed with. */
  to?: string;
  /** I-195: her own alarm (electron/initiative/moments/alarm-store.ts), not the user's reminder; the user's reminder methods never see these. */
  by?: 'her';
  /** I-195: what her alarm waits for (an AlarmEvent word or a word the user may say), whether it was seen (armed), and when it is given up (event and word ones). */
  on?: string;
  talk?: string;
  armed?: boolean;
  expiresAt?: number;
}

const HOUR = 3_600_000;
const KEEP_ENDED_MS = 48 * HOUR;
const MAX_ITEMS = 200;
const ID = /^[A-Za-z0-9_-]{1,64}$/u;

export class ReminderStore {
  protected items: StoredReminder[] = [];
  private state: 'unloaded' | 'loading' | 'ready' | 'blocked' = 'unloaded';
  private queue: Promise<void> = Promise.resolve();
  /** Deleted with her memories: a read of the file that began before does not bring hers back. */
  private readonly gone = new Set<string>();
  /** Deleting her takes her items out of the file inside this write queue, and finding her back puts them in again; memory follows both (electron/memory/recycle/character-files.ts). */
  readonly recyclable: HeldFile = {
    hold: run => { const result = this.queue.then(run, run); this.queue = result.then(() => undefined, () => undefined); return result; },
    held: (characterId, value) => {
      this.items = this.items.filter(item => item.characterId !== characterId);
      if (value === undefined) { this.gone.add(characterId); return; }
      this.gone.delete(characterId);
      this.items.push(...(Array.isArray(value) ? value : []).map(readItem).filter((item): item is StoredReminder => item !== null));
    },
  };
  constructor(private readonly file: () => string | null, private readonly write: AtomicFileWriter = atomicWriteFile,
    protected readonly knobs: MomentKnobs = MOMENT_KNOBS, protected readonly createId: () => string = randomUUID) {}

  async load(): Promise<void> {
    if (this.state !== 'unloaded') return;
    const file = this.file();
    if (!file) return;
    this.state = 'loading';
    let text: string;
    try { text = await readFile(file, 'utf8'); }
    catch (error) { this.state = (error as NodeJS.ErrnoException)?.code === 'ENOENT' ? 'ready' : 'unloaded'; return; } // held by another program: read again at the next look
    try {
      const value: unknown = JSON.parse(text);
      const record = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
      if (!record || record.version !== 1 || !Array.isArray(record.items)) throw new Error('Invalid reminders');
      const seen = new Set<string>(); // two rows with one id (a merged file) stay two: looked up by id, one would be fired for the other
      const loaded = record.items.map(readItem).filter((item): item is StoredReminder => item !== null)
        .map(item => { const id = seen.has(item.id) ? this.createId().replace(/[^A-Za-z0-9_-]/gu, '').slice(0, 64) : item.id; seen.add(id); return id === item.id ? item : { ...item, id }; });
      const known = new Set(this.items.map(item => item.id));
      this.items = [...loaded.filter(item => !known.has(item.id) && !this.gone.has(item.characterId)), ...this.items].slice(-MAX_ITEMS);
      this.state = 'ready';
    } catch { this.state = 'blocked'; }
  }

  /** Whether the file was read (or none was there yet); a blocked file stays as it is and nothing is added or fired this session. */
  get ready(): boolean { if (this.state === 'unloaded') void this.load(); return this.state === 'ready'; }

  /** A new reminder for this character; null when not ready, the words are empty or the character has too many waiting. */
  add(characterId: string, request: { dueAt: number; what: string; guessed: boolean; to?: string }, now: number): StoredReminder | null {
    if (!this.ready || !characterId || !Number.isFinite(request.dueAt) || request.dueAt <= now) return null;
    const what = Array.from(String(request.what ?? '').replace(/[\u0000-\u001f\u007f]/gu, ' ').trim()).slice(0, spokenLineMax(String(request.what ?? ''), this.knobs.reminder.whatChars)).join('');
    if (this.waiting(characterId).length >= this.knobs.reminder.perCharacter) return null;
    const item: StoredReminder = { id: this.createId().replace(/[^A-Za-z0-9_-]/gu, '').slice(0, 64) || `r${now}`, characterId, dueAt: request.dueAt, what: what || '到点了',
      guessed: request.guessed === true, createdAt: now, state: 'due', tries: 0, nextTryAt: request.dueAt, ...(request.to ? { to: request.to } : {}) };
    this.items.push(item);
    this.persist(now);
    return { ...item };
  }

  /** Cancels this one reminder if it is still waiting (the target was picked by cancel-target.ts). Returns it, or null. */
  cancel(_desktop: string, id: string, now: number): StoredReminder | null {
    if (!this.ready) return null;
    const item = this.theUsers().find(entry => entry.id === id);
    if (!item) return null;
    item.state = 'cancelled'; item.endedAt = now;
    this.persist(now);
    return { ...item };
  }

  /** The user went on and said what it is for ("十分钟后提醒我" … "喝水"): the same reminder, with its words. Null when it does not wait any more. */
  reword(_desktop: string, id: string, words: string, now: number): StoredReminder | null {
    const item = this.theUsers().find(entry => entry.id === id), what = Array.from(words.replace(/[\u0000-\u001f\u007f]/gu, ' ').trim()).slice(0, spokenLineMax(words, this.knobs.reminder.whatChars)).join('');
    if (!item || !what) return null;
    Object.assign(item, { what });
    this.persist(now);
    return { ...item };
  }

  /** The rest of the user's sentence said it was another one: a cancelled one waits again. */
  restore(_desktop: string, id: string, now: number): boolean {
    const item = this.ready ? this.items.find(entry => entry.id === id && entry.by !== 'her' && entry.state === 'cancelled') : undefined;
    if (!item) return false;
    item.state = 'due'; delete item.endedAt;
    this.persist(now);
    return true;
  }

  /** One reminder's state (null: not known: gone, or the store is not ready). */
  stateOf(id: string): ReminderState | null { return this.ready ? this.items.find(item => item.id === id)?.state ?? null : null; }

  /** The user's waiting reminders filed with this character (her own alarms, I-195, are kept apart: AlarmStore). */
  waiting(characterId: string): StoredReminder[] { return this.theUsers().filter(item => item.characterId === characterId); }

  /** All of the user's waiting reminders, whoever they were said to: the one on the desktop says them and takes them away. */
  theUsers(): StoredReminder[] { return this.ready ? this.items.filter(item => item.state === 'due' && item.by !== 'her') : []; }

  /**
   * The earliest of the user's reminders whose time has come and whose next try is due; one too late (past lateHours) becomes 'missed'
   * on the way (returned in `missed` so the caller can journal it).
   */
  due(_desktop: string, now: number, skip?: ReadonlySet<string>): { item: StoredReminder | null; missed: StoredReminder[] } {
    const missed: StoredReminder[] = [];
    if (!this.ready) return { item: null, missed };
    for (const item of this.theUsers()) {
      if (this.tooLate(item, now)) { item.state = 'missed'; item.endedAt = now; missed.push({ ...item }); }
    }
    if (missed.length) this.persist(now);
    const item = this.theUsers().filter(entry => entry.dueAt <= now && entry.nextTryAt <= now && !skip?.has(entry.id)).sort((a, b) => a.dueAt - b.dueAt)[0] ?? null;
    return { item: item ? { ...item } : null, missed };
  }

  /** It still waits, but its hour is yet to come (the clock was set back after it had come). */
  early(id: string, now: number): boolean { const item = this.items.find(entry => entry.id === id); return item?.state === 'due' && item.dueAt > now; }

  /** Given up: this long past its hour. */
  protected lateHours(_item: StoredReminder): number { return this.knobs.reminder.lateHours; }
  protected tooLate(item: StoredReminder, now: number): boolean { return now - Math.max(item.dueAt, item.lateFrom ?? -Infinity) > this.lateHours(item) * HOUR; }

  /**
   * The computer's clock was moved by `by` and says `now` (the moments host tells, once for the user's and hers). An hour of the day stays that hour;
   * the wait before another try and, for one of hers that has no hour, since when and until when it waits come along.
   */
  clockMoved(by: number, now: number): void {
    if (this.state !== 'ready') return;
    const waiting = this.items.filter(item => item.state === 'due');
    for (const item of waiting) {
      const waits = !!item.on || !!item.talk, hourless = waits && item.dueAt <= item.createdAt;
      if (item.lateFrom !== undefined) moveTimes(by, item, 'lateFrom');
      // Ahead: one whose hour was still to come is late from now; one already past it stays as late as it really was.
      if (!hourless && by > 0 && item.dueAt <= now) item.lateFrom = item.dueAt > now - by ? now : Math.max(item.dueAt + by, item.lateFrom ?? -Infinity);
      if (hourless) moveTimes(by, item, 'dueAt', 'nextTryAt', 'expiresAt');
      else if (item.nextTryAt !== item.dueAt) moveTimes(by, item, 'nextTryAt');
      moveTimes(by, item, 'createdAt'); // all of them: the order she and the user count them in stays
      if (waits && !hourless) (item as { createdAt: number }).createdAt = Math.min(item.createdAt, item.dueAt - 1); // "has an hour" is read off these two
    }
    if (waiting.length) this.persist(now);
  }

  /** Her line about it was delivered: fired, never due again. Returns false when it was not waiting (already fired, cancelled, gone). */
  fired(id: string, now: number): boolean {
    const item = this.items.find(entry => entry.id === id);
    if (!item || item.state !== 'due') return false;
    item.state = 'fired'; item.endedAt = now;
    this.persist(now);
    return true;
  }

  /** When it is tried again, while it waits. */
  nextTry(id: string): number | null { return this.items.find(entry => entry.id === id && entry.state === 'due')?.nextTryAt ?? null; }

  /** One of the user's on its last try or past it: it is not asked about again but said in this computer's words (reminder-anyway.ts). */
  lastTry(id: string): boolean { return this.theUsers().some(item => item.id === id && item.tries >= this.knobs.reminder.tries - 1); }

  /**
   * A try that did not end in her saying it: the next one after retryMinutes, one the user asked for after theirsRetrySeconds while
   * it has tries left (2026-12-27: it was said ten minutes late when she twice chose to say nothing). After `tries` tries one of hers is 'missed'; one the user asked for
   * never is for that (it waits until said, taken back, or lateHours). Returns the new state.
   */
  tried(id: string, now: number): ReminderState | null {
    const item = this.items.find(entry => entry.id === id);
    if (!item || item.state !== 'due') return null;
    item.tries += 1;
    if (item.by === 'her' && item.tries >= this.knobs.reminder.tries) { item.state = 'missed'; item.endedAt = now; }
    else item.nextTryAt = now + (item.by !== 'her' && item.tries < this.knobs.reminder.tries ? this.knobs.reminder.theirsRetrySeconds * 1000 : this.knobs.reminder.retryMinutes * 60_000);
    this.persist(now);
    return item.state;
  }

  protected persist(now: number): void {
    this.items = this.items.filter(item => item.state === 'due' || now - (item.endedAt ?? now) <= KEEP_ENDED_MS).slice(-MAX_ITEMS);
    const file = this.file();
    if (!file || this.state !== 'ready') return;
    // Made at its turn in the queue: what a deletion took out meanwhile is not written back.
    this.queue = this.queue.then(() => this.write(file, JSON.stringify({ version: 1, items: this.items }))).catch(() => { /* The next change writes the whole list again. */ });
  }

  flush(): Promise<void> { return this.queue; }
}

function readItem(raw: unknown): StoredReminder | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const v = raw as Record<string, unknown>;
  const num = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : NaN;
  if (typeof v.id !== 'string' || !ID.test(v.id) || typeof v.characterId !== 'string' || !v.characterId || v.characterId.length > 200 || typeof v.what !== 'string'
    || v.what.length > 200 || !(REMINDER_STATES as readonly unknown[]).includes(v.state) || Number.isNaN(num(v.dueAt)) || Number.isNaN(num(v.createdAt))) return null;
  return { id: v.id, characterId: v.characterId, dueAt: num(v.dueAt), what: v.what, guessed: v.guessed === true, createdAt: num(v.createdAt), state: v.state as ReminderState,
    tries: Number.isInteger(v.tries) && (v.tries as number) >= 0 ? v.tries as number : 0, nextTryAt: Number.isNaN(num(v.nextTryAt)) ? num(v.dueAt) : num(v.nextTryAt),
    ...(Number.isFinite(num(v.endedAt)) ? { endedAt: num(v.endedAt) } : {}),
    ...(Number.isFinite(num(v.lateFrom)) ? { lateFrom: num(v.lateFrom) } : {}),
    ...(typeof v.to === 'string' && v.to && v.to.length <= 200 ? { to: v.to } : {}),
    ...(v.by === 'her' ? { by: 'her' as const, ...(typeof v.on === 'string' && v.on.length <= 40 ? { on: v.on } : {}), ...(typeof v.talk === 'string' && v.talk.length <= 80 ? { talk: v.talk } : {}),
      ...(v.armed === true ? { armed: true } : {}), ...(Number.isFinite(num(v.expiresAt)) ? { expiresAt: num(v.expiresAt) } : {}) } : {}) };
}
