// I-317: repeating reminders, local only, in `<profile>/reminder-repeats.json` (docs/claude/2026-12-28-repeat-reminders.md). The file holds the
// rules. Only the next occurrence of each stands in reminders.json, as an ordinary reminder, so it is said, retried and given up as any other, and
// an earlier version reads that file as before (it never looks at this one). When the occurrence is over the next one is put in:
//  - said, skipped or given up: the next day that is a day of the rule, never the same day twice (also with the clock set back);
//  - the computer was off for days: only the latest one that has come, never each of them;
//  - the hour is the local clock's (summer time, another time zone, a moved clock: an occurrence yet to come is put at the rule's hour again);
//  - cancelled by any way a single reminder is cancelled: only that once is over; a rule ends only by stop() (the page's button, or a plain
//    "stop" read by the small model);
//  - a file saved by an earlier version loses the mark that says an item is an occurrence: it is put back.
// An unreadable file is left as it is; nothing is added or changed this session (fail closed).
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { atomicWriteFile, type AtomicFileWriter } from '../../foundation/atomic-file';
import type { HeldFile } from '../../foundation/held-file';
import { SavedFile } from '../../foundation/saved-file';
import type { RepeatSchedule } from '../../../shared/behaviors/moments/reminder-repeat';
import { MOMENT_KNOBS, type MomentKnobs } from '../../../shared/behaviors/moments/knobs';
import { wallTime } from '../../../shared/foundation/wall-clock';
import type { ReminderStore, StoredReminder } from './reminder-store';
import { dayMarks, ruleSignature, type DayMark } from './reminder-days';

export interface RepeatRule extends RepeatSchedule {
  readonly id: string;
  readonly characterId: string;
  what: string;
  readonly guessed: boolean;
  readonly createdAt: number;
  /** The first day it may come ("从明天开始"). */
  readonly start: string;
  /** The last day whose occurrence is over ('' : none yet). */
  done: string;
  /** Single days that do not come (that once was moved to another time). */
  skips?: string[];
  /** The occurrence that waits in reminders.json, and the one before it. */
  itemId: string | null;
  lastItemId: string | null;
  readonly to?: string;
}

/** As many as one character may hold. */
const PER_CHARACTER = 12;
const HOUR = 3_600_000;
/** How many changes can be taken back, and how many stopped occurrences are remembered. */
const KEEP = 40;
const ID = /^[A-Za-z0-9_-]{1,64}$/u;
const DAY = /^\d{4}-\d{2}-\d{2}$/u;
const dayKey = (at: number): string => { const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const daysOn = (now: number, by: number): Date => { const d = new Date(now); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + by); };

/** A day the rule may still come on. A `done` more than a week ahead of the clock was written under a wrong clock and holds nothing back. */
function open(rule: RepeatRule, day: Date, now: number): boolean {
  const key = dayKey(day.getTime());
  return rule.days.includes(day.getDay()) && key >= rule.start && !rule.skips?.includes(key) && (key > rule.done || rule.done > dayKey(daysOn(now, 8).getTime()));
}
const at = (rule: RepeatRule, day: Date): number => wallTime(day.getFullYear(), day.getMonth(), day.getDate(), rule.hour, rule.minute, day.getTime() - 1);

/** The first occurrence after `now`. */
export function nextAt(rule: RepeatRule, now: number): number | null {
  for (let i = 0; i <= 15; i++) { const day = daysOn(now, i); if (open(rule, day, now) && at(rule, day) > now) return at(rule, day); }
  return null;
}
/** The latest occurrence that has come since the rule was made. */
function latestAt(rule: RepeatRule, now: number): number | null {
  for (let i = 0; i <= 7; i++) { const day = daysOn(now, -i); if (open(rule, day, now) && at(rule, day) <= now && at(rule, day) >= rule.createdAt) return at(rule, day); }
  return null;
}

export class RepeatReminders {
  private items: RepeatRule[] = [];
  private readonly groups = new Map<string, string[]>();
  private state: 'unloaded' | 'loading' | 'ready' | 'blocked' = 'unloaded';
  private readonly saved: SavedFile;
  private readonly gone = new Set<string>();
  /** The occurrences of stopped rules: one still waiting in reminders.json (that save was lost) is never said. */
  private stopped: string[] = [];
  /** The moved times a stopped rule took with it. */
  private readonly moved = new Map<string, readonly string[]>();
  /** Rules stopped this session, to be put back (the page's button, a sentence taken back). */
  private readonly removed = new Map<string, RepeatRule>();
  private log: { readonly n: number; readonly undo: () => void }[] = [];
  private changes = 0;
  /** Deleting her takes her rules out of the file inside this write queue, and finding her back puts them in again (character-files.ts). */
  readonly recyclable: HeldFile = {
    hold: run => this.saved.hold(run),
    held: (characterId, value) => {
      this.items = this.items.filter(rule => rule.characterId !== characterId);
      // A stop made before is not taken back into the file afterwards.
      for (const [id, rule] of this.removed) if (rule.characterId === characterId) this.removed.delete(id);
      if (value === undefined) { this.gone.add(characterId); this.saved.forget(`${characterId}\n`); return; }
      this.gone.delete(characterId);
      this.items.push(...(Array.isArray(value) ? value : []).map(readRule).filter((rule): rule is RepeatRule => rule !== null));
      this.saved.forget(`${characterId}\n`);
    },
  };

  constructor(private readonly file: () => string | null, private readonly reminders: () => ReminderStore | undefined,
    write: AtomicFileWriter = atomicWriteFile, private readonly knobs: MomentKnobs = MOMENT_KNOBS, private readonly createId: () => string = randomUUID,
    /** Whether that character is there: one deleted by an earlier version keeps her rules in the file, and nothing of them comes or is listed. */
    private readonly exists: (characterId: string) => boolean = () => true) {
    this.saved = new SavedFile(() => { const to = this.file(); return to && this.state === 'ready' ? { file: to, data: JSON.stringify({ version: 1, items: this.items, ...(this.stopped.length ? { stopped: this.stopped } : {}) }) } : null; }, write,
      () => new Map(this.items.map(rule => [`${rule.characterId}\n${rule.to ?? rule.characterId}\n${rule.id}`, `d|${rule.hour}|${rule.minute}|${rule.days.join()}|${rule.what}|${rule.skips?.join() ?? ''}`])));
  }

  /** Where the changes stand now; `since` gives what takes back those made after, newest first. */
  mark(): number { return this.changes; }
  since(mark: number): (() => void)[] { return this.log.filter(entry => entry.n > mark).reverse().map(entry => entry.undo); }
  private changed(undo: () => void): void { this.log = [...this.log.slice(1 - KEEP), { n: ++this.changes, undo }]; }

  /** A stopped rule is there again, as it was. */
  restore(id: string, now: number): boolean {
    const rule = this.removed.get(id);
    if (!this.ready || !rule || this.items.some(entry => entry.id === id)) return false;
    this.removed.delete(id);
    for (const item of this.moved.get(id) ?? []) this.reminders()?.revive(item, null, now);
    this.stopped = this.stopped.filter(itemId => itemId !== rule.itemId);
    this.items.push({ ...rule, itemId: null });
    if (rule.itemId) this.reminders()?.revive(rule.itemId, null, now);
    const back = this.items.at(-1)!;
    back.itemId = rule.itemId && this.reminders()?.stateOf(rule.itemId) === 'due' ? rule.itemId : null;
    this.persist();
    this.tick(now);
    return true;
  }

  async load(): Promise<void> {
    if (this.state !== 'unloaded') return;
    const file = this.file();
    if (!file) return;
    this.state = 'loading';
    let text: string;
    try { text = await readFile(file, 'utf8'); }
    catch (error) { this.state = (error as NodeJS.ErrnoException)?.code === 'ENOENT' ? 'ready' : 'unloaded'; return; }
    try {
      const value = JSON.parse(text) as { version?: unknown; items?: unknown; stopped?: unknown } | null;
      if (!value || value.version !== 1 || !Array.isArray(value.items)) throw new Error('Invalid repeating reminders');
      const known = new Set(this.items.map(rule => rule.id));
      this.items = [...value.items.map(readRule).filter((rule): rule is RepeatRule => rule !== null && !known.has(rule.id) && !this.gone.has(rule.characterId)), ...this.items];
      if (Array.isArray(value.stopped)) this.stopped = value.stopped.filter((id): id is string => typeof id === 'string' && ID.test(id)).slice(-KEEP);
      this.state = 'ready';
      this.saved.loaded();
    } catch { this.state = 'blocked'; }
  }

  get ready(): boolean { if (this.state === 'unloaded') void this.load(); return this.state === 'ready'; }

  /** All of them, whoever they were said to (the one on the desktop says them, as with single ones). */
  all(): RepeatRule[] { return this.ready ? this.items.filter(rule => this.exists(rule.characterId)).map(rule => ({ ...rule })) : []; }
  /** The rule whose waiting (or just said) occurrence this is. */
  ofItem(itemId: string): RepeatRule | null { const rule = this.ready ? this.items.find(entry => entry.itemId === itemId || entry.lastItemId === itemId) : undefined; return rule ? { ...rule } : null; }

  /** A new rule and its first occurrence. The same one asked for again stays one (`had`). Null: not ready, or too many. */
  add(characterId: string, asked: RepeatSchedule & { what: string; guessed: boolean; startTomorrow: boolean; to?: string }, now: number): { rule: RepeatRule; had: boolean } | null {
    const store = this.reminders();
    if (!this.ready || !store?.ready || !characterId) return null;
    const what = asked.what || '到点了', same = this.items.find(rule => rule.characterId === characterId && rule.what === what && rule.hour === asked.hour
      && rule.minute === asked.minute && rule.days.join() === asked.days.join());
    if (same) { this.tick(now); return { rule: { ...same }, had: true }; }
    if (this.items.filter(rule => rule.characterId === characterId).length >= PER_CHARACTER) return null;
    const rule: RepeatRule = { id: this.createId().replace(/[^A-Za-z0-9_-]/gu, '').slice(0, 64) || `p${now}`, characterId, what, hour: asked.hour, minute: asked.minute,
      days: [...asked.days], guessed: asked.guessed, createdAt: now, start: dayKey(daysOn(now, asked.startTomorrow ? 1 : 0).getTime()), done: '', itemId: null, lastItemId: null,
      ...(asked.to ? { to: asked.to } : {}) };
    const first = nextAt(rule, now);
    if (first === null) return null;
    // The single one asked for a moment ago at the very same time becomes the first of these.
    const twin = store.theUsers().find(item => item.characterId === characterId && item.what === what && Math.abs(item.dueAt - first) < 60_000);
    const item = twin ?? store.place(characterId, { dueAt: first, what, guessed: rule.guessed, ...(rule.to ? { to: rule.to } : {}) }, now);
    if (!item) return null;
    if (twin) store.ofRule(twin.id, true, now);
    rule.itemId = item.id;
    this.items.push(rule);
    this.changed(() => {
      this.items = this.items.filter(entry => entry.id !== rule.id);
      const waiting = rule.itemId;
      if (waiting && waiting === twin?.id) this.reminders()?.ofRule(waiting, false, now);
      else if (waiting) this.reminders()?.cancel(rule.characterId, waiting, now);
      this.persist();
    });
    this.persist();
    return { rule: { ...rule }, had: false };
  }

  /** Keeps each rule's one occurrence in reminders.json (on the one-second clock, and before the user's words are read). */
  tick(now: number): void {
    const store = this.reminders();
    if (!this.ready || !store?.ready) return;
    let changed = false;
    for (const rule of [...this.items]) {
      let item: StoredReminder | null = rule.itemId ? store.find(rule.itemId) : null;
      // Another character's (two daily ones alike once shared it): hers is put in on its own.
      if (item && item.characterId !== rule.characterId) { item = null; rule.itemId = null; changed = true; }
      if (!this.exists(rule.characterId)) {
        if (item?.state === 'due') { store.supersede(item.id, now); rule.itemId = null; changed = true; }
        continue;
      }
      // The once that was over waits again (words that put a cancel right): it is the one that waits, not the one put in after it.
      const last = rule.lastItemId ? store.find(rule.lastItemId) : null;
      if (last?.state === 'due' && last.id !== item?.id) {
        store.revive(last.id, rule.itemId, now);
        rule.done = dayKey(daysOn(last.dueAt, -1).getTime()); rule.itemId = last.id; rule.lastItemId = null; item = last; changed = true;
      }
      if (item && item.state !== 'due') {
        if (dayKey(item.dueAt) > rule.done) rule.done = dayKey(item.dueAt);
        rule.lastItemId = item.id; rule.itemId = null; item = null; changed = true;
      }
      if (item && !item.again) store.ofRule(item.id, true, now);
      if (item && item.what !== rule.what) { rule.what = item.what; changed = true; } // the user went on and said what it is for
      let want: number | null;
      if (item) {
        want = item.dueAt > now ? nextAt(rule, now) : latestAt(rule, now);
        // An occurrence that has come is left to the store (late, or given up), unless a later one has come too.
        if (want === null || want === item.dueAt || (item.dueAt <= now && dayKey(want) <= dayKey(item.dueAt))) continue;
        store.supersede(item.id, now);
      } else {
        const latest = latestAt(rule, now);
        want = latest !== null && now - latest <= this.knobs.reminder.lateHours * HOUR ? latest : nextAt(rule, now);
      }
      // Already put in for that time and the rules file did not get to say so: that one, not a second.
      const held = want === null ? null : store.occurrence(rule.characterId, rule.what, want, new Set(this.items.flatMap(entry => entry !== rule && entry.itemId ? [entry.itemId] : [])));
      if (held && held.state !== 'due') { if (dayKey(held.dueAt) > rule.done) { rule.done = dayKey(held.dueAt); rule.lastItemId = held.id; changed = true; } continue; }
      const placed = want === null ? null : held ?? store.place(rule.characterId, { dueAt: want, what: rule.what, guessed: false, ...(rule.to ? { to: rule.to } : {}) }, now);
      if ((placed?.id ?? null) !== rule.itemId) { rule.itemId = placed?.id ?? null; changed = true; }
    }
    for (const id of this.stopped) if (store.stateOf(id) === 'due') store.supersede(id, now);
    if (changed) this.persist();
  }

  /** Stopped for good: the rule goes, and what waits of it. */
  stop(id: string, now: number): RepeatRule | null {
    const rule = this.ready ? this.items.find(entry => entry.id === id) : undefined;
    if (!rule) return null;
    if (rule.itemId) { this.reminders()?.cancel(rule.characterId, rule.itemId, now); this.stopped = [...this.stopped.slice(1 - KEEP), rule.itemId]; }
    this.items = this.items.filter(entry => entry !== rule);
    this.removed.set(rule.id, { ...rule });
    // Times of it that were moved elsewhere are its too: they do not ring either, and come back with it.
    const moved = (this.reminders()?.theUsers() ?? []).filter(item => item.of?.rule === id).map(item => item.id);
    for (const item of moved) this.reminders()?.cancel(rule.characterId, item, now);
    this.moved.set(rule.id, moved);
    this.changed(() => { this.restore(rule.id, now); });
    this.persist();
    return { ...rule };
  }

  /** Not today: the next day of the rule stays. `already`: today's is over; `not-today`: it does not come today. */
  skip(id: string, now: number): 'skipped' | 'already' | 'not-today' | null {
    this.tick(now);
    const rule = this.ready ? this.items.find(entry => entry.id === id) : undefined, store = this.reminders();
    if (!rule || !store) return null;
    const today = dayKey(now), item = rule.itemId ? store.find(rule.itemId) : null;
    if (item?.state === 'due' && dayKey(item.dueAt) <= today) {
      const before = { done: rule.done, last: rule.lastItemId };
      store.supersede(item.id, now, true);
      rule.done = today; rule.lastItemId = item.id; rule.itemId = null;
      this.persist();
      this.tick(now);
      this.changed(() => {
        const back = this.items.find(entry => entry.id === id);
        if (!back) return;
        this.reminders()?.revive(item.id, back.itemId, now);
        back.done = before.done; back.lastItemId = before.last; back.itemId = item.id;
        this.persist();
      });
      return 'skipped';
    }
    return rule.done === today || rule.days.includes(new Date(now).getDay()) ? 'already' : 'not-today';
  }

  /** That one day does not come (`key` is today or later): its occurrence, if it waits, is over. False: nothing of that day could be held back. */
  skipDay(id: string, key: string, now: number): boolean {
    this.tick(now);
    if (key === dayKey(now)) return this.skip(id, now) === 'skipped';
    const rule = this.ready ? this.items.find(entry => entry.id === id) : undefined, store = this.reminders();
    if (!rule || !store || key < dayKey(now) || rule.skips?.includes(key)) return false;
    rule.skips = [...(rule.skips ?? []).filter(day => day >= dayKey(now)).slice(-9), key];
    const item = rule.itemId ? store.find(rule.itemId) : null, waited = item?.state === 'due' && dayKey(item.dueAt) === key ? item : null;
    if (waited) { store.supersede(waited.id, now, true); rule.itemId = null; }
    this.persist();
    this.tick(now);
    this.changed(() => {
      const back = this.items.find(entry => entry.id === id);
      if (!back) return;
      back.skips = back.skips?.filter(day => day !== key);
      if (waited) { this.reminders()?.revive(waited.id, back.itemId, now); back.itemId = waited.id; }
      this.persist();
    });
    return true;
  }

  /**
   * A day that did not come as usual does again: skipped, "not today" before its time, or moved (the moved one is then taken out). False: that day
   * comes as usual anyway, or is over.
   */
  unskipDay(id: string, key: string, now: number): boolean {
    this.tick(now);
    const rule = this.ready ? this.items.find(entry => entry.id === id) : undefined, store = this.reminders();
    if (!rule || !store || !dayMarks(rule, store, now).some(mark => mark.day === key)) return false;
    const moved = store.movedFor(rule.id).filter(item => item.of!.day === key && item.state === 'due').map(item => item.id);
    for (const item of moved) store.cancel(rule.characterId, item, now);
    if (rule.skips?.includes(key)) {
      rule.skips = rule.skips.filter(day => day !== key);
      // The later one that waits makes way: the one of that day, if it had already been put in, waits again; else it is found anew.
      const day = new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8))), over = store.occurrence(rule.characterId, rule.what, at(rule, day), new Set());
      const waiting = rule.itemId ? store.find(rule.itemId) : null;
      if (over && over.state !== 'due' && over.state !== 'fired') { store.revive(over.id, waiting?.id ?? null, now); rule.itemId = over.id; if (rule.lastItemId === over.id) rule.lastItemId = null; }
      else if (waiting && waiting.dueAt > at(rule, day)) { store.withdraw(waiting.id, now); rule.itemId = null; }
    } else store.revive(rule.lastItemId!, null, now); // today's: the next look puts it back in its place
    this.persist();
    this.tick(now);
    this.changed(() => {
      this.skipDay(id, key, now);
      for (const item of moved) this.reminders()?.revive(item, null, now);
    });
    return true;
  }

  /** A copy of one that is kept under another character stands as that one does: what is skipped or said of it is so here too. */
  adopt(id: string, from: RepeatRule, now: number): void {
    const rule = this.ready ? this.items.find(entry => entry.id === id) : undefined;
    if (!rule) return;
    const skips = [...new Set([...rule.skips ?? [], ...from.skips ?? []])].sort().slice(-10);
    if (skips.length) rule.skips = skips;
    if (from.done > rule.done) rule.done = from.done;
    this.persist();
    this.tick(now);
  }

  /** The page's button: it and every one that is the same, stopped together and brought back together. */
  stopAll(id: string, now: number): boolean {
    const rule = this.items.find(entry => entry.id === id);
    if (!rule) return false;
    const ids = this.items.filter(entry => ruleSignature(entry) === ruleSignature(rule)).map(entry => entry.id);
    this.groups.set(id, ids);
    return ids.map(one => this.stop(one, now)).some(Boolean);
  }
  restoreAll(id: string, now: number): boolean { return (this.groups.get(id) ?? [id]).map(one => this.restore(one, now)).some(Boolean); }
  /** That day comes as usual again, for it and every one that is the same. */
  unskipAll(id: string, key: string, now: number): boolean {
    const rule = this.items.find(entry => entry.id === id);
    return !!rule && this.items.filter(entry => ruleSignature(entry) === ruleSignature(rule)).map(entry => entry.id).map(one => this.unskipDay(one, key, now)).some(Boolean);
  }
  /** What the user's page lists: the same one kept twice is one row. */
  page(now: number): { id: string; days: number[]; hour: number; minute: number; what: string; marks?: DayMark[] }[] {
    const store = this.reminders(), rows = new Map<string, { rule: RepeatRule; marks: Map<string, DayMark> }>();
    for (const rule of this.all()) {
      const row = rows.get(ruleSignature(rule)) ?? { rule, marks: new Map<string, DayMark>() };
      for (const mark of store ? dayMarks(rule, store, now) : []) if (mark.to !== undefined || !row.marks.has(mark.day)) row.marks.set(mark.day, mark);
      rows.set(ruleSignature(rule), row);
    }
    return [...rows.values()].map(({ rule, marks }) => ({ id: rule.id, days: [...rule.days], hour: rule.hour, minute: rule.minute, what: rule.what, ...(marks.size ? { marks: [...marks.values()].sort((a, b) => a.day < b.day ? -1 : 1) } : {}) }));
  }

  /**
   * Another time or other days for the same rule: what of it is over or skipped stays so. The waiting one is put anew; a time of today that has
   * already gone by does not come late. Null: there is no such rule.
   */
  change(id: string, to: { days: readonly number[]; hour: number; minute: number; what?: string }, now: number): RepeatRule | null {
    this.tick(now);
    const at = this.ready ? this.items.findIndex(entry => entry.id === id) : -1, store = this.reminders();
    if (at < 0 || !store) return null;
    const before = { ...this.items[at]! };
    const next: RepeatRule = { ...before, days: [...to.days], hour: to.hour, minute: to.minute, what: to.what ?? before.what, createdAt: now, itemId: null };
    if (before.itemId) store.withdraw(before.itemId, now);
    this.items[at] = next;
    this.persist();
    this.tick(now);
    this.changed(() => {
      const current = this.items.findIndex(entry => entry.id === id);
      if (current < 0) return;
      const rule = this.items[current]!;
      // The old one was asked for again meanwhile: this one goes, or it would come twice.
      if (this.items.some(other => other.id !== id && sameRule(other, before))) { this.stop(id, now); return; }
      if (rule.itemId) this.reminders()?.withdraw(rule.itemId, now);
      this.items[current] = { ...rule, days: [...before.days], hour: before.hour, minute: before.minute, what: before.what, createdAt: before.createdAt, itemId: null };
      this.persist();
      this.tick(now);
    });
    return { ...next };
  }

  private persist(): void {
    if (this.file() && this.state === 'ready') this.saved.save();
  }

  flush(): Promise<void> { return this.saved.flush(); }
  /** As ReminderStore's. */
  settled(): Promise<void> { return this.saved.settled(); }
  get unsaved(): boolean { return this.saved.unsaved; }
  pending(to?: string): string { return this.saved.pending(to); }
  get quiet(): boolean { return this.saved.quiet; }
}

export function sameRule(a: RepeatRule, b: RepeatRule): boolean { return a.characterId === b.characterId && a.what === b.what && a.hour === b.hour && a.minute === b.minute && a.days.join() === b.days.join(); }

function readRule(raw: unknown): RepeatRule | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const v = raw as Record<string, unknown>;
  const whole = (value: unknown, most: number) => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= most;
  if (typeof v.id !== 'string' || !ID.test(v.id) || typeof v.characterId !== 'string' || !v.characterId || v.characterId.length > 200 || typeof v.what !== 'string' || !v.what || v.what.length > 200
    || !whole(v.hour, 23) || !whole(v.minute, 59) || !Array.isArray(v.days) || !v.days.length || !v.days.every(day => whole(day, 6)) || typeof v.createdAt !== 'number' || !Number.isFinite(v.createdAt)) return null;
  const id = (value: unknown) => typeof value === 'string' && ID.test(value) ? value : null, key = (value: unknown) => typeof value === 'string' && DAY.test(value) ? value : '';
  return { id: v.id, characterId: v.characterId, what: v.what, hour: v.hour as number, minute: v.minute as number, days: v.days as number[], guessed: v.guessed === true, createdAt: v.createdAt,
    start: key(v.start), done: key(v.done), ...(Array.isArray(v.skips) ? { skips: v.skips.filter((day): day is string => typeof day === 'string' && DAY.test(day)).slice(-10) } : {}), itemId: id(v.itemId), lastItemId: id(v.lastItemId), ...(typeof v.to === 'string' && v.to && v.to.length <= 200 ? { to: v.to } : {}) };
}
