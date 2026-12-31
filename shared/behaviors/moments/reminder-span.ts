// Lengths of time in a reminder ("1.5小时后", "in 2 hours and 30 minutes"), read whole or not at all: a part read as the whole rings at
// the wrong time (docs/claude/2026-12-26-reminders.md). Pure. Each rule reads a stretch of text one way (tests/slow-patterns.test.ts).

const ZH_DIGITS: Readonly<Record<string, number>> = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

/** "8", "十", "十二", "二十五", "两", "1.5", "一点五" → number; NaN otherwise. */
export function zhNumber(raw: string): number {
  const text = raw.trim();
  if (/^\d{1,3}(?:\.\d{1,2})?$/u.test(text)) return Number(text);
  if (text.endsWith('点五')) return zhNumber(text.slice(0, -2)) + 0.5;
  if (!text || !/^[零〇一二两三四五六七八九十]+$/u.test(text)) return NaN;
  const ten = text.indexOf('十');
  if (ten < 0) return text.length === 1 ? ZH_DIGITS[text] : NaN;
  const before = text.slice(0, ten), after = text.slice(ten + 1);
  const tens = before ? ZH_DIGITS[before] : 1, ones = after ? ZH_DIGITS[after] : 0;
  return before.length > 1 || after.length > 1 || tens === undefined || ones === undefined ? NaN : tens * 10 + ones;
}

const CN = '[零〇一二两三四五六七八九十]';
/** A number that does not begin inside another one ("1.5" is not read from its "5"; "十点二十分" not from after the 点). */
export const ZH_NUMD = `(?<![\\d.]|${CN}|[\\d零〇一二两三四五六七八九十]点)(\\d{1,3}(?:\\.\\d{1,2})?|${CN}{1,3}(?:点五)?)`;
/** 1 number, 2 半 before the unit, 3 unit, 4 半 after an hour, 5 the minutes after an hour. */
export const ZH_SPAN = new RegExp(`(?:再?过)?${ZH_NUMD}\\s*(?:个)?\\s*(半)?\\s*(分钟|分|小时|钟头|刻钟)(?:(半))?(?:(?<=小时|钟头|半)\\s*(?:零|又|加)?\\s*(\\d{1,3}|${CN}{1,3})\\s*(?:分钟|分))?\\s*(?:后|之后|以后)?`, 'u');
export const ZH_HALF_HOUR = /(?:(?<![超经不路通])再?过)?半\s*(?:个)?\s*(?:小时|钟头)\s*(?:后|之后|以后)?/u;
const ZH_HALF_AFTER_NUMBER = /[0-9零〇一二两三四五六七八九十]\s*(?:个)?\s*半\s*(?:个)?\s*(?:小时|钟头)/u;
/** More of the length the rule did not take: "1小时30秒", "1天2小时". */
const ZH_MORE = /^\s*(?:零|又|加)?\s*(?:\d{1,3}|[零〇一二两三四五六七八九十]{1,3}|半)\s*(?:个)?\s*(?:秒|分钟|小时|钟头|刻钟|天)/u;
const ZH_BIGGER = /(?:天|星期|周|个月)\s*(?:零|又|加)?\s*(?:再?过)?$/u;
const AFTER = /后|之后|以后|^再?过|过[\d零〇一二两三四五六七八九十]/u;

/** Seconds, only as a time from now ("30 秒后", "再过90秒", "1分30秒后"): with neither 后 nor 过 they are how long to do something ("憋气 30 秒"). */
const SECONDS = `(?:${ZH_NUMD}\\s*(?:分钟|分)\\s*(?:零|又|加)?\\s*)?(?:${ZH_NUMD}\\s*(?:秒钟|秒)|半\\s*分钟)`;
export const ZH_SECONDS = new RegExp(`(?:(?<![超经不路通])再?过\\s*${SECONDS}(?:\\s*(?:后|之后|以后))?|${SECONDS}\\s*(?:后|之后|以后))`, 'u');
function zhSeconds(text: string): number | 'unread' | null {
  const m = ZH_SECONDS.exec(text);
  if (!m) return null;
  const before = text.slice(0, m.index);
  if (ZH_BIGGER.test(before) || /(?:小时|钟头)\s*(?:零|又|加)?\s*(?:再?过)?$/u.test(before)) return 'unread';
  const minutes = m[1] ?? m[3], seconds = m[2] ?? m[4];
  const total = (minutes ? zhNumber(minutes) * 60 : 0) + (seconds ? zhNumber(seconds) : 30);
  return Number.isFinite(total) && total > 0 ? total / 60 : null;
}

/** Minutes from now, 'unread' when a length is said but cannot be read whole, null when none is said. */
export function zhSpan(text: string): number | 'unread' | null {
  if (ZH_HALF_HOUR.test(text) && !ZH_HALF_AFTER_NUMBER.test(text)) return 30;
  const sec = ZH_SECONDS.exec(text), m = ZH_SPAN.exec(text);
  if (!m || sec && (sec[1] ?? sec[3]) !== undefined) return zhSeconds(text);
  const end = m.index + m[0].length, rest = text.slice(end);
  if (ZH_MORE.test(rest)) return AFTER.test(m[0] + rest) ? 'unread' : null;
  if (!AFTER.test(m[0])) return zhSeconds(text);
  if (ZH_BIGGER.test(text.slice(0, m.index))) return 'unread';
  const n = zhNumber(m[1]);
  if (!Number.isFinite(n) || n <= 0) return null;
  const hours = m[3] === '小时' || m[3] === '钟头', half = m[2] || m[4] ? 0.5 : 0, more = m[5] ? zhNumber(m[5]) : 0;
  const total = hours ? (n + half) * 60 + more : m[3] === '刻钟' ? n * 15 : n + half;
  return Number.isFinite(total) ? total : 'unread';
}

const EN_UNIT = '(?:minutes?|mins?|hours?|hrs?)';
/** "one minute" to "ten seconds": the amounts people say as words. */
const EN_ONE_TO_TEN = 'one|two|three|four|five|six|seven|eight|nine|ten';
export const EN_AMOUNT = `(?:an?|${EN_ONE_TO_TEN}|\\d{1,3})`;
/** 1 number, 2 "and a half" before the unit, 3 unit, 4 "and a half" after it, 5 the minutes after hours. */
export const EN_SPAN = new RegExp(`\\bin (?:half an hour\\b|(an?|${EN_ONE_TO_TEN}|\\d{1,3}(?:\\.\\d{1,2})?)( and a half)? (${EN_UNIT})\\b( and a half\\b)?(?:,? (?:and )?(${EN_ONE_TO_TEN}|\\d{1,3}) ?(?:minutes?|mins?)\\b)?)`, 'u');
const EN_MORE_WORD = new RegExp(`^,?\\s*(?:and )?(?:a )?(?:quarter|half)\\b|^,?\\s*(?:and )?(?:${EN_ONE_TO_TEN}|\\d{1,3}) ?(?:seconds?|secs?|days?)\\b|^,?\\s*and (?:\\d|(?:${EN_ONE_TO_TEN})\\b)`, 'u');

export const EN_SECONDS = new RegExp(`\\bin (?:half a minute\\b|(${EN_ONE_TO_TEN}|\\d{1,3}) ?(?:seconds?|secs?)\\b)`, 'u');

/** As zhSpan, of a lower-case line. */
export function enSpan(lower: string): number | 'unread' | null {
  const m = EN_SPAN.exec(lower);
  if (!m) {
    const s = EN_SECONDS.exec(lower);
    if (!s) return null;
    if (EN_MORE_WORD.test(lower.slice(s.index + s[0].length))) return 'unread';
    return s[1] ? (enNumber(s[1]) > 0 ? enNumber(s[1]) / 60 : null) : 0.5;
  }
  if (EN_MORE_WORD.test(lower.slice(m.index + m[0].length))) return 'unread';
  if (!m[1]) return 30;
  const n = enNumber(m[1]) + (m[2] || m[4] ? 0.5 : 0);
  return n * (m[3].startsWith('h') ? 60 : 1) + (m[5] ? enNumber(m[5]) : 0);
}

/** "提前十分钟提醒我" / "remind me 10 minutes early": how long before the time said; `minutes` null: asked for, but the amount cannot be read. */
export interface Lead { readonly start: number; readonly end: number; readonly minutes: number | null }

const ZH_AMOUNT = `${ZH_NUMD}\\s*(?:个)?\\s*(半)?\\s*(分钟|分|小时|钟头|刻钟)(半)?`;
/** 提前十分钟 / 提前半小时 / 开会前十分钟 / 十分钟前. */
const ZH_LEADS = [new RegExp(`(?:提前|提早|(?<![今明昨每清傍一])早|(?<![提目之以从])前)\\s*(?:${ZH_AMOUNT}|半\\s*(?:个)?\\s*(?:小时|钟头))`, 'u'), new RegExp(`${ZH_AMOUNT}\\s*(?:之|以)?前`, 'u')];
const ZH_VAGUE_LEAD = /(?:提前|提早)\s*(?:一会儿?|一点儿?|点儿|一些|几分钟|几个?小时|一阵子?)?\s*(?:就|再|来|的时候)?\s*$/u;
const EN_EARLY = '(?:early|earlier|before(?:hand)?|in advance|ahead(?: of time)?)';
const EN_LEAD = new RegExp(`\\b(half an|an?|one|two|three|five|ten|fifteen|twenty|thirty|\\d{1,3}) ?(minutes?|mins?|hours?|hrs?) ${EN_EARLY}\\b`, 'iu');
const EN_VAGUE_LEAD = new RegExp(`\\ba (?:bit|little|few minutes?|while) ${EN_EARLY}\\b`, 'iu');
const EN_WORDS: Readonly<Record<string, number>> = { 'half an': 0.5, a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30 };
const enNumber = (raw: string): number => EN_WORDS[raw] ?? Number(raw);

/** Said before the calling ("提前十分钟提醒我"), or right behind it with nothing else after: further on it is part of what to do ("提醒我提前十分钟出门"). */
export function zhLead(text: string, trigger: { readonly start: number; readonly end: number }): Lead | null {
  for (const rule of ZH_LEADS) {
    const m = rule.exec(text);
    if (!m) continue;
    const start = m.index, end = start + m[0].length;
    const behind = start >= trigger.end && /^\s*(?:就|再|先)?\s*$/u.test(text.slice(trigger.end, start)) && /^\s*(?:就行|就好)?[吧啊呀哦喔呗]*(?:$|[，,。.！!？?~～；;])/u.test(text.slice(end));
    if (end > trigger.start && !behind) continue;
    const half = m[2] || m[4] ? 0.5 : 0, n = m[1] ? zhNumber(m[1]) : NaN, unit = m[3];
    const minutes = !m[1] ? 30 : unit === '小时' || unit === '钟头' ? (n + half) * 60 : unit === '刻钟' ? n * 15 : n + half;
    return { start, end, minutes: Number.isFinite(minutes) && minutes > 0 ? minutes : null };
  }
  const vague = ZH_VAGUE_LEAD.exec(text.slice(0, trigger.start));
  return vague ? { start: vague.index, end: vague.index + vague[0].length, minutes: null } : null;
}

export function enLead(text: string, trigger: { readonly start: number; readonly end: number }): Lead | null {
  const at = EN_LEAD.exec(text), m = at ?? EN_VAGUE_LEAD.exec(text);
  if (!m) return null;
  const start = m.index, end = start + m[0].length;
  if (end > trigger.start && !(start >= trigger.end && !text.slice(trigger.end, start).trim())) return null;
  if (!at) return { start, end, minutes: null };
  const n = EN_WORDS[m[1].toLowerCase()] ?? Number(m[1]);
  return { start, end, minutes: n * (/^h/iu.test(m[2]) ? 60 : 1) };
}
