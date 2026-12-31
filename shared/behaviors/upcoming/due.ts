// P-001: the user's own time words ("明天下午", "周五", "下周三", "15号", "3点") -> the moment she may ask how it went (the "due" time).
// Pure: no clock of its own (`at` is the time the words were said), local calendar, no I/O.
// "明天 / 后天" before 05:00 are counted as a reminder counts them (shared/foundation/said-day.ts).
//
// The rules (docs/claude/2026-11-05-p001-plans-plan.md section 3): only a day -> 18:00 that day; 上午 -> 12:00; 下午 -> 18:00; 晚上 -> the next
// morning; a clock time -> two hours after it. Words that name no moment ("过阵子", "以后", "改天") give null: nothing is recorded for them.
// The hours are knobs (knobs.ts); the grammar is not, it is just how the words are read.

import { wallTime } from '../../foundation/wall-clock';
import { dayParts, looseDay, partMeaning, nightClock, tomorrowOffset, NIGHT_ENDS } from '../../foundation/said-day';
import { UPCOMING_KNOBS, type UpcomingKnobs } from './knobs';

const CN_DIGIT: Readonly<Record<string, number>> = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
/** 一..九十九 written in Chinese numerals ("十二", "二十", "二十五", "三"); null when it is not one. */
function cnNumber(text: string): number | null {
  if (!text) return null;
  if (text === '十') return 10;
  const ten = text.indexOf('十');
  if (ten === -1) return text.length === 1 && text in CN_DIGIT ? CN_DIGIT[text] : null;
  const tens = ten === 0 ? 1 : CN_DIGIT[text.slice(0, ten)], ones = ten === text.length - 1 ? 0 : CN_DIGIT[text.slice(ten + 1)];
  if (tens === undefined || ones === undefined || text.length - ten > 2 || ten > 1) return null;
  return tens * 10 + ones;
}

/** Fold width, drop spaces, and write the numbers that matter as digits ("三点" -> "3点", "十五号" -> "15号"; "周五" stays). */
function normalize(text: string): string {
  const folded = text.normalize('NFKC').replace(/\s+/gu, '');
  return folded.replace(/(?<![周期拜])([零〇一二两三四五六七八九十]+)(?=[点时号日月:]|天后|周后|个?星期后|个?礼拜后|小时后|分钟后)/gu,
    (match, digits: string) => { const n = cnNumber(digits); return n === null ? match : String(n); });
}

const PAST = /昨|前天|(?:去年|前年)的?(?:\d{1,2}月|今天|这个时候)|上周|上个月|上星期|上礼拜|刚才|上次/u;
const WEEKDAY: Readonly<Record<string, number>> = { 一: 0, 二: 1, 三: 2, 四: 3, 五: 4, 六: 5, 日: 6, 天: 6, 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 7: 6 };
const WD = '[一二三四五六日天1-7]';
const WEEKDAY_SAID = new RegExp(`(?:周|星期|礼拜)${WD}`, 'u');

type Period = 'morning' | 'noon' | 'afternoon' | 'night';
interface Parsed { day: Date | null; period: Period | null; clock: { hour: number; minute: number } | null; relativeMs: number | null }

const startOfDay = (ms: number): Date => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
const addDays = (day: Date, n: number): Date => new Date(day.getFullYear(), day.getMonth(), day.getDate() + n);
const mondayIndex = (day: Date): number => (day.getDay() + 6) % 7;
/** A real calendar day (the 31st of a 30-day month is not one). */
const exists = (year: number, month: number, date: number): Date | null => { const d = new Date(year, month, date); return d.getMonth() === ((month % 12) + 12) % 12 && d.getDate() === date ? d : null; };

/** 明天 / 后天 / 大后天 as days past 明天; null when none of them is said. */
function pastTomorrow(s: string): number | null {
  return /大后天/u.test(s) ? 2 : /后天/u.test(s) ? 1 : /明天|明日|明早|明晚|明儿/u.test(s) ? 0 : null;
}

function parseDay(s: string, today: Date, at: number): Date | null {
  let m: RegExpExecArray | null;
  if (s.includes('元旦')) return new Date(today.getFullYear() + (today.getMonth() === 0 && today.getDate() === 1 ? 0 : 1), 0, 1);
  if ((m = /(\d{1,3})天后/u.exec(s))) return Number(m[1]) >= 1 && Number(m[1]) <= 60 ? addDays(today, Number(m[1])) : null;
  if ((m = /(\d{1,2})(?:个)?(?:周|星期|礼拜)后/u.exec(s))) return Number(m[1]) >= 1 && Number(m[1]) <= 8 ? addDays(today, 7 * Number(m[1])) : null;
  if ((m = new RegExp(`(下下?)(?:个|一个)?(?:周|星期|礼拜)(${WD})`, 'u').exec(s))) return addDays(today, (m[1] === '下下' ? 14 : 7) - mondayIndex(today) + WEEKDAY[m[2]]);
  if ((m = new RegExp(`(?:这|本)(?:个)?(?:周|星期|礼拜)(${WD})`, 'u').exec(s))) {
    const delta = WEEKDAY[m[1]] - mondayIndex(today);
    return delta >= 0 ? addDays(today, delta) : null;
  }
  if ((m = new RegExp(`(?:周|星期|礼拜)(${WD})`, 'u').exec(s))) {
    let delta = WEEKDAY[m[1]] - mondayIndex(today);
    if (delta <= 0) delta += 7;
    return addDays(today, delta);
  }
  if (/今天|今日|今早|今晚|今儿|今夜/u.test(s)) return today;
  if ((m = /(?:下个月|下月)(\d{1,2})[号日]/u.exec(s))) return exists(today.getFullYear(), today.getMonth() + 1, Number(m[1]));
  if ((m = /(\d{1,2})月(\d{1,2})[号日]/u.exec(s))) {
    const month = Number(m[1]) - 1, date = Number(m[2]);
    const thisYear = exists(today.getFullYear(), month, date);
    if (month < 0 || month > 11) return null;
    if (/后年的?\d{1,2}月/u.test(s)) return exists(new Date(at - NIGHT_ENDS * 3_600_000).getFullYear() + 2, month, date);
    if (/明年的?\d{1,2}月/u.test(s)) return exists(today.getFullYear() + 1, month, date); // said in January, "明年3月" is not this March
    if (thisYear && thisYear.getTime() >= today.getTime()) return thisYear;
    return exists(today.getFullYear() + 1, month, date);
  }
  if ((m = /(\d{1,2})[号日](?!线)/u.exec(s))) {
    const date = Number(m[1]);
    for (let k = 0; k <= 12; k++) {
      const found = exists(today.getFullYear(), today.getMonth() + k, date);
      if (found && found.getTime() >= today.getTime()) return found;
    }
  }
  return null;
}

/** The part of the day said before the clock, the nearest one: "下午两点到晚上" is two in the afternoon. */
const PART_BEFORE = new RegExp(dayParts.source + '|明晚|明早', 'gu');
function nightWordBefore(s: string, clockAt: number): string {
  const part = partMeaning([...s.slice(0, clockAt).matchAll(PART_BEFORE)].at(-1)?.[0] ?? '');
  return /^(?:凌晨|半夜|夜里)$/u.test(part) ? part : /^(?:晚上|明晚|晚间)$/u.test(part) ? '晚上' : '';
}

function parseClock(s: string): { hour: number; minute: number; raw: number; at: number } | null {
  const m = /(\d{1,2})[:](\d{2})|(\d{1,2})点(?!点|儿)(半|整|(\d{1,2})分?)?/u.exec(s);
  if (!m) return null;
  const hour = Number(m[1] ?? m[3]);
  const minute = m[1] !== undefined ? Number(m[2]) : m[4] === '半' ? 30 : m[5] !== undefined ? Number(m[5]) : 0;
  if (!Number.isInteger(hour) || hour > 24 || minute > 59) return null;
  return { hour, minute, raw: hour, at: m.index };
}

function parsePeriod(s: string): Period | null {
  if (/上午|早上|早晨|清早|清晨|明早|今早|早间|凌晨|半夜/u.test(s)) return 'morning';
  if (/中午/u.test(s)) return 'noon';
  if (/下午|午后|傍晚/u.test(s)) return 'afternoon';
  if (/晚上|今晚|明晚|夜里|今夜|晚间/u.test(s)) return 'night';
  return null;
}

function parse(said: string, at: number): Parsed | null {
  if (typeof said !== 'string') return null;
  const s = normalize(said);
  if (!s || PAST.test(s)) return null;
  const today = startOfDay(at);
  const c = parseClock(s);
  const words = (c ? s.slice(0, c.at) : s).replace(new RegExp(dayParts.source, 'gu'), partMeaning);
  const further = pastTomorrow(s), period = parsePeriod(words);
  let relativeMs: number | null = null;
  const rel = /(\d{1,3})(小时|分钟)后/u.exec(s);
  if (rel) relativeMs = Number(rel[1]) * (rel[2] === '小时' ? 3_600_000 : 60_000);
  let clock: Parsed['clock'] = null;
  if (c) {
    let hour = c.hour;
    if (period === 'afternoon' || period === 'night') { if (hour < 12) hour += 12; else if (hour === 12 && period === 'night') hour = 24; }
    else if (period === 'noon') { if (hour > 0 && hour < 11) hour += 12; }
    else if (period === null && hour >= 1 && hour <= 6) hour += 12;
    clock = { hour, minute: c.minute };
  }
  // With a weekday or 明天 / 后天, an evening or night clock past midnight is read as the reminder reads it ("明晚一点" is 01:00 of the night after, not 13:00).
  const weekday = WEEKDAY_SAID.test(s);
  const night = c && (further !== null || weekday) ? nightClock(nightWordBefore(s, c.at), c.hour) : null;
  if (night) clock = { hour: night.hour + (night.nextDay ? 24 : 0), minute: c!.minute };
  // The hour only tells the small hours ("明天凌晨两点") from the day's own.
  const hourSaid = !night && /凌晨|半夜/u.test(s) ? c?.hour ?? 0 : clock?.hour ?? 12;
  const day = further === null ? parseDay(s, today, at) : addDays(today, further + tomorrowOffset(at, hourSaid));
  // An explicit but impossible month/day must not fall back to the next clock or period.
  if (!day && /(?:\d{1,2}月|下个?月)\d{1,2}[号日](?!线|楼|房|车)/u.test(words)) return null;
  if (c) {
    const prefix = s.slice(0, c.at);
    // A recognised date owns only its span. Do not let a second weekday win by accident.
    const residue = prefix.replace(/(?:(?:下下?|这|本)(?:个|一个)?)?(?:周|星期|礼拜)[一二三四五六日天1-7]|元旦|(?:(?:明年|后年)的?)?(?:下个?月|\d{1,2}月)?\d{1,2}[号日]|\d{1,3}(?:天|个?(?:周|星期|礼拜))后/u, '');
    if (looseDay(residue)) return null;
  }
  if (!day && !period && !c && relativeMs === null) return null;
  return { day, period, clock, relativeMs };
}

/**
 * When she may start asking about a plan the user described with `said`, said at `at`. null: the words do not name a moment.
 * Local calendar days; "weeks" start on Monday; a bare weekday is the next one (never today).
 */
export function resolveDue(said: string, at: number, knobs: UpcomingKnobs = UPCOMING_KNOBS): number | null {
  const parsed = parse(said, at);
  if (!parsed || !Number.isFinite(at)) return null;
  const { day, period, clock, relativeMs } = parsed;
  const today = startOfDay(at);
  const base = day ?? today;
  const at0 = (d: Date, hour: number, minute = 0) => wallTime(d.getFullYear(), d.getMonth(), d.getDate(), hour, minute, at);
  if (clock) {
    let moment = at0(base, clock.hour, clock.minute);
    if (!day && moment <= at) moment = at0(addDays(base, 1), clock.hour, clock.minute);
    return moment + knobs.due.clockDelayMinutes * 60_000;
  }
  if (relativeMs !== null && !day && !period) return at + relativeMs + knobs.due.clockDelayMinutes * 60_000;
  if (period) {
    if (period === 'night') return at0(addDays(base, 1), knobs.due.nightNextMorningHour);
    const hour = period === 'morning' ? knobs.due.morningHour : period === 'noon' ? knobs.due.noonHour : knobs.due.afternoonHour;
    let moment = at0(base, hour);
    if (!day && moment <= at) moment = at0(addDays(base, 1), hour);
    return moment;
  }
  return day ? at0(day, knobs.due.dayOnlyHour) : null;
}

/**
 * Whether a piece of the user's own text names a day or a clock time (a bare "晚上" does not count: "晚上好" is a greeting).
 * Used to let a very short marked chat segment still get a note, so that the plan in it can be noticed.
 */
export function hasTimeWord(text: string, at = 0): boolean {
  const parsed = parse(text, at);
  return !!parsed && (parsed.day !== null || parsed.clock !== null || parsed.relativeMs !== null);
}
