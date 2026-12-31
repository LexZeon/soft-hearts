// 她的一天 (I-287 step 1b2, docs/claude/2026-12-10-i287-step1b2-off-stretch.md): the stretch 「允许记录」 was off is a hole in the time bar of every
// character. While it is off nothing is recorded, held or written (host.ts tick); this file says what happens when it comes back on.
//  - When it went off: in this run the host saw it (the last second it was still on, or the switch's own time of the choice when that falls after
//    it); across a restart, the switch's own record of when the user chose off (user-profiles/recording.json `at`); when neither is known, the last
//    thing each character's ledger knows. A hole may come out too large, never too small: its start is never later than the truth.
//  - When it comes back on (the switch is on, so writing is allowed): every character is looked at, and each ledger that already knows something gets
//    the hole (an empty one gets nothing: there is nothing to be wrong about) and a fresh state at that moment: the shown one as she really is (the
//    host's tick), every other one not shown (days.ts notShown). One write for all of them.
//  - The safety net: a ledger read later that does not know the latest time it came back on (that write never landed: the app stopped first) gets
//    the hole from the last thing it knows, when it is read (core.ts ledger()).
// What was recorded before it went off stays as it was, and unseen time from before can still be written about after (the "written until"
// pointer is not moved any more: the hole itself keeps the off stretch out of every view).
// Every hole of a stretch the ledger did not see (an off stretch, a "not known" one, what was dropped unwritten, what the previous run did not see,
// her own off stretch) is worked out in one place, holeSpan, and added by coverResume: an end that is not after its start (the clock was put back
// while it was off) is not "no hole": the hole then runs from the last moment the ledger can be believed (its last record, or her last entry when later)
// to now (step 1j).
import type { HerDayCore } from './core';
import { notShown } from './days';
import { appendChange, appendUnrecorded, lastKnown, type HerDayLedger } from './ledger';

/** One time 「允许记录」 came back on: `to`, and when it had gone off (`from`; null: not known, the ledger's own last record is used). */
export interface OffResume { from: number | null; to: number }
/** The switch's own record of the user's last choice (recording.json): on or off, and when it was made (null: not recorded). */
export interface RecordingChoice { on: boolean; at: number | null }

const time = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/**
 * When 「允许记录」 went off, seen from the first second the host finds it off. `lastOnAt`: the last second this run saw it on (null: not in this run).
 * The switch's own time is used when it fits (after that second, not after now); otherwise the earliest moment that can be true.
 */
export function offStart(lastOnAt: number | null, choice: RecordingChoice | null, now: number): number | null {
  const chosen = choice && choice.on === false && time(choice.at) && choice.at <= now ? choice.at : null;
  if (lastOnAt === null) return chosen;
  return chosen === null ? lastOnAt : Math.min(Math.max(chosen, lastOnAt), now);
}

/**
 * When she last wrote an entry: a time, or a function of "before when" (core.ts witnessed). An entry is only taken while the switch is on, so that moment
 * was recorded too.
 */
export type Witness = number | null | ((before: number) => number | null);
const lastWitness = (witnessed: Witness, before: number): number | null => {
  const at = typeof witnessed === 'function' ? witnessed(before) : witnessed;
  return at !== null && time(at) && at < before ? at : null;
};

/**
 * THE arithmetic of a hole (every hole of a stretch the ledger did not see is worked out here): `from` when it began (null: not known), `to` when it
 * ended. Null: the ledger has nothing yet (the time before its first record is a hole already). The hole never starts before the last thing known:
 * the ledger's own last record, or her last entry before `to` when later (the stretch she wrote about is not swallowed by a hole that starts at an
 * older ledger record). An end that is not after its start is not "no hole": the clock was put back, and the hole runs from the last moment the ledger
 * can be believed (its last record or her last entry, whichever is later) to `to`; when even that is not before `to`, a hole of one millisecond
 * there, so the state from before still does not carry across.
 */
export function holeSpan(ledger: HerDayLedger, from: number | null, to: number, witnessed: Witness = null): { from: number; to: number } | null {
  const known = lastKnown(ledger);
  if (known === null || !Number.isFinite(to)) return null;
  const backwards = from !== null && from > to;
  const floor = Math.max(known, lastWitness(witnessed, backwards ? Infinity : to) ?? known);
  const start = Math.floor(backwards || from === null ? floor : Math.max(from, floor));
  return { from: start, to: Math.max(Math.floor(to), start + 1) };
}

/**
 * The hole of one resume, added to a ledger that does not know it yet (holeSpan says where it lies). Told already: it holds a hole that reaches
 * `resume.to`, or (a resume from before `now`, read later by the safety net) it knows something at or after it. A resume that happens now
 * (`now` = `resume.to`) is told only by such a hole: a ledger that knows later things then does so because the clock was put back.
 * Returns whether it was added.
 */
export function coverResume(ledger: HerDayLedger, resume: OffResume, witnessed: Witness = null, now = Infinity): boolean {
  const known = lastKnown(ledger);
  if (known === null || ledger.unrecorded.some(u => u.to >= resume.to)) return false;
  const backwards = resume.from !== null && resume.from > resume.to;
  if (!backwards && known >= resume.to && resume.to < now) return false;
  const span = holeSpan(ledger, resume.from, resume.to, witnessed);
  return !!span && appendUnrecorded(ledger, span);
}

/** Where the hole that ends at `to` begins (null: the ledger holds none). The caller tells the core from when the ledger says something new. */
export function holeStart(ledger: HerDayLedger, to: number): number | null {
  const hole = ledger.unrecorded.find(u => u.to === to);
  return hole ? hole.from : null;
}

/** The latest resume a ledger read now must know: this run's, or the switch's own record of being turned on (not one in the future). */
export function latestResume(inRun: OffResume | null, choice: RecordingChoice | null, now: number): OffResume | null {
  if (inRun) return inRun;
  return choice && choice.on === true && time(choice.at) && choice.at <= now ? { from: null, to: choice.at } : null;
}

/**
 * How long the switch may read "not known" in the middle of a run and still count as never having gone off. Changing character makes it not known
 * for a moment (the profile is read again for her): that is not an off stretch, and a hole for each change would push the real ones out of the
 * ledger (it keeps a bounded number). Longer than this (the profile could not be read), the stretch is treated like one it was off.
 */
export const UNKNOWN_IS_OFF_MS = 60_000;

/** Watches the switch across the host's ticks: when it went off, so the resume knows where its hole starts. Holds a few numbers, nothing of hers. */
export class OffWatch {
  private lastOnAt: number | null = null;
  /** undefined: not off (or not since this run began); null: off since a moment nobody knows. */
  private since: number | null | undefined = undefined;
  /** The first second the switch read "not known" after it had been on in this run (null: it is not in such a stretch). */
  private unknownAt: number | null = null;
  sawOn(now: number): void { this.lastOnAt = now; this.unknownAt = null; }
  /** The switch reads "not known" this second. Before it was ever on in this run that means nothing (the profile is still being read at startup). */
  sawUnknown(now: number): void { if (this.lastOnAt !== null && this.since === undefined && this.unknownAt === null) this.unknownAt = now; }
  /**
   * It is on again after reading "not known": a resume when the time since the last second it was seen on is UNKNOWN_IS_OFF_MS or longer (the hole starts
   * at that second; measured from there, not from the first "not known" second, so a clock that stood still before it counts too, step 1j), nothing when
   * it was shorter.
   */
  known(now: number): OffResume | null {
    const at = this.unknownAt;
    this.unknownAt = null;
    return at !== null && this.lastOnAt !== null && now - this.lastOnAt >= UNKNOWN_IS_OFF_MS ? { from: this.lastOnAt, to: now } : null;
  }
  /** The last second this run saw it on (null: not yet). */
  lastOn(): number | null { return this.lastOnAt; }
  /**
   * The run began off: its off stretch reaches back to `from` too (what the previous run did not see, or its stop: unwitnessed.ts offReachesBack). null: to
   * the last thing each ledger knows. A hole may come out too large, never too small, so the earlier of the two is kept.
   */
  reachBack(from: number | null | undefined): void {
    if (from === undefined || this.since === undefined) return;
    this.since = this.since === null || from === null ? null : Math.min(this.since, from);
  }
  /**
   * It went off and on again between two seconds (the host never saw it off), yet the switch says it was turned on after the last second the host
   * saw it on: a resume all the same, with a hole of that one second (otherwise a later run's safety net would find the ledgers not knowing it and
   * open a hole from their last record).
   */
  missed(choice: RecordingChoice | null, now: number): OffResume | null {
    if (this.lastOnAt === null || !choice || choice.on !== true || !time(choice.at) || choice.at <= this.lastOnAt || choice.at > now) return null;
    return { from: this.lastOnAt, to: now };
  }
  /** It reads off this second. Coming straight out of a "not known" stretch, the off stretch began when that one did (the last second it was seen on). */
  sawOff(now: number, choice: RecordingChoice | null): void {
    if (this.since === undefined) this.since = this.unknownAt !== null ? this.lastOnAt : offStart(this.lastOnAt, choice, now);
    this.unknownAt = null;
  }
  /** It came back on at `now`: the resume, and the watch starts over. */
  resumed(now: number): OffResume { const resume = { from: this.since ?? null, to: now }; this.since = undefined; return resume; }
}

const validId = (id: unknown): id is string => typeof id === 'string' && id.trim() !== '' && id.length <= 256 && !id.includes('\0');

/**
 * 「允许记录」 is on again at `resume.to`: every character who has a ledger gets the hole, and each one who is not `current` is not shown from now.
 * (The current one's real state is recorded by the tick that called this.) The ledgers are marked changed; the caller writes them at once.
 */
export function resumeEveryone(core: HerDayCore, resume: OffResume, current: string | null): void {
  core.noteResume(resume);
  let ids: readonly string[] = [];
  try { ids = core.options.characters?.() ?? []; } catch { ids = []; }
  for (const id of new Set([...ids, ...(validId(current) ? [current] : [])])) {
    if (!validId(id) || !core.options.characterExists(id)) continue;
    // Her own switch is off (switch.ts): her ledger is not touched; her own hole runs from when she went off until she comes back on, and covers this one.
    if (core.ownOff(id)) continue;
    const ledger = core.ledger(id); // a ledger read now gets the hole as it is read (core.ts); one already held gets it here
    let changed = coverResume(ledger, resume, before => core.witnessed(id, before), resume.to);
    const since = changed ? holeStart(ledger, resume.to) ?? resume.to : resume.to;
    if (id !== current && lastKnown(ledger) !== null) changed = appendChange(ledger, notShown(resume.to)) || changed;
    if (changed) core.changed(id, since);
  }
}
