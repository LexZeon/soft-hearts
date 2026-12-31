// I-287 step 0: the real-call counter of the her-day tools. Every real model call is written down (in .local/her-day, git-ignored) before
// it is made, under the name of the batch it belongs to; a call that would pass that batch's limit is not made. A batch is one piece of
// work with its own ceiling, given on the command line (lib/batch.ts), so the next piece of work starts from zero without anyone editing
// a file. A 429, a quota or a login failure stops the run and is never retried.
//
// The rule of the ledger (third round): whoever is told "yes" has been written down; better one count too many than one too few; a ledger
// that cannot be read is never an empty ledger.
//
// How: no lock. The counts live in an append-only file of lines (ledger.calls.jsonl). `reserve` appends ONE line (batch, kind, a unique
// id, the limits it was given), reads the whole file, and finds its own line: it is let through when its place among the lines of that
// batch and kind, counted after what the old ledger.json already held, is within the batch's limit. Nothing is ever deleted or rewritten,
// so there is no lock to go stale, no leftover to clear, no half-renamed temporary file. Two processes that append at once both land
// whole at the end of the file (a write to a file opened for appending is one WriteFile at the end of the file: libuv's fs__open gives an
// O_APPEND file FILE_APPEND_DATA and not FILE_WRITE_DATA, so Windows places each write at the end itself; tests/her-day-ledger-append
// proves it with real processes), and each of them then sees the same order, so the same places are let through and the rest are not.
// The old ledger.json (before this file existed) is still read, strictly, as the base of the batches it holds, and is never written again.
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, writeSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

export type CallKind = 'small' | 'chat';
export interface BatchLimits { small: number; chat: number }
export interface Batch { name: string; limits: BatchLimits }
export interface BatchRecord { limits: BatchLimits; small: number; chat: number; runs: string[] }
export interface LedgerData { batches: Record<string, BatchRecord> }

/** The numbers an older ledger file (before batches) held, kept as one batch of history so nothing is lost. */
export const LEGACY_BATCH = 'before-batches';
const FILE = path.resolve(import.meta.dirname, '..', '..', '..', '.local', 'her-day', 'ledger.json');
/** The append-only file that sits next to the old ledger.json: ledger.json -> ledger.calls.jsonl. */
export const callsFileOf = (file: string): string => path.join(path.dirname(file), `${path.basename(file, '.json')}.calls.jsonl`);

export class BatchLimitMismatch extends Error {
  constructor(name: string, had: BatchLimits, got: BatchLimits) {
    super(`批次 ${name} 已经定过上限（小模型 ${had.small}、聊天模型 ${had.chat}），这次给的是（${got.small}、${got.chat}）。上限不能中途改大；要多调就起一个新批次名。`);
  }
}

const pause = (ms: number): void => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;
const KINDS: readonly CallKind[] = ['small', 'chat'];

/** The old ledger.json, read strictly. Only a file that is not there is empty; one that is there and not in the shape this file always had stops the run. */
function readOldLedger(file: string): Map<string, BatchRecord> {
  const broken = (why: string) => new Error(`账本 ${file} ${why}；没有把它当成空账本（那会把调用上限清零）。请先看一眼这个文件。`);
  let text: string;
  try { text = readFileSync(file, 'utf8'); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return new Map();
    throw new Error(`账本 ${file} 读不了（${(error as Error).message}）；没有把它当成空账本。`);
  }
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw broken('不是合法的 JSON（可能写到一半断了）'); }
  if (!isObject(raw)) throw broken('不是一个对象');
  const out = new Map<string, BatchRecord>();
  const runsOf = (value: unknown): string[] => {
    if (value === undefined) return [];
    if (!Array.isArray(value)) throw broken('里的 runs 不是列表');
    return value.map(String);
  };
  if (raw.batches !== undefined) {
    if (!isObject(raw.batches)) throw broken('里的 batches 不是对象');
    for (const [name, value] of Object.entries(raw.batches)) {
      if (!isObject(value) || !isObject(value.limits)) throw broken(`里批次 ${name} 的样子不对（要有 limits 和次数）`);
      const { small: limitSmall, chat: limitChat } = value.limits;
      if (!isCount(limitSmall) || !isCount(limitChat) || !isCount(value.small) || !isCount(value.chat)) throw broken(`里批次 ${name} 的上限或次数不是 0 或正整数`);
      out.set(name, { limits: { small: limitSmall, chat: limitChat }, small: value.small, chat: value.chat, runs: runsOf(value.runs) });
    }
  } else if (raw.small !== undefined || raw.chat !== undefined) { // the file from before batches: one batch of history, closed at what it used
    if ((raw.small !== undefined && !isCount(raw.small)) || (raw.chat !== undefined && !isCount(raw.chat))) throw broken('里的 small 或 chat 不是 0 或正整数');
    const small = raw.small === undefined ? 0 : raw.small as number, chat = raw.chat === undefined ? 0 : raw.chat as number;
    out.set(LEGACY_BATCH, { limits: { small, chat }, small, chat, runs: runsOf(raw.runs) });
  } else throw broken('里没有 batches，也不是更早那种只有 small 和 chat 的样子');
  return out;
}

interface CallLine { b: string; k: CallKind; id: string; l: [number, number]; t: string; run: string }

/** The lines of the append-only file, in order. A line that cannot be read stops everything (after a short wait: a writer may be in the middle of its one write). */
function readCallLines(file: string): CallLine[] {
  for (let attempt = 0; ; attempt++) {
    let text = '';
    try { text = readFileSync(file, 'utf8'); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error(`账本 ${file} 读不了（${(error as Error).message}）；没有把它当成空账本。`); }
    const lines: CallLine[] = [];
    let bad: number | null = null;
    text.split('\n').forEach((raw, index) => {
      if (!raw.trim() || bad !== null) return;
      try {
        const row = JSON.parse(raw) as unknown;
        if (!isObject(row) || typeof row.b !== 'string' || !row.b || !KINDS.includes(row.k as CallKind) || typeof row.id !== 'string' || !row.id || !Array.isArray(row.l) || row.l.length !== 2 || !isCount(row.l[0]) || !isCount(row.l[1])) throw new Error('shape');
        lines.push({ b: row.b, k: row.k as CallKind, id: row.id, l: [row.l[0], row.l[1]], t: String(row.t ?? ''), run: String(row.run ?? '') });
      } catch { bad = index + 1; }
    });
    if (bad === null) return lines;
    if (attempt >= 10) throw new Error(`账本 ${file} 的第 ${bad} 行读不了（可能是一个进程写到一半断了）；没有把它当成 0 次，也没有调用模型。请看一眼这一行，确认没问题后删掉它。`);
    pause(20);
  }
}

interface Walk { limits: BatchLimits; base: BatchRecord | null; used: Record<CallKind, number>; granted: Record<CallKind, number>; runs: string[] }
/** Every line in file order, decided the one way everybody decides it: a line with other limits than the batch has is not counted; a counted line is let through when base + its place is within the limit. */
function walk(old: Map<string, BatchRecord>, lines: readonly CallLine[], decide?: (line: CallLine, outcome: 'granted' | 'over' | 'mismatch', had: BatchLimits) => void): Map<string, Walk> {
  const batches = new Map<string, Walk>();
  for (const line of lines) {
    const asked: BatchLimits = { small: line.l[0], chat: line.l[1] };
    let state = batches.get(line.b);
    if (!state) {
      const base = old.get(line.b) ?? null;
      state = { limits: base ? { ...base.limits } : asked, base, used: { small: 0, chat: 0 }, granted: { small: 0, chat: 0 }, runs: [] };
      batches.set(line.b, state);
    }
    if (state.limits.small !== asked.small || state.limits.chat !== asked.chat) { decide?.(line, 'mismatch', state.limits); continue; }
    state.used[line.k]++;
    const place = (state.base?.[line.k] ?? 0) + state.used[line.k];
    if (place <= state.limits[line.k]) { state.granted[line.k]++; state.runs.push(`${line.t} ${line.k} ${line.run}`); decide?.(line, 'granted', state.limits); } else decide?.(line, 'over', state.limits);
  }
  return batches;
}

/** The whole ledger as one picture: the old ledger.json plus every call that was let through since. Stops when either file cannot be read. */
export function readLedger(file: string = FILE): LedgerData {
  const old = readOldLedger(file);
  const walked = walk(old, readCallLines(callsFileOf(file)));
  const out: LedgerData = { batches: {} };
  for (const [name, record] of old) out.batches[name] = { ...record, limits: { ...record.limits }, runs: [...record.runs] };
  for (const [name, state] of walked) {
    const base = state.base;
    out.batches[name] = { limits: { ...state.limits }, small: (base?.small ?? 0) + state.granted.small, chat: (base?.chat ?? 0) + state.granted.chat, runs: [...(base?.runs ?? []), ...state.runs] };
  }
  return out;
}

/** Counts one planned call in the batch; false (and the call is not to be made) when it would pass the batch's limit. Throws when the batch already has other limits, or when the ledger cannot be read. */
export function reserve(kind: CallKind, label: string, batch: Batch, file: string = FILE): boolean {
  const old = readOldLedger(file); // read first: a broken ledger.json stops here, before anything is written
  const calls = callsFileOf(file);
  readCallLines(calls); // and so does a broken line of the new file
  mkdirSync(path.dirname(file), { recursive: true });
  const line: CallLine = { b: batch.name, k: kind, id: randomUUID(), l: [batch.limits.small, batch.limits.chat], t: new Date().toISOString(), run: label };
  // One write, to a file opened for appending, whole line with a newline on each side (a stray half line left by a dead process then
  // cannot swallow this one); flushed to disk before anyone is told yes.
  const buffer = Buffer.from(`\n${JSON.stringify(line)}\n`, 'utf8');
  const fd = openSync(calls, 'a');
  try {
    if (writeSync(fd, buffer) !== buffer.length) throw new Error(`账本 ${calls} 没有写完整；这次没有调用模型。请看一眼这个文件的最后一行。`);
    fsyncSync(fd);
  } finally { closeSync(fd); }
  const mine: { outcome: 'granted' | 'over' | 'mismatch' | null; had: BatchLimits } = { outcome: null, had: batch.limits };
  walk(old, readCallLines(calls), (seen, result, limits) => { if (seen.id === line.id) { mine.outcome = result; mine.had = limits; } });
  if (mine.outcome === null) throw new Error(`账本 ${calls} 里找不到刚写的这一行；这次没有调用模型。`);
  if (mine.outcome === 'mismatch') throw new BatchLimitMismatch(batch.name, mine.had, batch.limits);
  return mine.outcome === 'granted';
}

/** The failures that stop everything: quota, rate limit, overload, not logged in. */
export const isFatalCallError = (error: unknown): boolean =>
  /429|rate limit|usage limit|limit reached|额度|繁忙|overloaded|529|未登录|log ?in|credential|登录/iu.test(String(error instanceof Error ? error.message : error));
