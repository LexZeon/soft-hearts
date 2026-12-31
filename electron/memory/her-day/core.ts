// 她的一天 (I-287 step 1b): what the pieces of the host share: the options the wiring hands in, the working copy of each character's ledger, and the
// one way a day record gets its time bar rebuilt and stored. host.ts (the clock's tick, the interactions) and the three views (views.ts, entries.ts,
// chat.ts, world-host.ts) are written against this.
//  - the working ledger is read from the store once and written back after a pause (a change in presence is rare, a chat turn is not: the file is not written
//    for every one); host.flush() writes what is waiting, at quit too;
//  - nothing here asks the model anything.
import { HER_DAY_KNOBS, type HerDayKnobs } from '../../../shared/behaviors/her-day/knobs';
import type { DropReason } from '../../../shared/memory/her-day/filter';
import type { HerDayCalendar, HerDayEntrySource, HerDayLanguage, HerDayRecord } from '../../../shared/memory/her-day/types';
import type { HerLifeLogEntry } from '../../../shared/stage';
import type { LastStop } from '../../../shared/foundation/app-session';
import { localCalendar } from './calendar';
import { blocksOfDay, dayWithBlocks, gapsOf, notShown, pinnedIds, type GapsView } from './days';
import { blankDay, writeDays } from './day-writer';
import { appendChange, cloneLedger, forgetFuture, lastKnown, trimLedger, type HerDayLedger } from './ledger';
import { coverResume, holeStart, latestResume, type OffResume, type RecordingChoice } from './off-stretch';
import type { HerDayStore } from './store';

/** What the filter needs to know about the character's card. */
export interface HerDayCard {
  language: HerDayLanguage;
  /** The card's forbidden expressions (the card has no structured list today: the wiring passes what it can read). */
  bannedPhrases: readonly string[];
  /** The card's text, whole: it goes in as one address term (what the card calls the user is somewhere in it). */
  text: string;
  /** The name she calls the user (the one the user agreed to), when there is one: it means the user in an entry (user-presence.ts). */
  userNames?: readonly string[];
}

/** The one line the journal gets about a batch of entries: numbers only, never a word of an entry, a name or a card. */
export interface HerDayJournalLine {
  characterId: string;
  source: HerDayEntrySource;
  kept: number;
  dropped: Partial<Record<DropReason, number>>;
  worldItems: number;
  /** How many of `kept` the disk has not taken yet (held in memory; the next write carries them). Absent when none. */
  unsaved?: number;
}

export interface HerDayOptions {
  store: HerDayStore;
  /** The shown character's id, or null (none yet). */
  currentCharacter(): string | null;
  /** Every character there is (the card list): when 「允许记录」 comes back on, each one with a ledger gets the hole (off-stretch.ts). */
  characters?(): readonly string[];
  /** The switch's own record of the user's last choice of 「允许记录」 and when it was made (recording.json), or null (off-stretch.ts). */
  recordingChoice?(): RecordingChoice | null;
  /** The card is still there (a deleted character gets no new file). */
  characterExists(characterId: string): boolean;
  /** herOnScreen(): the companion window is up. */
  herOnScreen(): boolean;
  /** `userActivity.powerState()`: locked / asleep, or null when 「知道你是不是在忙」 is off (then the host never says locked or sleep). */
  power(): { locked: boolean; asleep: boolean } | null;
  /** Her own-life log (electron/stage/her-life/host.ts recentLog), read only. */
  lifeLog(characterId: string, now: number): readonly HerLifeLogEntry[];
  /** appSession.lastStop(): how the app's previous run ended. */
  lastStop(): LastStop | null;
  card(characterId: string): HerDayCard | null;
  /** The chat's own "this reads like a note to herself" test (the reply draft guard). */
  looksLikeNote(text: string): boolean;
  journal?(line: HerDayJournalLine): void;
  now?(): number;
  calendar?: HerDayCalendar;
  knobs?: HerDayKnobs;
  /** How long a changed ledger waits before it is written (ms). */
  flushMs?: number;
  /** How often the day records are rebuilt and written while the app runs (ms). */
  maintainMs?: number;
}

export class HerDayCore {
  readonly store: HerDayStore;
  readonly calendar: HerDayCalendar;
  readonly knobs: HerDayKnobs;
  private readonly ledgers = new Map<string, HerDayLedger>();
  private readonly dirty = new Set<string>();
  /** Per character with something waiting: the earliest moment her working ledger says something the disk does not have yet. */
  private readonly dirtySince = new Map<string, number>();
  /** Per character: how many times her working ledger was marked changed (a write that ends after a newer change leaves her waiting). */
  private readonly marks = new Map<string, number>();
  /**
   * Per character: from when on what happened is not in her ledger on the disk. A number, nothing of hers. Two ways in:
   *  - 「允许记录」 went off while something of hers was waiting to be written: it was dropped (forgetWorking), so the time since it began is not known;
   *  - her files were put back from the bin as they were when they were deleted (0: from the last thing that ledger knows).
   * The next read of her ledger while the switch is on turns it into a hole (catchUp). A hole may come out too large, never too small.
   */
  private readonly unknownFrom = new Map<string, number>();
  constructor(readonly options: HerDayOptions) {
    this.store = options.store;
    this.calendar = options.calendar ?? localCalendar();
    this.knobs = options.knobs ?? HER_DAY_KNOBS;
    // A character's files removed or put back from the bin: whatever this holds for her is stale.
    // Her world page alone (one file of hers) says nothing about her time: the working ledger and what it has not written yet stay.
    const timeToo = (files: readonly string[]) => files.some(file => file !== 'world');
    options.store.onReset = (id, files) => { if (!timeToo(files)) return; this.ledgers.delete(id); this.dirty.delete(id); this.dirtySince.delete(id); this.marks.delete(id); this.unknownFrom.delete(id); };
    // Put back from the bin: the ledger that came back knows nothing of the time since it was deleted.
    options.store.onRestored = (id, files) => { if (timeToo(files)) this.unknownFrom.set(id, 0); };
    // What the bin puts back (one of her entries, one of her files) takes the same queue as her other read-then-write changes (step 1i).
    options.store.useExclusive(operation => this.exclusive(operation));
    // What of her working ledger is still waiting is written before the bin copies her files (recycle/one-step.ts).
    options.store.workingLedger = id => (this.dirty.has(id) ? this.ledgers.get(id) ?? null : null);
  }

  private chain: Promise<unknown> = Promise.resolve();
  /** Runs a read-then-write on the days one after the other (two of them at once would each write the day the other had not seen). */
  exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.chain.then(operation, operation);
    this.chain = result.catch(() => undefined);
    return result;
  }

  now(): number { try { const value = (this.options.now ?? Date.now)(); return Number.isFinite(value) ? value : Date.now(); } catch { return Date.now(); } }
  /** The shared gate: the master switch and 「允许记录」 (the wiring hands both in as one). Her own switch is `ownOff`. */
  enabled(): boolean { return this.store.recordingState() === true; }
  /**
   * Her own switch is off (or its file cannot be read) while the shared gate is on (step 1i, switch.ts): for this character the host does what it does
   * with 「允许记录」 off: nothing recorded, held, written, shown to her or put in a prompt. With the shared gate closed this is false and reads no file
   * (everything is off then anyway).
   */
  ownOff(characterId: string): boolean { return this.enabled() && !this.store.dayOn(characterId); }

  /**
   * The working ledger. As it is read from the store (only while the switch is on) it is told what it cannot know by itself (catchUp). With her own switch
   * off it is a copy of the stored one, neither kept nor told anything (nothing of hers is held while she is off).
   */
  ledger(characterId: string): HerDayLedger {
    let ledger = this.ledgers.get(characterId);
    if (!ledger) {
      if (this.ownOff(characterId)) return this.store.ledger(characterId);
      ledger = this.store.ledger(characterId); this.ledgers.set(characterId, ledger);
      if (this.enabled()) this.catchUp(characterId, ledger);
    }
    return ledger;
  }
  /**
   * What the working ledger would be if it were read now, without reading it into memory or changing anything (the page, page.ts): the held copy, or the
   * stored one told what catchUp would tell it. A copy either way.
   */
  ledgerPreview(characterId: string): HerDayLedger {
    const held = this.ledgers.get(characterId);
    if (held) return cloneLedger(held);
    const copy = this.store.ledger(characterId);
    if (this.enabled() && !this.ownOff(characterId)) this.holesFor(characterId, copy);
    return copy;
  }
  /**
   * A ledger just read from the store, while the switch is on:
   *  - records from a clock that was far ahead are dropped (ledger.ts forgetFuture);
   *  - the latest time 「允许记录」 came back on becomes a hole if the ledger does not know it yet (off-stretch.ts: the write that should have told it
   *    never landed, or what was waiting was dropped when the switch went off: then the hole begins where the dropped part began);
   *  - what is not in it since `unknownFrom` (see there) becomes a hole up to now;
   *  - (step 1i) the latest time her own switch came back on (her settings file: `at`, and where that off stretch began, `from`) becomes a hole the
   *    same way, when the write that should have told the ledger never landed (switch.ts).
   */
  private catchUp(characterId: string, ledger: HerDayLedger): void {
    const now = this.now();
    const { changed, since } = this.holesFor(characterId, ledger);
    this.unknownFrom.delete(characterId);
    if (changed) this.changed(characterId, Math.min(now, since));
  }
  /** catchUp's sums on a ledger, changing nothing but that ledger: whether it changed, and the earliest moment of what was added. */
  private holesFor(characterId: string, ledger: HerDayLedger): { changed: boolean; since: number } {
    const now = this.now();
    const had = new Set(ledger.unrecorded.map(u => `${u.from}|${u.to}`));
    let changed = forgetFuture(ledger, now);
    const lost = this.unknownFrom.get(characterId);
    // The two resumes in the order they happened: a hole that ends later would hide one that ends earlier (coverResume adds nothing before a later hole).
    // 「允许记录」 coming back on while her own switch was off is inside her own off stretch: her own hole covers it, and that one alone (taken first, it
    // would start her hole at its own start and leave the time between her going off and it as the last state going on).
    const own = this.ownResume(characterId, now), shared = latestResume(this.resumed, this.choice(), now);
    const inside = !!own && !!shared && (own.from === null || own.from <= shared.to) && shared.to <= own.to;
    const resumes = [inside ? null : shared, own].filter((r): r is OffResume => r !== null).sort((a, b) => a.to - b.to);
    const witness = (before: number) => this.witnessed(characterId, before);
    for (const resume of resumes) {
      const whole = lost !== undefined && resume.from !== null ? { from: Math.min(resume.from, lost), to: resume.to } : resume;
      changed = coverResume(ledger, whole, witness, now) || changed;
    }
    // What was dropped unwritten, up to now: a stretch that ends now, through the same door as every other hole (an unknown start later than now is the
    // clock put back, and still a hole: off-stretch.ts holeSpan).
    if (lost !== undefined) changed = coverResume(ledger, { from: lost, to: Math.floor(now) }, witness, Math.floor(now)) || changed;
    return { changed, since: Math.min(now, ...ledger.unrecorded.filter(u => !had.has(`${u.from}|${u.to}`)).map(u => u.from)) };
  }
  /** The latest time her own switch came back on, from her settings file (null: it never went off, or it is off now, or the time is in the future). */
  private ownResume(characterId: string, now: number): OffResume | null {
    const settings = this.store.settings(characterId);
    return settings.on && settings.at !== null && settings.at <= now && this.store.dayOn(characterId) ? { from: settings.from, to: settings.at } : null;
  }
  /**
   * When she last wrote an entry before `before`, or null. An entry is only taken while the switch is on, so that moment was recorded: a hole that
   * would start at an older ledger record starts here instead, and the stretch she wrote about keeps its block.
   */
  witnessed(characterId: string, before: number): number | null {
    let out: number | null = null;
    for (const day of this.store.days(characterId)) for (const entry of day.entries) if (Number.isSafeInteger(entry.at) && entry.at >= 0 && entry.at < before && (out === null || entry.at > out)) out = entry.at;
    return out;
  }
  /** The latest time 「允许记录」 came back on in this run (off-stretch.ts resumeEveryone). */
  private resumed: OffResume | null = null;
  noteResume(resume: OffResume): void { this.resumed = resume; }
  choice(): RecordingChoice | null { try { return this.options.recordingChoice?.() ?? null; } catch { return null; } }
  /** The ledger was changed: it is written after the pause. `since`: the earliest moment the change speaks of (default now). Never while her own switch is off. */
  changed(characterId: string, since: number = this.now()): void {
    if (this.ownOff(characterId)) return;
    this.dirty.add(characterId);
    this.marks.set(characterId, (this.marks.get(characterId) ?? 0) + 1);
    const had = this.dirtySince.get(characterId);
    if (Number.isFinite(since) && (had === undefined || since < had)) this.dirtySince.set(characterId, Math.max(0, Math.floor(since)));
  }
  hasDirty(): boolean { return this.dirty.size > 0; }
  /**
   * Nothing is held for anyone (「允许记录」 went off: what was held and not yet written is not kept). Only a number stays for each character who
   * had something waiting: from when on her ledger on the disk does not know what happened (unknownFrom), so that stretch becomes a hole when
   * the switch comes back on instead of looking like the last state went on.
   */
  forgetWorking(): void {
    for (const id of this.dirty) {
      const since = this.dirtySince.get(id) ?? Math.floor(this.now());
      const had = this.unknownFrom.get(id);
      this.unknownFrom.set(id, had === undefined ? since : Math.min(had, since));
    }
    this.ledgers.clear(); this.dirty.clear(); this.dirtySince.clear(); this.marks.clear();
  }
  /** Her working ledger has a change the disk does not have yet. */
  isDirty(characterId: string): boolean { return this.dirty.has(characterId); }
  /**
   * The earliest moment her ledger on the disk does not know about: what is still waiting to be written (dirtySince), or a stretch not yet told to it
   * (unknownFrom). Null: none. Her own switch going off (switch.ts) writes it into her switch file as where her hole begins, then calls forgetOne.
   */
  unknownSince(characterId: string): number | null {
    const waiting = this.dirty.has(characterId) ? this.dirtySince.get(characterId) ?? Math.floor(this.now()) : null;
    const lost = this.unknownFrom.get(characterId) ?? null;
    return waiting === null ? lost : lost === null ? waiting : Math.min(waiting, lost);
  }
  /**
   * The earliest moment any ledger on the disk does not know about yet (unknownSince over every character), or null: everything held is written. The host
   * gives the app's run record the earlier of this and the last second the shared gate read on (host.ts witnessedUntil, unwitnessed.ts).
   */
  earliestUnwritten(): number | null {
    let out: number | null = null;
    for (const id of new Set([...this.dirty, ...this.unknownFrom.keys()])) { const since = this.unknownSince(id); if (since !== null && (out === null || since < out)) out = since; }
    return out;
  }
  /** Her own switch went off: nothing of hers is held from now (what unknownSince said is in her switch file). */
  forgetOne(characterId: string): void {
    this.ledgers.delete(characterId); this.dirty.delete(characterId); this.dirtySince.delete(characterId); this.marks.delete(characterId); this.unknownFrom.delete(characterId);
  }
  /**
   * Her own switch came back on at `resume.to` (switch.ts; the switch file already says so): her off stretch becomes a hole, and when she is not the
   * shown one she is not shown from now (the shown one's real state is recorded by the next tick). The ledger is read again so catchUp tells it what it
   * cannot know by itself. True: the ledger changed (the caller writes it now).
   */
  resumeOwn(characterId: string, resume: OffResume): boolean {
    if (!this.dirty.has(characterId)) this.ledgers.delete(characterId);
    const ledger = this.ledger(characterId);
    let changed = coverResume(ledger, resume, before => this.witnessed(characterId, before), resume.to);
    const since = changed ? holeStart(ledger, resume.to) ?? resume.to : resume.to;
    let current: string | null = null;
    try { current = this.options.currentCharacter(); } catch { current = null; }
    if (characterId !== current && lastKnown(ledger) !== null) changed = appendChange(ledger, notShown(resume.to)) || changed;
    if (changed) this.changed(characterId, since);
    return changed || this.dirty.has(characterId);
  }

  /**
   * Writes one character's ledger now. True only when it is on the disk. False: it is not (switch off, file not writable, disk error: the change stays
   * in memory and waiting, and the next write carries it), or the character is gone (then it is let go).
   */
  async writeLedger(characterId: string): Promise<boolean> {
    const ledger = this.ledgers.get(characterId);
    if (!ledger || !this.options.characterExists(characterId)) { this.dirty.delete(characterId); this.dirtySince.delete(characterId); this.ledgers.delete(characterId); return false; }
    trimLedger(ledger, this.now(), this.knobs);
    const mark = this.marks.get(characterId) ?? 0;
    if (!await this.store.putLedger(characterId, ledger)) return false;
    // Changed again while the write was on its way: that change may not be in what was written, so she stays waiting.
    if ((this.marks.get(characterId) ?? 0) === mark) { this.dirty.delete(characterId); this.dirtySince.delete(characterId); }
    return true;
  }
  /** Writes the changed ledgers now; one that did not get written stays waiting. */
  async writeLedgers(): Promise<void> { for (const id of [...this.dirty]) await this.writeLedger(id); }

  gaps(characterId: string, now = this.now()): GapsView { return gapsOf(this.ledger(characterId), now, this.knobs); }

  /** The day containing `at` with its time bar rebuilt from what is known now (not stored). */
  dayNow(characterId: string, at: number, now = this.now(), view = this.gaps(characterId, now)): HerDayRecord {
    return dayWithBlocks({ record: this.store.day(characterId, this.calendar.dateKey(at)), at, calendar: this.calendar, lifeLog: this.options.lifeLog(characterId, now),
      ledger: this.ledger(characterId), view, now }, this.knobs);
  }
  blocksNow(characterId: string, at: number, now = this.now(), view = this.gaps(characterId, now)) {
    const record = this.store.day(characterId, this.calendar.dateKey(at));
    return blocksOfDay({ at, calendar: this.calendar, lifeLog: this.options.lifeLog(characterId, now), ledger: this.ledger(characterId), view, now,
      previous: record?.blocks, pinned: pinnedIds(record) }, this.knobs);
  }

  /**
   * Rebuilds the time bar of the days containing each instant and stores them. `stored` false: the records are held (memory keeps) and the disk did not
   * take them yet; the next write that succeeds carries them, so the callers go on with them. Null: nothing was done (the switch is off, or her files
   * cannot be written).
   */
  async ensureDaysResult(characterId: string, instants: readonly number[], now = this.now()): Promise<{ records: HerDayRecord[]; stored: boolean } | null> {
    if (!this.enabled()) return null;
    const dates = new Set<string>();
    for (const at of instants) if (Number.isFinite(at)) dates.add(this.calendar.dateKey(at));
    if (dates.size === 0) return { records: [], stored: true };
    // Through the one writer of day records (day-writer.ts), which rebuilds each time bar.
    const { outcome, records } = await writeDays(this, characterId, [...dates].map(date => this.store.day(characterId, date) ?? blankDay(date)), undefined, now);
    return outcome === 'stored' || outcome === 'kept' ? { records, stored: outcome === 'stored' } : null;
  }
  /** The records alone, or null when nothing was done (see ensureDaysResult: a disk that did not take them is not null). */
  async ensureDays(characterId: string, instants: readonly number[], now = this.now()): Promise<HerDayRecord[] | null> { return (await this.ensureDaysResult(characterId, instants, now))?.records ?? null; }
}
