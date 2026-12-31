// 她的一天 (I-287 step 1b): the small ledger beside a character's days file: what the time bar is made from.
//  - `changes`: when nobody could see her / she was seen again (PresenceChange), written only when the state changes, never once a second;
//  - `closed`: stretches the app was closed (from the app's own stop record, not a second heartbeat file);
//  - `interactions`: when the user chatted, patted or fed her (a time and a kind, never a word);
//  - `unrecorded`: stretches the ledger knows nothing about: 「允许记录」 was off (step 1b2, off-stretch.ts), or the records were made under a clock
//    that was far ahead and have been dropped. Neither seen nor unseen: the time bar has a hole there (shared/memory/her-day/timeline.ts unknownStretches);
//  - `writtenUntil`: how far her away-entries have been written (the pointer the return flow moves forward).
// The ledger does not know the future: a record more than FUTURE_SLACK_MS after now was made under a wrong clock and is dropped (forgetFuture).
// Everything is bounded and read tolerantly: a bad row is dropped, a bad file is an empty ledger. A ledger written by a newer app is not
// guessed at (the store then refuses to write over it). Pure: no disk, no clock.
import { HER_DAY_KNOBS, type HerDayKnobs } from '../../../shared/behaviors/her-day/knobs';
import type { Interaction, PresenceChange } from '../../../shared/memory/her-day/timeline';
import { isUnseenReason, type Span, type UnseenSpan } from '../../../shared/memory/her-day/types';

export const LEDGER_FORMAT = 1;
export const LEDGER_LIMITS = { changes: 400, closed: 60, interactions: 1500, unrecorded: 60 } as const;
const DAY_MS = 86_400_000;
/**
 * How far after now a record may be and still be believed. A clock corrected by seconds or minutes stays well inside it, and so does a time zone
 * set an hour wrong. Anything later was made while the clock was far ahead (a year, say) and it has since been put right: dropped, never clamped to.
 */
export const FUTURE_SLACK_MS = 2 * 3_600_000;

export interface HerDayLedger {
  changes: PresenceChange[];
  closed: UnseenSpan[];
  interactions: Interaction[];
  /** Stretches nothing is known about, oldest first. */
  unrecorded: Span[];
  writtenUntil: number | null;
}
export const emptyLedger = (): HerDayLedger => ({ changes: [], closed: [], interactions: [], unrecorded: [], writtenUntil: null });
/** A copy; a ledger object made before holes existed (no `unrecorded`) gets an empty list. */
export const cloneLedger = (ledger: HerDayLedger): HerDayLedger => ({
  changes: ledger.changes.map(c => ({ ...c })), closed: ledger.closed.map(c => ({ ...c })), interactions: ledger.interactions.map(i => ({ ...i })),
  unrecorded: (ledger.unrecorded ?? []).map(u => ({ ...u })), writtenUntil: ledger.writtenUntil,
});

const time = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const KINDS = ['chat', 'pat', 'feed'] as const;

export interface ReadLedger { ledger: HerDayLedger; /** The text was there but could not be read as a ledger. */ damaged: boolean; /** Written by a newer app. */ newer: boolean }

export function readLedger(text: unknown): ReadLedger {
  const out: ReadLedger = { ledger: emptyLedger(), damaged: false, newer: false };
  if (typeof text !== 'string' || !text.trim()) return out;
  let data: unknown;
  try { data = JSON.parse(text); } catch { return { ...out, damaged: true }; }
  if (!isObject(data) || !Number.isSafeInteger(data.v) || (data.v as number) < 1) return { ...out, damaged: true };
  if ((data.v as number) > LEDGER_FORMAT) return { ...out, newer: true };
  const rows = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
  const changes: PresenceChange[] = [];
  for (const row of rows(data.changes)) {
    if (!isObject(row) || !time(row.at) || typeof row.seen !== 'boolean') continue;
    changes.push(row.seen ? { at: row.at, seen: true } : { at: row.at, seen: false, reason: isUnseenReason(row.reason) ? row.reason : 'hidden' });
  }
  const closed: UnseenSpan[] = [];
  for (const row of rows(data.closed)) if (isObject(row) && time(row.from) && time(row.to) && row.to > row.from) closed.push({ from: row.from, to: row.to, reason: 'closed' });
  const interactions: Interaction[] = [];
  for (const row of rows(data.interactions)) if (isObject(row) && time(row.at) && (KINDS as readonly unknown[]).includes(row.kind)) interactions.push({ at: row.at, kind: row.kind as Interaction['kind'] });
  // A ledger from before holes existed has no such field: it simply has none.
  const unrecorded: Span[] = [];
  for (const row of rows(data.unrecorded)) if (isObject(row) && time(row.from) && time(row.to) && row.to > row.from) unrecorded.push({ from: row.from, to: row.to });
  out.ledger = {
    changes: changes.sort((a, b) => a.at - b.at).slice(-LEDGER_LIMITS.changes),
    closed: closed.sort((a, b) => a.from - b.from).slice(-LEDGER_LIMITS.closed),
    interactions: interactions.sort((a, b) => a.at - b.at).slice(-LEDGER_LIMITS.interactions),
    unrecorded: unrecorded.sort((a, b) => a.from - b.from).slice(-LEDGER_LIMITS.unrecorded),
    writtenUntil: time(data.writtenUntil) ? data.writtenUntil : null,
  };
  return out;
}

export const serializeLedger = (ledger: HerDayLedger): string => JSON.stringify({ v: LEDGER_FORMAT, ...ledger });

/** Whether the last recorded state is "seen" (no change recorded yet counts as nobody knowing: null). */
export function lastState(ledger: HerDayLedger): { seen: boolean; reason?: PresenceChange['reason'] } | null {
  const last = ledger.changes[ledger.changes.length - 1];
  return last ? { seen: last.seen, ...(last.seen ? {} : { reason: last.reason }) } : null;
}

/** The end of the latest hole the ledger holds (-Infinity: none). */
const lastHoleEnd = (ledger: HerDayLedger): number => ledger.unrecorded.reduce((end, u) => Math.max(end, u.to), -Infinity);

/**
 * A new state at `at` (the host records the state of this second, so `at` is now). Nothing is added when it is the state already recorded (a window
 * that stays hidden is not a change a second), unless a hole lies after that record: what came before a hole does not carry across it, so the first
 * state after it is written down even when it is the same. A clock that went back a little is clamped to the last change (and never into a hole),
 * so the list stays in order; records far after `at` are dropped first (forgetFuture). Returns whether the ledger changed.
 */
export function appendChange(ledger: HerDayLedger, change: PresenceChange): boolean {
  const forgot = Number.isFinite(change.at) && forgetFuture(ledger, change.at);
  const last = ledger.changes[ledger.changes.length - 1];
  const holeEnd = lastHoleEnd(ledger);
  const at = Math.max(change.at, last ? last.at : -Infinity, holeEnd);
  if (!Number.isFinite(at) || at < 0) return forgot;
  const reason = change.seen ? undefined : change.reason ?? 'hidden';
  const afterHole = !!last && holeEnd > last.at;
  if (last && !afterHole && last.seen === change.seen && (change.seen || last.reason === reason)) return forgot;
  ledger.changes.push(change.seen ? { at, seen: true } : { at, seen: false, reason });
  if (ledger.changes.length > LEDGER_LIMITS.changes) ledger.changes.splice(0, ledger.changes.length - LEDGER_LIMITS.changes);
  return true;
}

/** An interaction. One far after `now` (when given) is from a wrong clock and is refused. Returns whether it was taken. */
export function appendInteraction(ledger: HerDayLedger, interaction: Interaction, now?: number): boolean {
  if (!time(interaction.at) || !(KINDS as readonly unknown[]).includes(interaction.kind)) return false;
  if (now !== undefined && Number.isFinite(now) && interaction.at > now + FUTURE_SLACK_MS) return false;
  const last = ledger.interactions[ledger.interactions.length - 1];
  ledger.interactions.push({ at: last ? Math.max(interaction.at, last.at) : interaction.at, kind: interaction.kind });
  if (ledger.interactions.length > LEDGER_LIMITS.interactions) ledger.interactions.splice(0, ledger.interactions.length - LEDGER_LIMITS.interactions);
  return true;
}

/** A closed-app stretch, once (the same one told twice does not repeat; one that ends far after `now`, when given, is from a wrong clock). */
export function appendClosed(ledger: HerDayLedger, span: UnseenSpan | null, now?: number): boolean {
  if (!span || !time(span.from) || !time(span.to) || span.to <= span.from) return false;
  if (now !== undefined && Number.isFinite(now) && span.to > now + FUTURE_SLACK_MS) return false;
  if (ledger.closed.some(c => c.from === span.from && c.to === span.to)) return false;
  ledger.closed.push({ from: span.from, to: span.to, reason: 'closed' });
  ledger.closed.sort((a, b) => a.from - b.from);
  if (ledger.closed.length > LEDGER_LIMITS.closed) ledger.closed.splice(0, ledger.closed.length - LEDGER_LIMITS.closed);
  return true;
}

/** A stretch nothing is known about (one already inside a hole, or an empty one, adds nothing). Returns whether it was added. */
export function appendUnrecorded(ledger: HerDayLedger, span: Span): boolean {
  if (!time(span.from) || !time(span.to) || span.to <= span.from) return false;
  if (ledger.unrecorded.some(u => u.from <= span.from && u.to >= span.to)) return false;
  ledger.unrecorded.push({ from: span.from, to: span.to });
  ledger.unrecorded.sort((a, b) => a.from - b.from);
  if (ledger.unrecorded.length > LEDGER_LIMITS.unrecorded) ledger.unrecorded.splice(0, ledger.unrecorded.length - LEDGER_LIMITS.unrecorded);
  return true;
}

/** The latest moment the ledger has a record of (a change, the end of a closed stretch or of a hole, an interaction), or null when it has none. */
export function lastKnown(ledger: HerDayLedger): number | null {
  let out = -Infinity;
  for (const c of ledger.changes) out = Math.max(out, c.at);
  for (const c of ledger.closed) out = Math.max(out, c.to);
  for (const u of ledger.unrecorded) out = Math.max(out, u.to);
  for (const i of ledger.interactions) out = Math.max(out, i.at);
  return Number.isFinite(out) ? out : null;
}

/**
 * The ledger does not know the future. Records more than FUTURE_SLACK_MS after `now` were made while the clock was far ahead and it is now put
 * right: they are dropped (clamping new records to them would stall the time bar until real time caught up), the time since the last record kept
 * becomes a hole (what happened then is not known), and a "written until" pointer that far ahead goes back to now. Returns whether anything changed.
 * (Day records already stored under such future dates are left as they are: the store prunes them by count like any other day.)
 * The pointer also goes back to now when it is ahead of now by less than that and the ledger holds no record after now: it then points past
 * everything that has happened, and a stretch nobody saw her that begins now would end before it and never be asked about. While the ledger still
 * holds records after now (a clock set back a little), the pointer stays: those records may be stretches she has already written about.
 */
export function forgetFuture(ledger: HerDayLedger, now: number): boolean {
  if (!Number.isFinite(now) || now < 0) return false;
  const limit = now + FUTURE_SLACK_MS;
  const count = () => ledger.changes.length + ledger.closed.length + ledger.interactions.length + ledger.unrecorded.length;
  const before = count();
  ledger.changes = ledger.changes.filter(c => c.at <= limit);
  ledger.closed = ledger.closed.filter(c => c.to <= limit);
  ledger.interactions = ledger.interactions.filter(i => i.at <= limit);
  ledger.unrecorded = ledger.unrecorded.filter(u => u.to <= limit);
  const dropped = count() !== before;
  const pointer = ledger.writtenUntil !== null && (ledger.writtenUntil > limit || (ledger.writtenUntil > now && (lastKnown(ledger) ?? -Infinity) <= now));
  if (pointer) ledger.writtenUntil = Math.floor(now);
  if (dropped) { const kept = lastKnown(ledger); if (kept !== null && kept < now) appendUnrecorded(ledger, { from: kept, to: Math.floor(now) }); }
  return dropped || pointer;
}

/** Moves the "written until" pointer forward only (never back, never past `now`). Returns whether it moved. */
export function advanceWritten(ledger: HerDayLedger, until: number, now: number): boolean {
  if (!Number.isFinite(until) || !Number.isFinite(now)) return false;
  const next = Math.min(Math.floor(until), Math.floor(now));
  if (next < 0 || (ledger.writtenUntil !== null && next <= ledger.writtenUntil)) return false;
  ledger.writtenUntil = next;
  return true;
}

/**
 * Drops what is older than the days the store keeps. The last change before the cut stays, because it says what state she was in; so does the
 * last hole, because it says the ledger already knows the latest time 「允许记录」 came back on (off-stretch.ts would otherwise add it again).
 */
export function trimLedger(ledger: HerDayLedger, now: number, knobs: HerDayKnobs = HER_DAY_KNOBS): boolean {
  const cut = now - knobs.store.daysKept * DAY_MS;
  const before = ledger.changes.length + ledger.closed.length + ledger.interactions.length + ledger.unrecorded.length;
  const firstKept = ledger.changes.findIndex(c => c.at >= cut);
  const keepFrom = firstKept === -1 ? Math.max(0, ledger.changes.length - 1) : Math.max(0, firstKept - 1);
  ledger.changes = ledger.changes.slice(keepFrom);
  ledger.closed = ledger.closed.filter(c => c.to >= cut);
  ledger.interactions = ledger.interactions.filter(i => i.at >= cut);
  const lastHole = ledger.unrecorded[ledger.unrecorded.length - 1];
  ledger.unrecorded = ledger.unrecorded.filter(u => u.to >= cut || u === lastHole);
  return ledger.changes.length + ledger.closed.length + ledger.interactions.length + ledger.unrecorded.length !== before;
}
