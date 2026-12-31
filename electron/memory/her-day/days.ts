// 她的一天 (I-287 step 1b): turning the ledger and her own-life log into the time bar of a day. Pure: every time comes in, nothing is read or written.
//  - presenceNow: whether somebody can see the shown character this second, and if not why (asleep, locked, window hidden);
//  - notShown: the one rule for every character who is not the shown one: nobody sees her, and the reason says hidden (it never says the user is
//    with someone else; the main session's decision 2026-12-10, easy to undo here). The host uses it when the character changes and when
//    「允许记录」 comes back on (off-stretch.ts);
//  - gapsOf: the unseen stretches of the ledger, with what the user did with her and the holes cut out (shared/memory/her-day/timeline.ts does the sums);
//  - dayWithBlocks: a day record whose time bar is rebuilt; her entries and "next" stay as they are. A past day whose own-life log has already
//    expired keeps the screen blocks it had (the log is only kept a few days), and only gets the stretches nobody saw added.
// A hole (the ledger knows nothing: 「允许记录」 was off, or before its first record) has no block of any kind, on every path (step 1b2).
// A stored block something of hers hangs on (one of her entries, or the mark of one the user deleted) is kept as it is, id and shape, on every rebuild:
// a hole, a lost ledger, the cap on blocks per day never take it, and what is built fresh only fills in around it (step 1j, keepPinned). Her entry was
// taken while the switch was on, so that stretch was seen; and the mark keeps "not asked again" pointing at the same stretch.
import { HER_DAY_KNOBS, type HerDayKnobs } from '../../../shared/behaviors/her-day/knobs';
import type { HerLifeLogEntry } from '../../../shared/stage';
import { blockIdFor, buildDayBlocks, subtractSpans, unknownStretches, unseenGaps, withYouBlocks, type PresenceChange } from '../../../shared/memory/her-day/timeline';
import type { HerDayBlock, HerDayCalendar, HerDayRecord, Span, UnseenReason, UnseenSpan } from '../../../shared/memory/her-day/types';
import type { HerDayLedger } from './ledger';

export interface PresenceInput {
  /** The companion window is up (herOnScreen). */
  onScreen: boolean;
  /** Only known while 「知道你是不是在忙」 is on: null when it is off, and then neither locked nor sleep is ever the reason. */
  power: { locked: boolean; asleep: boolean } | null;
}

/** The shown character's presence this second (a character who is not shown is notShown, never this). */
export function presenceNow(input: PresenceInput): { seen: true } | { seen: false; reason: UnseenReason } {
  if (input.power?.asleep === true) return { seen: false, reason: 'sleep' };
  if (input.power?.locked === true) return { seen: false, reason: 'locked' };
  if (!input.onScreen) return { seen: false, reason: 'hidden' };
  return { seen: true };
}

export const presenceChange = (state: ReturnType<typeof presenceNow>, at: number): PresenceChange => (state.seen ? { at, seen: true } : { at, seen: false, reason: state.reason });

/** A character who is not the shown one, from `at`. */
export const notShown = (at: number): PresenceChange => ({ at, seen: false, reason: 'hidden' });

const FOREVER = 8.64e15;
export interface GapsView {
  gaps: UnseenSpan[];
  open: UnseenSpan | null;
  together: Span[];
  /** Where the ledger knows nothing (timeline.ts unknownStretches): no block, no gap, no fact there. */
  holes: Span[];
}

/** The unseen stretches the ledger holds (finished ones, and the one still going on), without the time the user spent with her and without the holes. */
export function gapsOf(ledger: HerDayLedger, now: number, knobs: HerDayKnobs = HER_DAY_KNOBS): GapsView {
  const together = withYouBlocks(ledger.interactions, { from: 0, to: FOREVER }, knobs).map(({ from, to }) => ({ from, to }));
  const holes = unknownStretches({ changes: ledger.changes, closed: ledger.closed, interactions: ledger.interactions, unrecorded: ledger.unrecorded, now });
  const { gaps, open } = unseenGaps({ changes: ledger.changes, closed: ledger.closed, together, holes, now }, knobs);
  return { gaps, open, together, holes };
}

const overlaps = (a: Span, b: Span) => a.from < b.to && b.from < a.to;

export interface DayInput {
  /** The record kept for this date, or null. */
  record: HerDayRecord | null;
  /** Any moment inside the day. */
  at: number;
  calendar: HerDayCalendar;
  lifeLog: readonly HerLifeLogEntry[];
  ledger: HerDayLedger;
  view: GapsView;
  now: number;
}

/** The ids of a stored day's blocks something of hers hangs on: one of her entries, or the mark of one the user deleted. */
export function pinnedIds(record: Pick<HerDayRecord, 'entries' | 'removed'> | null | undefined): Set<string> {
  const ids = new Set<string>();
  for (const entry of record?.entries ?? []) if (entry.block) ids.add(entry.block);
  for (const mark of record?.removed ?? []) if (mark.block) ids.add(mark.block);
  return ids;
}

/**
 * The stored blocks in `pinned` stay exactly as they are; the rest is cut around them (a piece too short to be a block of its kind is dropped), given
 * the id its start gives it (never one a kept block has), and, over the day's cap, the shortest of the rest go first (screen blocks before the others).
 */
export function keepPinned(blocks: readonly HerDayBlock[], previous: readonly HerDayBlock[], pinned: ReadonlySet<string>, calendar: HerDayCalendar, knobs: HerDayKnobs = HER_DAY_KNOBS): HerDayBlock[] {
  const pins = previous.filter(b => pinned.has(b.id));
  if (!pins.length) return [...blocks];
  const shortest = (b: HerDayBlock) => (b.kind === 'seen' ? knobs.blocks.seenMinMinutes : b.kind === 'unseen' ? knobs.away.minGapMinutes : 0) * 60_000;
  // A block no kept one touches stays whole; one that is cut keeps the pieces long enough to be a block of its kind.
  const rest = blocks.flatMap(b => (pins.some(p => overlaps(p, b)) ? subtractSpans([b], pins).filter(piece => piece.to - piece.from >= Math.max(1, shortest(piece))) : [b]))
    .sort((a, b) => a.from - b.from);
  const room = Math.max(0, knobs.store.maxBlocksPerDay - pins.length);
  const rank = (b: HerDayBlock) => (b.kind === 'seen' ? 0 : 1) * 8.64e7 + (b.to - b.from);
  const drop = new Set(rest.slice().sort((a, b) => rank(a) - rank(b)).slice(0, Math.max(0, rest.length - room)));
  const taken = new Set(pins.map(b => b.id));
  const fresh = rest.filter(b => !drop.has(b)).map(b => {
    const base = blockIdFor(b.kind, b.from, calendar);
    let id = base, n = 2;
    while (taken.has(id)) id = `${base}_${n++}`;
    taken.add(id);
    return { ...b, id } as HerDayBlock;
  });
  return [...pins.map(b => structuredClone(b)), ...fresh].sort((a, b) => a.from - b.from);
}

/** The blocks of one day from what is known now (nothing is stored here). `pinned`: ids of `previous` blocks something of hers hangs on (kept as they are). */
export function blocksOfDay(input: Omit<DayInput, 'record'> & { previous?: readonly HerDayBlock[]; pinned?: ReadonlySet<string> }, knobs: HerDayKnobs = HER_DAY_KNOBS): HerDayBlock[] {
  const { calendar, at, view, now } = input;
  const from = calendar.dayStart(at), to = calendar.nextDayStart(at);
  const unseen = [...view.gaps, ...(view.open ? [{ ...view.open, to: Math.min(view.open.to, now) }] : [])];
  const fresh = buildDayBlocks({ day: at, calendar, lifeLog: input.lifeLog, interactions: input.ledger.interactions, gaps: unseen, holes: view.holes }, knobs);
  const pinned = input.pinned ?? new Set<string>();
  const ownLogToday = input.lifeLog.some(row => row.to > from && row.from < to);
  const old = (input.previous ?? []).filter((b): b is Extract<HerDayBlock, { kind: 'seen' }> => b.kind === 'seen' && !pinned.has(b.id));
  if (ownLogToday || !old.length) return keepPinned(fresh, input.previous ?? [], pinned, calendar, knobs);
  // Her own-life log no longer has this day: keep the screen blocks it had where nothing newer sits on top of them (and never inside a hole).
  const kept = subtractSpans(old.filter(b => !fresh.some(f => overlaps(f, b))), view.holes);
  const merged = [...fresh, ...kept].sort((a, b) => a.from - b.from);
  return keepPinned(merged.length > knobs.store.maxBlocksPerDay ? merged.slice(-knobs.store.maxBlocksPerDay) : merged, input.previous ?? [], pinned, calendar, knobs);
}

export function dayWithBlocks(input: DayInput, knobs: HerDayKnobs = HER_DAY_KNOBS): HerDayRecord {
  const date = input.calendar.dateKey(input.at);
  const blocks = blocksOfDay({ ...input, previous: input.record?.blocks, pinned: pinnedIds(input.record) }, knobs);
  if (!input.record) return { date, blocks, entries: [], next: [] };
  // The record's own fields in their own order (a user's deletion put back by the bin is then the same bytes): only the time bar is new.
  const { removed, ...rest } = input.record;
  return { ...rest, date, blocks, ...(removed?.length ? { removed } : {}) };
}
