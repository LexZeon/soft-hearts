// 她的一天: the time bar of one day, and the stretches nobody saw her (I-287 step 1a).
// Pure: every time comes in from outside (ms), the local day comes from a HerDayCalendar, nothing reads a clock.
//
// Rules this file holds (each has a test in tests/her-day-timeline.test.ts; the gap rules also have a mutation in scripts/dev/mutations/memory.json):
//  - a clock that jumps back never makes a negative or overlapping span: an event earlier than the one before it is clamped to it;
//  - overlapping or touching unseen spans become one; what the user did with her (chat, pat, feed) wins over "nobody saw her";
//  - an unseen stretch shorter than knobs.away.minGapMinutes is not a stretch of her own time (it is dropped, never rounded up);
//  - a block that crosses local midnight is cut into one block per local date, so a day only ever holds its own time;
//  - a hole (a stretch the ledger knows nothing about: 「允许记录」 was off, or before the first thing it recorded) is neither seen nor unseen: no block,
//    no gap, and it runs on until the next state recorded after it, so what came before it never carries across (step 1b2, unknownStretches).
import { HER_DAY_KNOBS, type HerDayKnobs } from '../../behaviors/her-day/knobs';
import type { HerLifeLogEntry } from '../../stage';
import type { HerDayBlock, HerDayCalendar, Span, UnseenReason, UnseenSpan } from './types';
import { isUnseenReason } from './types';

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const MAX_PIECES = 4000;
const ok = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** One switch of whether anybody can see her. `seen: true`: from `at` she is on the screen; false: from `at` nobody sees her, for `reason`. */
export interface PresenceChange { at: number; seen: boolean; reason?: UnseenReason }
/** One thing the user did with her. */
export interface Interaction { at: number; kind: 'chat' | 'pat' | 'feed' }

/** Union of spans (overlapping or touching ones become one), sorted. Bad spans (not finite, empty, backwards) are dropped. */
export function mergeSpans<T extends Span>(spans: readonly T[]): Span[] {
  const sorted = spans.filter(s => ok(s.from) && ok(s.to) && s.to > s.from).map(s => ({ from: s.from, to: s.to })).sort((a, b) => a.from - b.from);
  const out: Span[] = [];
  for (const span of sorted) {
    const last = out[out.length - 1];
    if (last && span.from <= last.to) last.to = Math.max(last.to, span.to); else out.push(span);
  }
  return out;
}

/** `spans` with `holes` cut out. */
export function subtractSpans<T extends Span>(spans: readonly T[], holes: readonly Span[]): T[] {
  const cuts = mergeSpans(holes);
  const out: T[] = [];
  for (const span of spans) {
    let from = span.from;
    for (const cut of cuts) {
      if (cut.to <= from) continue;
      if (cut.from >= span.to) break;
      if (cut.from > from) out.push({ ...span, from, to: cut.from });
      from = Math.max(from, cut.to);
    }
    if (from < span.to) out.push({ ...span, from, to: span.to });
  }
  return out;
}

/** Overlapping or touching unseen spans become one; its reason is the one that covered most of it (the earlier on a tie). */
export function mergeUnseen(spans: readonly UnseenSpan[]): UnseenSpan[] {
  const sorted = spans.filter(s => ok(s.from) && ok(s.to) && s.to > s.from && isUnseenReason(s.reason)).sort((a, b) => a.from - b.from);
  const out: UnseenSpan[] = [];
  let group: UnseenSpan[] = [];
  const flush = () => {
    if (!group.length) return;
    const ms = new Map<UnseenReason, number>();
    for (const part of group) ms.set(part.reason, (ms.get(part.reason) ?? 0) + (part.to - part.from));
    let reason = group[0].reason;
    for (const [candidate, total] of ms) if (total > (ms.get(reason) ?? 0)) reason = candidate;
    out.push({ from: group[0].from, to: Math.max(...group.map(p => p.to)), reason });
    group = [];
  };
  let end = -Infinity;
  for (const span of sorted) {
    if (group.length && span.from > end) { flush(); end = -Infinity; }
    group.push(span); end = Math.max(end, span.to);
  }
  flush();
  return out;
}

/**
 * The closed-app stretch: the last "I am still here" moment before the app stopped, until it started again. The host only has to write
 * a moment every knobs.away.heartbeatMinutes; a forced quit makes this stretch start up to that long early. Null when the clock went back.
 */
export function closedSpan(lastBeat: number | null | undefined, startedAt: number): UnseenSpan | null {
  if (!ok(lastBeat) || !ok(startedAt) || startedAt <= lastBeat) return null;
  return { from: lastBeat, to: startedAt, reason: 'closed' };
}

export interface KnownInput {
  /** The switches the host recorded, in the order it recorded them. */
  changes: readonly PresenceChange[];
  closed?: readonly UnseenSpan[];
  interactions?: readonly Interaction[];
  /** The stretches the ledger itself says it knows nothing about (「允许记录」 was off, or a wrong clock's records were dropped). */
  unrecorded?: readonly Span[];
  now: number;
}

/**
 * The holes of a time bar: the time before the first thing the ledger recorded (a change, a closed stretch or an interaction), and each stretch it
 * says it knows nothing about. A hole runs on until the next state recorded at or after its end (until `now` when there is none yet): the state
 * from before the hole never carries across it. Merged, sorted, never negative.
 */
export function unknownStretches(input: KnownInput): Span[] {
  const now = ok(input.now) ? input.now : 0;
  const times: number[] = [];
  let cursor = -Infinity;
  for (const change of input.changes) { if (!ok(change?.at)) continue; cursor = Math.max(change.at, cursor); times.push(cursor); } // clamped as unseenGaps does
  const nextState = (from: number) => { const found = times.find(t => t >= from); return found ?? Math.max(from, now); };
  let first = times.length ? times[0] : Infinity;
  for (const c of input.closed ?? []) if (ok(c?.from)) first = Math.min(first, c.from);
  for (const i of input.interactions ?? []) if (ok(i?.at)) first = Math.min(first, i.at);
  const holes: Span[] = [{ from: 0, to: Number.isFinite(first) ? first : Math.max(0, now) }];
  for (const u of input.unrecorded ?? []) if (ok(u?.from) && ok(u?.to) && u.to > u.from) holes.push({ from: u.from, to: nextState(u.to) });
  return mergeSpans(holes);
}

export interface UnseenInput {
  /** The switches the host recorded, in the order it recorded them. */
  changes: readonly PresenceChange[];
  /** Closed-app stretches (closedSpan), if any. */
  closed?: readonly UnseenSpan[];
  /** Stretches with the user (withYouSpans): they win over "nobody saw her". */
  together?: readonly Span[];
  /** Holes (unknownStretches): neither seen nor unseen, cut out of every stretch. */
  holes?: readonly Span[];
  now: number;
}
export interface UnseenResult {
  /** Finished stretches that last at least knobs.away.minGapMinutes, oldest first. */
  gaps: UnseenSpan[];
  /** A stretch still going on at `now` that is already long enough (not a gap yet: she has not come back). */
  open: UnseenSpan | null;
}

export function unseenGaps(input: UnseenInput, knobs: HerDayKnobs = HER_DAY_KNOBS): UnseenResult {
  const min = knobs.away.minGapMinutes * MINUTE;
  const pieces: UnseenSpan[] = [...(input.closed ?? [])];
  let cursor = -Infinity;
  let current: { from: number; reason: UnseenReason } | null = null;
  for (const change of input.changes) {
    if (!ok(change?.at)) continue;
    const at = Math.max(change.at, cursor); // a clock that went back is clamped, never negative or overlapping
    cursor = at;
    if (!change.seen) {
      const reason = isUnseenReason(change.reason) ? change.reason : 'hidden';
      if (current && current.reason !== reason) { pieces.push({ from: current.from, to: at, reason: current.reason }); current = { from: at, reason }; }
      else if (!current) current = { from: at, reason };
    } else if (current) { pieces.push({ from: current.from, to: at, reason: current.reason }); current = null; }
  }
  const together = input.together ?? [];
  const cut = [...together, ...(input.holes ?? [])];
  const merged = subtractSpans(mergeUnseen(pieces), cut);
  const gaps = merged.filter(s => s.to - s.from >= min);
  let open: UnseenSpan | null = null;
  if (current && ok(input.now) && input.now > current.from) {
    // The stretch still going on, with the time with the user and the holes cut out: the piece that reaches now is the open one; a piece that ends
    // before now (a hole began, or the user came) is finished.
    for (const piece of subtractSpans([{ from: current.from, to: input.now, reason: current.reason }], cut)) {
      if (piece.to - piece.from < min) continue;
      if (piece.to >= input.now) open = piece; else gaps.push(piece);
    }
    gaps.sort((a, b) => a.from - b.from);
  }
  return { gaps, open };
}

/** The gaps she has not written about yet: those that end after `writtenUntil` (a gap half written is cut to start there). */
export function gapsToWrite(gaps: readonly UnseenSpan[], writtenUntil: number | null | undefined, knobs: HerDayKnobs = HER_DAY_KNOBS): UnseenSpan[] {
  const from = ok(writtenUntil) ? writtenUntil : -Infinity;
  const min = knobs.away.minGapMinutes * MINUTE;
  return gaps.filter(g => g.to > from).map(g => ({ ...g, from: Math.max(g.from, from) })).filter(g => g.to - g.from >= min);
}

export type GapTier = 'short' | 'night' | 'days';
export function gapTier(span: Span, knobs: HerDayKnobs = HER_DAY_KNOBS): GapTier {
  const ms = span.to - span.from;
  return ms >= knobs.away.daysFromHours * HOUR ? 'days' : ms >= knobs.away.nightFromHours * HOUR ? 'night' : 'short';
}

/** A span cut at local midnights: one piece per local date. */
export function splitByDate(span: Span, calendar: HerDayCalendar): Span[] {
  const out: Span[] = [];
  let from = span.from;
  while (from < span.to && out.length < MAX_PIECES) {
    const next = calendar.nextDayStart(from);
    const to = next > from ? Math.min(span.to, next) : span.to;
    out.push({ from, to });
    from = to;
  }
  return out;
}

const PREFIX: Readonly<Record<HerDayBlock['kind'], string>> = { seen: 's', 'with-you': 'w', unseen: 'u' };
/** 's1405' = a block of her own screen time starting at 14:05 local. */
export function blockIdFor(kind: HerDayBlock['kind'], from: number, calendar: HerDayCalendar): string {
  const minute = Math.max(0, Math.min(1439, Math.floor(calendar.minuteOfDay(from))));
  // On the day the clock goes back, one wall-clock minute happens twice: the later pass is told apart by
  // a "b", so planReturn and buildDayBlocks mint the same id for the same stretch.
  const extraMinutes = Math.floor((from - calendar.dayStart(from) - minute * MINUTE) / MINUTE);
  const secondPass = extraMinutes >= 1 && Math.floor(calendar.minuteOfDay(from - extraMinutes * MINUTE)) === minute;
  return `${PREFIX[kind]}${String(Math.floor(minute / 60)).padStart(2, '0')}${String(minute % 60).padStart(2, '0')}${secondPass ? 'b' : ''}`;
}
const unique = (id: string, taken: Set<string>) => { let out = id, n = 2; while (taken.has(out)) out = `${id}_${n++}`; taken.add(out); return out; };

/** The sessions with her: interactions closer than knobs.blocks.togetherGapMinutes to the one before are one block. */
export function withYouBlocks(interactions: readonly Interaction[], day: Span, knobs: HerDayKnobs = HER_DAY_KNOBS): Array<Span & { chats: number; pats: number; feeds: number }> {
  const gap = knobs.blocks.togetherGapMinutes * MINUTE;
  const inside = interactions.filter(i => ok(i?.at) && i.at >= day.from && i.at < day.to).sort((a, b) => a.at - b.at);
  const out: Array<Span & { chats: number; pats: number; feeds: number }> = [];
  for (const item of inside) {
    const last = out[out.length - 1];
    if (last && item.at - (last.to - MINUTE) <= gap) last.to = Math.min(day.to, Math.max(last.to, item.at + MINUTE));
    else out.push({ from: item.at, to: Math.min(day.to, item.at + MINUTE), chats: 0, pats: 0, feeds: 0 });
    const target = out[out.length - 1];
    if (item.kind === 'chat') target.chats++; else if (item.kind === 'pat') target.pats++; else if (item.kind === 'feed') target.feeds++;
  }
  return out;
}

export interface DayInput {
  /** Any moment inside the local day. */
  day: number;
  calendar: HerDayCalendar;
  /** Her own-life log (shared/stage/her-life.ts). */
  lifeLog: readonly HerLifeLogEntry[];
  interactions: readonly Interaction[];
  /** unseenGaps(...).gaps */
  gaps: readonly UnseenSpan[];
  /** Holes (unknownStretches): no block of any kind there. */
  holes?: readonly Span[];
}

/** The time bar of one local day: what she did on the screen, the time with the user, and the stretches nobody saw her. No block overlaps another. */
export function buildDayBlocks(input: DayInput, knobs: HerDayKnobs = HER_DAY_KNOBS): HerDayBlock[] {
  const { calendar } = input;
  const day: Span = { from: calendar.dayStart(input.day), to: calendar.nextDayStart(input.day) };
  if (!(day.to > day.from)) return [];
  const clip = (span: Span): Span | null => { const from = Math.max(span.from, day.from), to = Math.min(span.to, day.to); return to > from ? { from, to } : null; };

  // The day without its holes: the time with the user is grouped inside each known piece, so a hole between two interactions parts them.
  const holes = mergeSpans(input.holes ?? []);
  const together = subtractSpans([day], holes).flatMap(piece => withYouBlocks(input.interactions, piece, knobs));
  const unseen = subtractSpans(mergeUnseen(input.gaps.flatMap(g => { const c = clip(g); return c ? [{ ...c, reason: g.reason }] : []; })), [...together, ...holes]);
  // Her own log: sorted, a row never starts before the one before it ended (two rows over the same time do not both count).
  const rows = input.lifeLog.filter(r => ok(r?.from) && ok(r?.to) && r.to > r.from).slice().sort((a, b) => a.from - b.from);
  const seenRaw: Array<Span & { activity: HerLifeLogEntry['activity'] }> = [];
  let edge = -Infinity;
  for (const row of rows) {
    const from = Math.max(row.from, edge);
    if (row.to > from) { seenRaw.push({ from, to: row.to, activity: row.activity }); edge = row.to; }
  }
  const seen = subtractSpans(seenRaw.flatMap(r => { const c = clip(r); return c ? [{ ...c, activity: r.activity }] : []; }), [...together, ...unseen, ...holes])
    .filter(s => s.to - s.from >= knobs.blocks.seenMinMinutes * MINUTE);

  const taken = new Set<string>();
  let blocks: HerDayBlock[] = [
    ...together.map(t => ({ kind: 'with-you' as const, id: '', from: t.from, to: t.to, chats: t.chats, pats: t.pats, feeds: t.feeds })),
    ...unseen.map(u => ({ kind: 'unseen' as const, id: '', from: u.from, to: u.to, reason: u.reason })),
    ...seen.map(s => ({ kind: 'seen' as const, id: '', from: s.from, to: s.to, activity: s.activity })),
  ].sort((a, b) => a.from - b.from);
  if (blocks.length > knobs.store.maxBlocksPerDay) {
    // Over the cap: the shortest seen blocks go first, then the shortest of the rest.
    const rank = (b: HerDayBlock) => (b.kind === 'seen' ? 0 : 1) * DAY + (b.to - b.from);
    const drop = new Set(blocks.slice().sort((a, b) => rank(a) - rank(b)).slice(0, blocks.length - knobs.store.maxBlocksPerDay));
    blocks = blocks.filter(b => !drop.has(b));
  }
  return blocks.map(b => ({ ...b, id: unique(blockIdFor(b.kind, b.from, calendar), taken) }) as HerDayBlock);
}

export interface ReturnPlan {
  tier: GapTier;
  /** Whole days she was away, rounded (at least 1). */
  days: number;
  /** How many entries to ask for: by the length, never more than knobs.away.maxReturnEntries. */
  count: number;
  /** The gap cut by local date: one unseen block per date, ids as in a day record. */
  pieces: Array<{ date: string; block: Extract<HerDayBlock, { kind: 'unseen' }> }>;
}

export function planReturn(gap: UnseenSpan, calendar: HerDayCalendar, knobs: HerDayKnobs = HER_DAY_KNOBS): ReturnPlan {
  const tier = gapTier(gap, knobs);
  const days = Math.max(1, Math.round((gap.to - gap.from) / DAY));
  const wanted = tier === 'short' ? knobs.away.countShort : tier === 'night' ? knobs.away.countNight : days * knobs.away.perDayWhenDays;
  const count = Math.max(1, Math.min(knobs.away.maxReturnEntries, wanted));
  const pieces = splitByDate(gap, calendar).map(p => ({
    date: calendar.dateKey(p.from),
    block: { kind: 'unseen' as const, id: blockIdFor('unseen', p.from, calendar), from: p.from, to: p.to, reason: gap.reason },
  }));
  return { tier, days, count, pieces };
}
