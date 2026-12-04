/**
 * The experience journal's 'turn-usage' row (I-246 step 4, electron/brain/turn-usage.ts): one model turn ended, her chat or one small
 * call, and what it cost as the other side reported it: tokens read, written, written to its cache and read from it, and the equivalent
 * cost in US dollars when it said one. `known: false` (stopped, cancelled, failed, a safety stop, nothing reported) carries no numbers:
 * not known is never written as zeros. Numbers and closed words only, never text. Pure.
 */
import { count, finite, has, type JournalTranslate } from '../foundation/journal-fields';

/** Which kind of call the turn was (electron/brain/turn-usage.ts USAGE_CALLS is this list). */
export const TURN_USAGE_CALLS = ['chat', 'small'] as const;
export type TurnUsageCall = (typeof TURN_USAGE_CALLS)[number];
const TOKEN_FIELDS = ['inputTokens', 'outputTokens', 'cacheWriteTokens', 'cacheReadTokens'] as const;

export interface TurnUsageNumbers {
  inputTokens?: number; outputTokens?: number; cacheWriteTokens?: number; cacheReadTokens?: number;
  /** US dollars, rounded to a millionth. */
  costUsd?: number;
}
export type TurnUsageRow = { call: TurnUsageCall; known: boolean } & TurnUsageNumbers;

/** The checked fields, or null when the call word or `known` is missing. A row that is not known keeps no number. */
export function turnUsageFrom(v: Record<string, unknown>): TurnUsageRow | null {
  if (!has(TURN_USAGE_CALLS, v.call) || typeof v.known !== 'boolean') return null;
  if (!v.known) return { call: v.call, known: false };
  const numbers: TurnUsageNumbers = {};
  for (const field of TOKEN_FIELDS) { const n = count(v[field], 100_000_000); if (n !== undefined) numbers[field] = n; }
  if (finite(v.costUsd) && v.costUsd >= 0 && v.costUsd <= 10_000) numbers.costUsd = Math.round(v.costUsd * 1e6) / 1e6;
  return { call: v.call, known: true, ...numbers };
}

/** The fixed reason: her chat or a small call. */
export function turnUsageReason(row: TurnUsageRow): string {
  return row.call === 'chat' ? '她的一轮聊天用了多少（只记数字）' : '一次小调用用了多少（只记数字）';
}

/** "输入 12 · 输出 80 · 写缓存 0 · 读缓存 3000 · 约 0.0123 美元", or "不知道（这一轮没有正常结束，或对方没报）". */
export function turnUsageWords(row: TurnUsageRow, tr: JournalTranslate): string {
  if (!row.known) return tr('不知道（这一轮没有正常结束，或对方没报）');
  const n = (value: number | undefined) => value === undefined ? '-' : String(value);
  const tokens = tr('输入 {0} · 输出 {1} · 写缓存 {2} · 读缓存 {3}', n(row.inputTokens), n(row.outputTokens), n(row.cacheWriteTokens), n(row.cacheReadTokens));
  return row.costUsd === undefined ? tokens : tokens + tr(' · 约 {0} 美元', String(row.costUsd));
}
