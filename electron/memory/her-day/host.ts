// 她的一天 (I-287 step 1b): the host. The 1-second clock calls tick(); everything else is asked for by the next job's code (the inner loop's call, the first
// call after she was away, the evening wrap-up, the chat turn, the page). This job asks no model anything and adds nothing to any prompt.
//
// What tick() keeps (only the time and the count of things, never a word):
//  - whether anybody can see her: a change is recorded when it changes, not once a second. She is seen when she is the shown character, the companion window
//    is up, and (only while 「知道你是不是在忙」 is on) the screen is not locked and the computer is not asleep. A character who is not shown is not seen
//    and the reason says hidden: the ledger never says the user is with someone else (the main session's decision 2026-12-10, easy to undo: days.ts notShown);
//  - the stretch the app was closed: from the app session's own stop record, at the first tick of a run, once (no second heartbeat file); not when the
//    run began with 「允许记录」 off (that stretch falls in the off stretch), nor when the previous run did not see to its end (step 1j: then it is a hole);
//  - the stretch the app's own clock stood still (two ticks further apart than knobs.live.stallSeconds, both reading the gate on): noted like the app being
//    closed (step 1j, unwitnessed.ts);
//  - for the app's run record, the last moment the ledger on the disk knew what happened (witnessedUntil): the next run makes what came after a hole;
//  - the time bar of today and yesterday: rebuilt and stored when the date changes and about every half hour.
// interactions (a chat turn, a pat, a feeding) are noted by the wiring: a time and a kind.
// Off (「允许记录」 false or not yet known) means: no change recorded, nothing held for later, nothing written. The stretch it was off is a hole in the
// time bar of every character: off-stretch.ts (step 1b2) says how it is closed when the switch comes back on.
import type { Interaction } from '../../../shared/memory/her-day/timeline';
import type { EveningAnswer } from '../../../shared/memory/her-day/answers';
import { closedSpan } from '../../../shared/memory/her-day/timeline';
import type { HerDayEntry, HerWorldPage } from '../../../shared/memory/her-day/types';
import { acceptDrafts, saveEvening, type AcceptOutcome, type AcceptRequest } from './entries';
import { chatLines, type ChatLinesRequest } from './chat';
import { HerDayCore, type HerDayOptions } from './core';
import { notShown, presenceChange, presenceNow } from './days';
import { appendChange, appendClosed, appendInteraction, lastKnown, trimLedger } from './ledger';
import { OffWatch, resumeEveryone, type OffResume } from './off-stretch';
import { earlier, offReachesBack, previousRun, stalled, startResume } from './unwitnessed';
import { refused, type Saved } from './outcomes';
import { herDayPage, type HerDayPage } from './page';
import { blockRemoved, editEntryText, removeEntry } from './user-entries';
import { startOver } from './start-over';
import type { HerDayFileKind } from './store';
import { daySwitch, setDayEnabled, type DaySwitchState } from './switch';
import { innerLoopView, markReturnWritten, returnView, type InnerLoopView, type ReturnView } from './views';
import { saveGeneratedWorld, userRemoveItem, userSetBannedList, userSetItem, worldOf, type UserWorldChange } from './world-host';

const MINUTE = 60_000;
const DEFAULT_FLUSH_MS = 10_000;
const DEFAULT_MAINTAIN_MS = 30 * MINUTE;
const validId = (id: unknown): id is string => typeof id === 'string' && id.trim() !== '' && id.length <= 256 && !id.includes('\0');

export class HerDayHost {
  readonly core: HerDayCore;
  /** The character whose presence the last tick recorded. */
  private shown: string | null = null;
  private lastEnabled: boolean | null = null;
  /** When 「允许记录」 went off (two numbers about the switch, nothing of hers). */
  private readonly offWatch = new OffWatch();
  private startedUp = false;
  /** The previous tick: when, and whether it read the shared gate on (a clock that stood still between two "on" ticks is noted as closed). */
  private lastTick: { at: number; on: boolean } | null = null;
  private writing = false;
  private closing: Promise<void> | null = null;
  private lastFlush = 0;
  private lastMaintain = 0;
  private maintainedDate = '';
  /** Ledger writes started by the clock (tests count them: the clock must not write once a second). */
  writes = 0;
  constructor(options: HerDayOptions) { this.core = new HerDayCore(options); }

  get store() { return this.core.store; }
  /** 「现在开不开」: today this is 「允许记录」 and nothing else (the page and the switch are the next jobs'). */
  enabled(): boolean { return this.core.enabled(); }

  // ---- the clock ----
  tick(): void {
    if (this.closing) return;
    const { core } = this;
    const state = core.store.recordingState();
    const now = core.now();
    const before = this.lastTick;
    this.lastTick = { at: now, on: state === true };
    // Not known: neither on nor off, nothing is recorded. At startup and for a moment at every change of character; when it lasts, the watch
    // treats the stretch like one it was off (off-stretch.ts UNKNOWN_IS_OFF_MS).
    if (state === null) { this.offWatch.sawUnknown(now); return; }
    if (state === false) {
      const first = !this.startedUp;
      this.startedUp = true; // a run that began off does not note the closed stretch before it: that falls in the off stretch
      this.offWatch.sawOff(now, core.choice());
      // ... and that off stretch reaches back over what the previous run did not see (unwitnessed.ts).
      if (first) this.offWatch.reachBack(offReachesBack(previousRun(this.safe(() => core.options.lastStop(), null))));
      this.lastEnabled = false; this.shown = null; core.forgetWorking(); return;
    }
    const resumed = this.lastEnabled === false;
    this.lastEnabled = true;
    const current = core.options.currentCharacter();
    const shown = validId(current) ? current : null;
    // Back on: the off stretch becomes a hole for every character who has a ledger, the others are not shown from now; written at once (below).
    const resume = resumed ? this.offWatch.resumed(now) : this.offWatch.known(now) ?? this.offWatch.missed(core.choice(), now);
    if (resume) resumeEveryone(core, resume, shown);
    // The app's own clock stood still between two ticks that both read on: the shown one's stretch is noted like the app being closed (unwitnessed.ts).
    const stall = before?.on ? stalled(before.at, now, core.knobs.live.stallSeconds * 1000) : null;
    if (stall && !resume) this.noteStall(stall, now);
    this.offWatch.sawOn(now);
    // The first second of the run the gate reads on: the closed stretch (when the previous run saw to its end), and what nobody saw before it (unwitnessed.ts).
    let start: OffResume | null = null;
    if (!this.startedUp) {
      this.startedUp = true;
      const previous = previousRun(this.safe(() => core.options.lastStop(), null));
      if (!previous || previous.watched) this.noteClosed(shown, now);
      start = startResume(previous, now);
      if (start) resumeEveryone(core, start, shown);
    }
    if (!validId(current) || !core.options.characterExists(current)) return;

    // Her own switch (switch.ts): a character whose switch is off is not recorded at all, shown or not; her off stretch is her own hole.
    const recordCurrent = !core.ownOff(current);
    // Switching character: the one who was shown is hidden from now (if she still exists); the new one is seen as she is.
    if (this.shown && this.shown !== current && core.options.characterExists(this.shown) && !core.ownOff(this.shown)) this.record(this.shown, notShown(now), now);
    this.shown = recordCurrent ? current : null;
    if (recordCurrent) {
      const seen = presenceNow({ onScreen: this.safe(() => core.options.herOnScreen(), false), power: this.safe(() => core.options.power(), null) });
      this.record(current, presenceChange(seen, now), now);
    }

    const settingsWaiting = core.store.settingsWaiting();
    if (!this.writing && (core.hasDirty() || settingsWaiting.length > 0) && (resume !== null || start !== null || now - this.lastFlush >= (core.options.flushMs ?? DEFAULT_FLUSH_MS))) {
      this.lastFlush = now; this.writes++; this.writing = true;
      // One write at a time: a slow disk never piles them up. A switch file that did not take its write is tried again here too.
      void (async () => { await core.writeLedgers(); for (const id of settingsWaiting) await core.store.retrySettings(id); })().catch(() => undefined).finally(() => { this.writing = false; });
    }
    if (recordCurrent) this.maintain(current, now);
  }

  private safe<T>(read: () => T, fallback: T): T { try { return read(); } catch { return fallback; } }

  private record(characterId: string, change: ReturnType<typeof presenceChange>, now: number): void {
    const ledger = this.core.ledger(characterId);
    if (appendChange(ledger, change)) { trimLedger(ledger, now, this.core.knobs); this.core.changed(characterId); }
  }

  /** The app's previous run ended at some moment and this one began later: nobody saw her in between. Told once, for the character who was shown when it stopped. */
  private noteClosed(current: string | null, now: number): void {
    const stop = this.safe(() => this.core.options.lastStop(), null);
    if (!stop) return;
    const owner = validId(stop.characterId) && this.core.options.characterExists(stop.characterId) ? stop.characterId : current;
    if (!validId(owner) || !this.core.options.characterExists(owner)) return;
    if (this.core.ownOff(owner)) return; // her own switch is off: the closed stretch falls in her own hole
    const ledger = this.core.ledger(owner);
    // The app was running at the last thing her ledger knows: the closed stretch never begins before it (a run that was killed stopped up to a
    // minute after its last sign of life; a ledger carried over from another profile knows later things than this profile's last stop).
    const span = closedSpan(Math.max(stop.at, lastKnown(ledger) ?? stop.at), stop.at + stop.closedMs);
    if (appendClosed(ledger, span, now)) this.core.changed(owner, span?.from);
  }

  /**
   * The app's clock stood still from `stall.from` (the last tick) to now with the gate on at both ends: the app was not running then, as far as it knows. Noted
   * for the one who was shown, the way the app being closed is (appendClosed); never as asleep or locked. Her own switch off: it falls in her own hole
   * (the core keeps nothing of hers while she is off: core.ledger hands a copy that is never kept, core.changed does nothing).
   */
  private noteStall(stall: { from: number; to: number }, now: number): void {
    const owner = this.shown;
    if (!validId(owner) || !this.core.options.characterExists(owner)) return;
    const ledger = this.core.ledger(owner);
    const span = closedSpan(Math.max(stall.from, lastKnown(ledger) ?? stall.from), stall.to);
    if (appendClosed(ledger, span, now)) this.core.changed(owner, span?.from);
  }

  /**
   * The last moment the small ledger on the disk knew what happened, for the app's run record (appSession.useWitness): the last second this run read the
   * shared gate on, or earlier when something is still waiting to be written (or was dropped unwritten). Null: the gate has not read on in this run (the
   * record then keeps the previous run's moment). A number, nothing of hers.
   */
  witnessedUntil(): number | null {
    const on = this.offWatch.lastOn();
    const waiting = this.core.earliestUnwritten();
    return on === null ? waiting : earlier(Math.floor(on), waiting);
  }

  /** Today's and yesterday's time bars are stored when the date changes, and about every half hour (the day record is also where her entries hang). */
  private maintain(characterId: string, now: number): void {
    const { core } = this;
    const date = core.calendar.dateKey(now);
    if (date === this.maintainedDate && now - this.lastMaintain < (core.options.maintainMs ?? DEFAULT_MAINTAIN_MS)) return;
    this.maintainedDate = date; this.lastMaintain = now;
    void core.exclusive(async () => { await core.ensureDays(characterId, [now, core.calendar.dayStart(now) - 1], now); }).catch(() => undefined);
  }

  // ---- what the wiring tells it ----
  /** The user chatted, patted or fed her (a time and a kind). Only while the switch is on; the ledger is written after a pause, and only if it took it. */
  noteInteraction(characterId: string, kind: Interaction['kind'], at?: number): void {
    if (this.closing) return;
    if (!this.core.enabled() || !validId(characterId) || this.core.ownOff(characterId)) return;
    const now = this.core.now();
    if (appendInteraction(this.core.ledger(characterId), { at: at ?? now, kind }, now)) this.core.changed(characterId, Math.min(at ?? now, now));
  }

  /** Stop admitting interactions, but keep the actual permission check live until outstanding saves have checked it.
   * No cached permission: switching, clearing or turning recording off while the write waits still wins. */
  finishBeforeRelease(release: () => void): void {
    if (this.closing) return;
    if (!this.enabled() || (!this.core.hasDirty() && !this.store.settingsWaiting().length)) { release(); return; }
    this.closing = this.flush().then(release, release);
  }

  /** Writes what is waiting (the app is quitting, or a test), then waits for the files. */
  async flush(): Promise<void> {
    if (this.closing) return this.closing;
    await this.core.writeLedgers();
    for (const id of this.core.store.settingsWaiting()) await this.core.store.retrySettings(id);
    await this.core.exclusive(async () => undefined);
    await this.core.store.flush();
  }

  // ---- what the next job's code asks (none of it calls a model) ----
  // A character whose own switch is off (switch.ts) gets what 「允许记录」 off gives: no view, no lines, nothing taken in, nothing stored.
  innerLoopView(characterId: string): InnerLoopView | null {
    if (this.core.ownOff(characterId)) return null;
    const view = innerLoopView(this.core, characterId);
    // A stretch whose entry the user deleted is not offered again (user-entries.ts): she is not asked about it twice.
    return view?.block && blockRemoved(this.core, characterId, view.date, view.block.id) ? { ...view, block: null } : view;
  }
  returnView(characterId: string): Promise<ReturnView | null> { return this.core.ownOff(characterId) ? Promise.resolve(null) : returnView(this.core, characterId); }
  markReturnWritten(characterId: string, until: number): Promise<boolean> { return this.core.ownOff(characterId) ? Promise.resolve(false) : markReturnWritten(this.core, characterId, until); }
  accept(request: AcceptRequest): Promise<AcceptOutcome> {
    return this.core.ownOff(request.characterId) ? Promise.resolve({ kept: [], dropped: [], stored: true, refused: 'off' }) : acceptDrafts(this.core, request);
  }
  saveEvening(characterId: string, date: string, answer: EveningAnswer): Promise<Saved<void>> { return this.core.ownOff(characterId) ? Promise.resolve(refused('off')) : saveEvening(this.core, characterId, date, answer); }
  chatLines(request: ChatLinesRequest): string { return this.core.ownOff(request.characterId) ? '' : chatLines(this.core, request); }
  world(characterId: string): HerWorldPage | null { return worldOf(this.core, characterId); }
  saveGeneratedWorld(characterId: string, generated: HerWorldPage): Promise<Saved<HerWorldPage>> { return this.core.ownOff(characterId) ? Promise.resolve(refused('off')) : saveGeneratedWorld(this.core, characterId, generated); }
  /** Her own switch of 「她的一天」 (switch.ts): on by default. Refused 'off' while the shared gate is closed (nothing may be written then). */
  setDayEnabled(characterId: string, on: boolean): Promise<Saved<DaySwitchState>> { return setDayEnabled(this.core, characterId, on); }
  /** Her own switch as it is held now (a switch file that cannot be read is off). */
  daySwitch(characterId: string): DaySwitchState { return daySwitch(this.core, characterId); }
  /** What the page shows for her (page.ts): reads only, writes nothing, calls no model. `writingFor`: whose world page world-writer.ts is writing now. */
  page(characterId: string, writingFor: string | null = null): HerDayPage { return herDayPage(this.core, characterId, writingFor, this.unfolded.has(characterId)); }
  /** The characters whose page shows the days she no longer reads (the user's own button; not remembered past this run). */
  private readonly unfolded = new Set<string>();
  showEarlier(characterId: string, show: boolean): void { if (show) this.unfolded.add(characterId); else this.unfolded.delete(characterId); }
  /**
   * The user deletes one of her entries (`expected`: as the page showed it). Through the bin only: recycle-wiring.ts `recycled(() => takeHerDayEntry(...),
   * () => host.removeEntry(...), saved => saved.ok)`, so the entry is in the bin before it goes (user-entries.ts).
   */
  removeEntry(characterId: string, date: string, entryId: string, expected: HerDayEntry | null): Promise<Saved<HerDayEntry | null>> { return removeEntry(this.core, characterId, date, entryId, expected); }
  /** The user changes the words of one of her entries (cleaned, bounded, marked `edited`; never her filter). */
  editEntryText(characterId: string, date: string, entryId: string, text: unknown, expected: HerDayEntry | null): Promise<Saved<HerDayEntry | null>> { return editEntryText(this.core, characterId, date, entryId, text, expected); }
  /** 「重新开始」 for one of her files that cannot be read (start-over.ts). Through the bin only: `recycled(() => takeHerDayFile(...), () => host.startOver(...), saved => saved.ok)`. */
  startOver(characterId: string, kind: HerDayFileKind): Promise<Saved<HerDayFileKind>> { return startOver(this.core, characterId, kind); }
  userSetWorldItem(characterId: string, change: UserWorldChange): Promise<Saved<HerWorldPage>> { return userSetItem(this.core, characterId, change); }
  userRemoveWorldItem(characterId: string, itemId: string): Promise<Saved<HerWorldPage>> { return userRemoveItem(this.core, characterId, itemId); }
  /** The user's own list of what she does not say (it replaces the card's list and a regenerated page keeps it). */
  userSetBanned(characterId: string, list: readonly string[]): Promise<Saved<HerWorldPage>> { return userSetBannedList(this.core, characterId, list); }
}
