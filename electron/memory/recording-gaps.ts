// When 「允许记录」 was off (docs/claude/2026-12-25-behind-gap.md). What is said meanwhile stays in the chat memory (another switch); whatever is written under
// 「允许记录」 later reads the chat memory, so it has to know which words were said while it was off and leave them out. Times only, no words, one list for every
// character (the switch is one): `<profile>/user-profiles/recording-gaps.json`. It is hers, not the switch's (`recording.json` stays with each installation):
// it belongs to the chats it is about and goes where they go.
//  - A stretch may come out too long, never too short: a word said while it was on and left out costs a line in a diary; the other way round is a promise broken.
//  - The switch was never off before the user first turned it on, and nothing is known of times before this file existed: those chats are read as before.
//  - Nothing here is ever dropped, also not by 「把已经记下的也删掉」 or by deleting a character: her page may be written from the whole chat again years later.
//  - The clock may be put back or forward meanwhile. Each user message said while it is off tells what the clock says (`noted`), so the times words really
//    carry are covered, not only those between the two clicks.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { lastWrites, makeFolder } from '../foundation/at-once';
import { createAtomicFileWriter } from '../foundation/atomic-file';
import { ofVersion, readKept } from '../foundation/unreadable-file';

/** Both ends belong to it. */
export interface OffStretch { readonly from: number; readonly to: number }
/** The stretch it is off now. `from`: the earliest time it may have begun; `base`: where the clock stood when it last jumped (or `from`); `seen`: the last time known. */
interface OpenStretch { readonly from: number; readonly base: number; readonly seen: number }
export interface OffTimes { readonly stretches: readonly OffStretch[]; readonly open: OpenStretch | null }
/** One line of the chat. `updatedAt`: a spoken line of the user's that was still growing then. */
export interface Said { readonly role: string; readonly createdAt: number; readonly updatedAt?: number }
export const NO_OFF_TIMES: OffTimes = { stretches: [], open: null };

export const RECORDING_GAPS_FILE = 'recording-gaps.json';
const MINUTE = 60_000, DAY = 86_400_000;
/** `seen` is written to the disk at most this often, so after a restart it may be this much behind. */
const SEEN_EVERY = 10 * MINUTE;
/** The clock is looked at a moment after the words were taken. */
const SLACK = 5_000;
/** Forward by more than this: the clock may have been moved, so where it stood before and where it stands now are told apart. */
const JUMP = DAY;
/** Forward by more than this is taken for a clock that is wrong: the time in between (it may be years) is no stretch it was off. Were it real, nothing was said in it. */
const WRONG = 14 * DAY;
/** The most stretches kept; more than that and the two nearest become one. */
export const MAX_STRETCHES = 500;

const time = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const whole = (from: number, to: number): OffStretch => ({ from: Math.max(0, Math.floor(from)), to: Math.max(0, Math.ceil(to)) });

/** In order, those that touch made one, never more than MAX_STRETCHES. */
function joined(stretches: readonly OffStretch[]): OffStretch[] {
  const out: OffStretch[] = [];
  for (const next of [...stretches].sort((a, b) => a.from - b.from || a.to - b.to)) {
    const last = out.at(-1);
    if (last && next.from <= last.to + 1) out[out.length - 1] = { from: last.from, to: Math.max(last.to, next.to) };
    else out.push({ from: next.from, to: next.to });
  }
  while (out.length > MAX_STRETCHES) {
    let near = 1;
    for (let i = 2; i < out.length; i++) if (out[i]!.from - out[i - 1]!.to < out[near]!.from - out[near - 1]!.to) near = i;
    out.splice(near - 1, 2, { from: out[near - 1]!.from, to: out[near]!.to });
  }
  return out;
}

/** It is off and the clock says `now`. `behind`: how far `seen` may lag behind the last words (more after a restart). */
export function offSeen(times: OffTimes, now: number, behind = SLACK): OffTimes {
  const { open } = times;
  if (!open) return times;
  const { from, base, seen } = open, lived = whole(base, seen + behind);
  if (now < seen - SLACK) return { stretches: joined([...times.stretches, lived]), open: { from: Math.max(0, Math.min(from, now - SLACK)), base: Math.max(0, now - SLACK), seen: now } };
  if (now - seen > WRONG) return { stretches: joined([...times.stretches, whole(from, seen + behind)]), open: { from: now - SLACK, base: now - SLACK, seen: now } };
  if (now - seen > JUMP) return { stretches: joined([...times.stretches, lived]), open: { from, base: now - SLACK, seen: now } };
  return now > seen ? { ...times, open: { from, base, seen: now } } : times;
}
/** It went off at `from` (seen at `now`); one that is open already goes on. */
export const offBegan = (times: OffTimes, from: number, now = from): OffTimes => times.open ? times : { stretches: times.stretches, open: { from, base: from, seen: Math.max(from, now) } };
/** It is on again at `now`. */
export function offEnded(times: OffTimes, now: number, behind = SLACK): OffTimes {
  if (!times.open) return times;
  const { stretches, open } = offSeen(times, now, behind);
  return { stretches: joined([...stretches, whole(Math.min(open!.base, open!.from), Math.max(now, open!.seen))]), open: null };
}
/** Whether something said at `at` (or from then `until`) was said while it was off. */
export const wasOff = (times: OffTimes, at: number, until = at): boolean => (!!times.open && until >= times.open.from) || times.stretches.some(stretch => until >= stretch.from && at <= stretch.to);

/** The parts of [start, end) it was on. */
export function onRanges(times: OffTimes, start: number, end: number): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  let at = start;
  for (const off of [...times.stretches, ...(times.open ? [{ from: times.open.from, to: Infinity }] : [])].sort((a, b) => a.from - b.from)) {
    if (off.from >= end) break;
    if (off.from > at) out.push({ start: at, end: off.from });
    at = Math.max(at, off.to + 1);
  }
  if (at < end) out.push({ start: at, end });
  return out;
}

/** The chat (oldest first) without what the user said while it was off and her replies to that, also one that came after it was on again. */
export function withoutOff<T extends Said>(times: OffTimes, messages: readonly T[]): T[] {
  let toOff = false;
  return messages.filter(message => {
    const theirs = message.role === 'user', off = wasOff(times, message.createdAt, theirs ? message.updatedAt : undefined);
    if (theirs) toOff = off;
    return !off && !toOff;
  });
}

function parse(value: unknown): OffTimes | null {
  const raw = ofVersion(value, 'version'), open = raw?.open as Partial<OpenStretch> | null | undefined;
  if (!raw || !Array.isArray(raw.stretches)) return null;
  const stretches = raw.stretches as Partial<OffStretch>[];
  if (!stretches.every(one => !!one && time(one.from) && time(one.to) && one.from <= one.to)) return null;
  if (open !== undefined && open !== null && !(time(open.from) && time(open.base) && time(open.seen))) return null;
  return { stretches: joined(stretches as OffStretch[]), open: open ? { from: open.from!, base: open.base!, seen: open.seen! } : null };
}

/** What a writer under 「允许记录」 asks about the chat it is about to read (UserProfileStore has it). */
export interface RecordedOnly {
  /** The chat without what was said while the switch was off. */
  withoutOffWords?<T extends Said>(messages: readonly T[]): T[];
  /** The parts of [start, end) the switch was on. */
  recordedRanges?(start: number, end: number): { start: number; end: number }[];
}
/** For every writer: only what was said while it was on. A profile store that knows of no such times (tests) leaves nothing out. */
export const saidWhileOn = <T extends Said>(profiles: RecordedOnly, messages: readonly T[]): T[] =>
  profiles.withoutOffWords ? profiles.withoutOffWords(messages) : [...messages];
/** For what is about a whole stretch of chat (a note of it): nothing in it was said while the switch was off. */
export const allSaidWhileOn = (profiles: RecordedOnly, chat: readonly Said[]): boolean => saidWhileOn(profiles, chat).length === chat.length;

export class RecordingGaps {
  private times: OffTimes = NO_OFF_TIMES;
  /** The file is there and could not be opened: what it says is not known, so everything up to here counts as said while it was off. It is not written over. */
  private unknownUntil: number | null = null;
  /** How far `seen` may be behind (see offSeen). */
  private behind = SEEN_EVERY;
  private savedSeen = 0;
  private queue: Promise<void> = Promise.resolve();
  constructor(private readonly directory: string, private readonly readText: (file: string) => Promise<string> = name => readFile(name, 'utf8')) {}
  private file(): string { return path.join(this.directory, RECORDING_GAPS_FILE); }

  /**
   * Read once, before anything is written under the switch. `choice`: the user's last choice (recording.json) and when it was made. The two files are written
   * one after the other: where they do not agree, the longer stretch is taken. Never chosen (`on` null): nothing was turned off here (a list brought over
   * from another installation may still be open: it ends).
   */
  async load(choice: { on: boolean | null; at: number | null }, now: number): Promise<void> {
    await this.read(now);
    const before = this.times;
    if (choice.on === false && !this.times.open) this.times = offBegan(this.times, Math.min(choice.at ?? now, now), now);
    else if (choice.on !== false && this.times.open) this.times = offEnded(this.times, now, this.behind);
    if (this.times !== before) this.save();
  }
  private async read(now: number, first = true): Promise<void> {
    let missing = false;
    const found = await readKept(this.file(), parse, async file => { try { return await this.readText(file); } catch (error) { missing = (error as NodeJS.ErrnoException)?.code === 'ENOENT'; throw error; } });
    this.unknownUntil = found.held ? this.unknownUntil ?? now : null;
    if (found.value) {
      const { stretches, open } = found.value, mine = this.times.open;
      // Read late (it was held at the start): what this run knows goes on, and the stretch the file still has open is over if the switch is on by now.
      const over = open && !first && !mine ? [whole(Math.min(open.from, open.base), open.seen + SEEN_EVERY)] : [];
      this.times = { stretches: joined([...this.times.stretches, ...stretches, ...over]), open: mine && open ? { ...mine, from: Math.min(mine.from, open.from) } : mine ?? (first ? open : null) };
      this.savedSeen = open?.seen ?? 0;
    }
    // Damaged and moved aside: which words were said while it was off is not known any more, so none from before now are used. Nothing of the chat is touched.
    else if (!found.held && !missing) { this.times = { stretches: joined([...this.times.stretches, { from: 0, to: now }]), open: this.times.open }; this.save(); }
  }

  /** The switch was turned off, or on. */
  turned(on: boolean, now: number): void {
    const before = this.times;
    this.times = on ? offEnded(before, now, this.behind) : offBegan(before, now);
    if (!on && !before.open) this.behind = SLACK;
    if (this.times !== before) this.save();
  }
  /** The user said something: while it is off, what the clock says then. */
  noted(now: number): void {
    const before = this.times;
    if (!before.open) return;
    this.times = offSeen(before, now, this.behind);
    this.behind = SLACK;
    if (this.times.stretches !== before.stretches || now - this.savedSeen >= SEEN_EVERY) this.save();
  }
  private all(): OffTimes { return this.unknownUntil === null ? this.times : { ...this.times, stretches: joined([...this.times.stretches, { from: 0, to: this.unknownUntil }]) }; }
  wasOff(at: number, until?: number): boolean { return wasOff(this.all(), at, until); }
  withoutOff<T extends Said>(messages: readonly T[]): T[] { return withoutOff(this.all(), messages); }
  onRanges(start: number, end: number): { start: number; end: number }[] { return onRanges(this.all(), start, end); }

  /** Also while the app is quitting, like the switch's own file. What it holds when its turn comes is what is written. */
  private save(): void {
    if (this.times.open) this.savedSeen = this.times.open.seen;
    this.queue = this.queue.then(async () => {
      try {
        if (this.unknownUntil !== null) { await this.read(this.unknownUntil, false); if (this.unknownUntil !== null) return; } // still held: the next change tries again
        const { stretches, open } = this.times;
        await makeFolder(this.directory, lastWrites, 0o700);
        await createAtomicFileWriter({})(this.file(), JSON.stringify({ version: 1, stretches, ...(open ? { open } : {}) }) + '\n');
      } catch { /* Not saved: it holds until the app closes, and the switch's own file says at the next start whether it is off, and since when. */ }
    });
  }
  settled(): Promise<void> { return this.queue; }
}
