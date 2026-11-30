// 她自己的时间 (I-247 step 2, docs/claude/2026-11-27-i247-step2-ledger-quota.md): the ledger of what she makes on her own time, the
// quota it spends from (the user's Claude usage, shown as "letters"), the week it counts in, and the control page's view and requests.
// Pure: no disk, no model, no clock of its own. The host is electron/initiative/own-time/host.ts.
//
// Rules this file holds (each has a test and a mutation in scripts/dev/mutations/initiative.json):
//  - only her own pieces count against the quota: a special day and what the user asked for are listed, never counted;
//  - a piece in progress counts with its reservation (the per-piece cap), so two can never overrun the week together;
//  - a piece is started only while what is left covers one whole per-piece cap;
//  - a piece found "doing" when the app starts is "unfinished" and counts its reservation (its real cost is not known);
//  - opening the quota or making it bigger is a raise (it spends more of the user's money: the host asks first).
import { OWN_TIME_KNOBS, type OwnTimeKnobs, type OwnTimeTier } from '../behaviors/own-time/knobs';

export const OWN_TIME_QUOTAS = ['off', 'small', 'medium', 'large'] as const;
export type OwnTimeQuota = (typeof OWN_TIME_QUOTAS)[number];
/** What she can make on her own time. Step 2 has letters (and small text things) only. */
export const OWN_TIME_KINDS = ['letter'] as const;
export type OwnTimeKind = (typeof OWN_TIME_KINDS)[number];
export const OWN_TIME_STATUSES = ['doing', 'done', 'unfinished', 'dropped'] as const;
export type OwnTimeStatus = (typeof OWN_TIME_STATUSES)[number];
/** What she says becomes of it: kept to herself, for the user later (the only one she mentions, once), or let go once made. */
export const OWN_TIME_DISPOSITIONS = ['private', 'for-you', 'let-go'] as const;
export type OwnTimeDisposition = (typeof OWN_TIME_DISPOSITIONS)[number];
/** Why a piece did not finish (closed). */
export const OWN_TIME_UNFINISHED = ['interrupted', 'failed', 'stale', 'over-cap', 'refused'] as const;
export type OwnTimeUnfinished = (typeof OWN_TIME_UNFINISHED)[number];
/** Why she did not start one when the host looked (closed; the page shows the last one). */
export const OWN_TIME_SKIPS = ['quota-off', 'paused', 'scope-off', 'no-character', 'quota-short', 'subscription-high', 'nothing-to-do', 'no-folder',
  'asleep', 'chatting', 'you-busy', 'limit-hit', 'busy'] as const;
export type OwnTimeSkip = (typeof OWN_TIME_SKIPS)[number];

const has = <T extends string>(list: readonly T[], value: unknown): value is T => typeof value === 'string' && (list as readonly string[]).includes(value);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const round2 = (value: number) => Math.round(value * 100) / 100;

export interface OwnTimeUsage {
  inputTokens: number | null; outputTokens: number | null; cacheWriteTokens: number | null; cacheReadTokens: number | null;
  /** The equivalent cost in US dollars, as the other side reported it. */
  costUsd: number | null;
}

export interface OwnTimeRow {
  id: string;
  /** When it was started (written before the model is asked). */
  at: number;
  endAt?: number;
  kind: OwnTimeKind;
  /** The file name in her folder ('' until it is written). */
  name: string;
  /** Who started it: she did (her own time), or the user asked in the chat ("你要的": never counted). */
  by: 'her' | 'you';
  /** A special day's keepsake: listed, never counted. */
  special?: true;
  status: OwnTimeStatus;
  why?: OwnTimeUnfinished;
  disposition?: OwnTimeDisposition;
  usage?: OwnTimeUsage;
  /** What it cost in letters (two decimals). Not known (stopped part way, nothing reported): the per-piece cap, `estimated`. */
  letters: number;
  estimated?: true;
  /** While doing: the per-piece cap set aside before the call. */
  reserved?: number;
  /** The user took it back (it went to her recycle bin). */
  withdrawn?: true;
}

export interface OwnTimeCharacter {
  rows: OwnTimeRow[];
  /** When she may start the next one of her own (the swappable "when", own-time-when.ts). */
  nextAt: number | null;
  /** Rows she has not been told about yet ("待告诉她的一件事": the next chat turn carries them, once). */
  untold: string[];
}

export interface OwnTimeLedger {
  v: 1;
  quota: OwnTimeQuota;
  paused: boolean;
  scope: { letters: boolean };
  /** Each week's allowance in letters as it was while the quota was on (the carry reads last week's). Keyed by the week's start. */
  weeks: Record<string, number>;
  lastSkip: { at: number; reason: OwnTimeSkip } | null;
  characters: Record<string, OwnTimeCharacter>;
}

export const emptyOwnTimeLedger = (): OwnTimeLedger => ({ v: 1, quota: 'off', paused: false, scope: { letters: true }, weeks: {}, lastSkip: null, characters: {} });
export const emptyOwnTimeCharacter = (): OwnTimeCharacter => ({ rows: [], nextAt: null, untold: [] });

export function tierOf(quota: OwnTimeQuota, knobs: OwnTimeKnobs = OWN_TIME_KNOBS): OwnTimeTier | null {
  return quota === 'off' ? null : knobs.tiers[quota];
}
/** Opening the quota or a bigger tier: it spends more of the user's money, so the host asks first. Smaller or off: never asked. */
export function quotaRaises(from: OwnTimeQuota, to: OwnTimeQuota): boolean {
  return OWN_TIME_QUOTAS.indexOf(to) > OWN_TIME_QUOTAS.indexOf(from);
}

/** Letters from the reported cost; null when the cost is not known. */
export function lettersOf(usage: OwnTimeUsage | null | undefined, knobs: OwnTimeKnobs = OWN_TIME_KNOBS): number | null {
  if (!usage || !finite(usage.costUsd) || usage.costUsd < 0) return null;
  return round2(usage.costUsd / knobs.letterUsd);
}

const WEEK_MS = 7 * 86_400_000;
export interface OwnTimeWeek { start: number; end: number; key: string; source: 'subscription' | 'calendar' }
/**
 * The week she counts in: the subscription's own seven-day window when its reset time is known (its end is the reset), else the
 * calendar week from Monday 00:00 local time.
 */
export function weekOf(now: number, resetsAt: number | null | undefined): OwnTimeWeek {
  if (finite(resetsAt) && resetsAt > now && resetsAt - now <= WEEK_MS + 3_600_000) {
    const start = Math.round((resetsAt - WEEK_MS) / 60_000) * 60_000;
    return { start, end: start + WEEK_MS, key: `s${start}`, source: 'subscription' };
  }
  const d = new Date(now), back = (d.getDay() + 6) % 7;
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime();
  return { start, end: start + WEEK_MS, key: `c${start}`, source: 'calendar' };
}

/** A row counts against the quota: hers, not a special day. A piece still in progress counts its reservation. */
export function countedLetters(row: OwnTimeRow): number {
  if (row.by !== 'her' || row.special) return 0;
  return row.status === 'doing' ? Math.max(row.letters, row.reserved ?? 0) : row.letters;
}
function spentIn(ledger: OwnTimeLedger, start: number, end: number): number {
  let sum = 0;
  for (const c of Object.values(ledger.characters)) for (const row of c.rows) if (row.at >= start && row.at < end) sum += countedLetters(row);
  return round2(sum);
}

export interface OwnTimeBudget {
  tier: OwnTimeTier | null;
  week: OwnTimeWeek;
  /** This week's allowance plus what last week left (at most one week's allowance). */
  available: number;
  carried: number;
  spent: number;
  remaining: number;
  /** What is left covers one whole per-piece cap (the reservation made before a call). */
  canStart: boolean;
}
export function ownTimeBudget(ledger: OwnTimeLedger, now: number, resetsAt: number | null | undefined, knobs: OwnTimeKnobs = OWN_TIME_KNOBS): OwnTimeBudget {
  const tier = tierOf(ledger.quota, knobs), week = weekOf(now, resetsAt);
  if (!tier) return { tier, week, available: 0, carried: 0, spent: spentIn(ledger, week.start, week.end), remaining: 0, canStart: false };
  const prevStart = week.start - WEEK_MS, prevKey = Object.keys(ledger.weeks).find(key => Math.abs(Number(key.slice(1)) - prevStart) < 3 * 3_600_000);
  const prevAllowance = prevKey ? ledger.weeks[prevKey] : 0;
  const carried = round2(Math.min(tier.perWeek * knobs.carryWeeks, Math.max(0, prevAllowance - spentIn(ledger, prevStart, week.start))));
  const available = round2(tier.perWeek + carried), spent = spentIn(ledger, week.start, week.end), remaining = round2(available - spent);
  return { tier, week, available, carried, spent, remaining, canStart: remaining >= tier.perPiece };
}

/** Remembers this week's allowance while the quota is on (next week's carry reads it). Keeps the last few weeks. */
export function noteWeek(ledger: OwnTimeLedger, now: number, resetsAt: number | null | undefined, knobs: OwnTimeKnobs = OWN_TIME_KNOBS): boolean {
  const tier = tierOf(ledger.quota, knobs);
  if (!tier) return false;
  const { key } = weekOf(now, resetsAt);
  if (ledger.weeks[key] === tier.perWeek) return false;
  ledger.weeks = Object.fromEntries([...Object.entries(ledger.weeks).filter(([k]) => k !== key), [key, tier.perWeek] as const]
    .sort((a, b) => Number(a[0].slice(1)) - Number(b[0].slice(1))).slice(-4));
  return true;
}

function readUsage(raw: unknown): OwnTimeUsage | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const v = raw as Record<string, unknown>, n = (x: unknown) => finite(x) && x >= 0 && x < 1e9 ? x : null;
  return { inputTokens: n(v.inputTokens), outputTokens: n(v.outputTokens), cacheWriteTokens: n(v.cacheWriteTokens), cacheReadTokens: n(v.cacheReadTokens),
    costUsd: finite(v.costUsd) && v.costUsd >= 0 && v.costUsd < 10_000 ? v.costUsd : null };
}
function readRow(raw: unknown): OwnTimeRow | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const v = raw as Record<string, unknown>;
  if (typeof v.id !== 'string' || !v.id || v.id.length > 80 || !finite(v.at) || !has(OWN_TIME_KINDS, v.kind) || !has(OWN_TIME_STATUSES, v.status)) return null;
  if (v.by !== 'her' && v.by !== 'you') return null;
  const usage = readUsage(v.usage);
  return {
    id: v.id, at: v.at, ...(finite(v.endAt) ? { endAt: v.endAt } : {}), kind: v.kind, name: typeof v.name === 'string' ? v.name.slice(0, 200) : '', by: v.by,
    ...(v.special === true ? { special: true as const } : {}), status: v.status, ...(has(OWN_TIME_UNFINISHED, v.why) ? { why: v.why } : {}),
    ...(has(OWN_TIME_DISPOSITIONS, v.disposition) ? { disposition: v.disposition } : {}), ...(usage ? { usage } : {}),
    letters: finite(v.letters) && v.letters >= 0 ? round2(Math.min(v.letters, 10_000)) : 0, ...(v.estimated === true ? { estimated: true as const } : {}),
    ...(finite(v.reserved) && v.reserved >= 0 ? { reserved: Math.min(v.reserved, 10_000) } : {}), ...(v.withdrawn === true ? { withdrawn: true as const } : {}),
  };
}

/**
 * A ledger read back from disk, anything odd dropped. `repaired` names the pieces that were still "doing" (the app stopped while she
 * wrote): they become "unfinished" (why 'interrupted') and count their reservation, since what they really cost is not known.
 */
export function readOwnTimeLedger(raw: unknown, knobs: OwnTimeKnobs = OWN_TIME_KNOBS): { ledger: OwnTimeLedger; repaired: string[] } {
  const ledger = emptyOwnTimeLedger(), repaired: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ledger, repaired };
  const data = raw as Record<string, unknown>;
  if (has(OWN_TIME_QUOTAS, data.quota)) ledger.quota = data.quota;
  ledger.paused = data.paused === true;
  const scope = data.scope as Record<string, unknown> | undefined;
  ledger.scope = { letters: !(scope && typeof scope === 'object' && scope.letters === false) };
  if (data.weeks && typeof data.weeks === 'object') {
    for (const [key, value] of Object.entries(data.weeks as Record<string, unknown>).slice(-8)) if (/^[sc]\d{1,16}$/u.test(key) && finite(value) && value >= 0) ledger.weeks[key] = value;
  }
  const skip = data.lastSkip as Record<string, unknown> | null | undefined;
  if (skip && typeof skip === 'object' && finite(skip.at) && has(OWN_TIME_SKIPS, skip.reason)) ledger.lastSkip = { at: skip.at, reason: skip.reason };
  if (data.characters && typeof data.characters === 'object') {
    for (const [id, value] of Object.entries(data.characters as Record<string, unknown>).slice(0, 64)) {
      if (!value || typeof value !== 'object' || id.length > 200) continue;
      const c = value as Record<string, unknown>;
      const rows = (Array.isArray(c.rows) ? c.rows : []).map(readRow).filter((row): row is OwnTimeRow => !!row).slice(-knobs.rowsKept);
      for (const row of rows) {
        if (row.status !== 'doing') continue;
        row.status = 'unfinished'; row.why = 'interrupted';
        if (!row.usage || lettersOf(row.usage, knobs) === null) { row.letters = row.reserved ?? row.letters; row.estimated = true; }
        delete row.reserved;
        repaired.push(row.id);
      }
      const ids = new Set(rows.map(row => row.id));
      ledger.characters[id] = { rows, nextAt: finite(c.nextAt) ? c.nextAt : null,
        untold: [...new Set((Array.isArray(c.untold) ? c.untold : []).filter((x): x is string => typeof x === 'string' && ids.has(x)))].slice(-10) };
      for (const row of rows) if (repaired.includes(row.id) && !ledger.characters[id].untold.includes(row.id)) ledger.characters[id].untold.push(row.id);
    }
  }
  return { ledger, repaired };
}

// ------------------------------------------------------------------ the control page

export interface OwnTimeRowView {
  id: string; at: number; kind: OwnTimeKind; name: string; by: 'her' | 'you'; special: boolean; status: OwnTimeStatus; why: OwnTimeUnfinished | null;
  disposition: OwnTimeDisposition | null; letters: number; estimated: boolean; withdrawn: boolean;
  /** Tokens and cost, for "想看词元再点开" (null when not known). */
  usage: OwnTimeUsage | null;
  /** The user can take it back into her recycle bin (a file she wrote and the user has not taken back). */
  canWithdraw: boolean;
}
export interface OwnTimeView {
  quota: OwnTimeQuota;
  paused: boolean;
  scope: { letters: boolean };
  tiers: { id: Exclude<OwnTimeQuota, 'off'>; perWeek: number; perPiece: number }[];
  week: { available: number; carried: number; spent: number; remaining: number; resetsAt: number; source: 'subscription' | 'calendar' };
  /** The subscription's share used this week, when known (0..1); her own things stop at `stopAt`. */
  subscription: { used: number; stopAt: number } | null;
  lastSkip: { at: number; reason: OwnTimeSkip } | null;
  /** This character's rows, newest first. */
  rows: OwnTimeRowView[];
}

export function ownTimeView(ledger: OwnTimeLedger, characterId: string | null, now: number, subscription: { used: number; resetsAt: number } | null,
  knobs: OwnTimeKnobs = OWN_TIME_KNOBS): OwnTimeView {
  const budget = ownTimeBudget(ledger, now, subscription?.resetsAt ?? null, knobs);
  const rows = characterId ? ledger.characters[characterId]?.rows ?? [] : [];
  return {
    quota: ledger.quota, paused: ledger.paused, scope: { ...ledger.scope },
    tiers: (['small', 'medium', 'large'] as const).map(id => ({ id, perWeek: knobs.tiers[id].perWeek, perPiece: knobs.tiers[id].perPiece })),
    week: { available: budget.available, carried: budget.carried, spent: budget.spent, remaining: budget.remaining, resetsAt: budget.week.end, source: budget.week.source },
    subscription: subscription ? { used: subscription.used, stopAt: knobs.subscriptionStop } : null,
    lastSkip: ledger.lastSkip ? { ...ledger.lastSkip } : null,
    rows: rows.slice(-50).reverse().map(row => ({ id: row.id, at: row.at, kind: row.kind, name: row.name, by: row.by, special: row.special === true, status: row.status,
      why: row.why ?? null, disposition: row.disposition ?? null, letters: row.letters, estimated: row.estimated === true, withdrawn: row.withdrawn === true,
      usage: row.usage ? { ...row.usage } : null, canWithdraw: !!row.name && row.withdrawn !== true && (row.status === 'done' || row.status === 'unfinished') })),
  };
}

/** The page's requests (they ride the existing restoreHerFolderItem call: the preload may not grow). Control window only. */
export type OwnTimeControlRequest =
  | { ownTime: 'quota'; level: OwnTimeQuota }
  | { ownTime: 'pause'; on: boolean }
  | { ownTime: 'scope'; letters: boolean }
  | { ownTime: 'withdraw'; row: string };
export function readOwnTimeControlRequest(value: unknown): OwnTimeControlRequest | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>, keys = Object.keys(v).length;
  if (keys !== 2) return null;
  if (v.ownTime === 'quota' && has(OWN_TIME_QUOTAS, v.level)) return { ownTime: 'quota', level: v.level };
  if (v.ownTime === 'pause' && typeof v.on === 'boolean') return { ownTime: 'pause', on: v.on };
  if (v.ownTime === 'scope' && typeof v.letters === 'boolean') return { ownTime: 'scope', letters: v.letters };
  if (v.ownTime === 'withdraw' && typeof v.row === 'string' && v.row.length > 0 && v.row.length <= 80) return { ownTime: 'withdraw', row: v.row };
  return null;
}
