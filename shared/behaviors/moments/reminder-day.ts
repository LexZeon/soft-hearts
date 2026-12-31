// Which calendar day a new reminder is for, around midnight and by weekday or date (reminder-parse.ts asks here). Pure.
// docs/claude/2026-12-25-night-newyear.md.
//   - "晚上十二点" / "今晚一点" are the midnight and the small hours that END that evening, not noon and 13:00.
//   - Said after midnight and before sleeping, "明天八点" is the morning about to come (said-when.ts reads cancels the same way).
//   - A weekday or a date ("下周三", "1月1号", "元旦", "三天后", "on Monday") is that day; before this it was not read and the clock alone set today.

import { dayParts, NIGHT_ENDS, nightClock, tomorrowOffset } from '../../foundation/said-day';

export interface NamedDay {
  /** Days from today (NaN: there is no such day, "2月30号"). */
  readonly days: number;
  /** A bare weekday: a time of today that has gone means the same day next week. */
  readonly weekly: boolean;
  /** A single upcoming Monday–Friday clock, not a repeating alarm. */
  readonly workday?: true;
  /** The words, in the message. */
  readonly start: number;
  readonly end: number;
}

export { nightClock, tomorrowOffset };

/** The night after today's evening; before dawn, "今晚一点" still ahead is the one in a moment. */
export function nightOffset(now: number, offset: number, hour: number, minute: number): number {
  const today = new Date(now);
  const soon = offset === 0 && today.getHours() < NIGHT_ENDS && (hour - today.getHours()) * 60 + minute - today.getMinutes() > 0;
  return soon ? 0 : offset + 1;
}

/** Calendar days from today to a month and date (month 0-based, may run past 11). NaN when that month has no such date. */
function daysTo(now: number, year: number, month: number, date: number): number {
  const today = new Date(now), on = new Date(year, month, date);
  if (on.getDate() !== date) return Number.NaN;
  return Math.round((Date.UTC(on.getFullYear(), on.getMonth(), date) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 86_400_000);
}

function dateDays(now: number, month: number | null, date: number, nextMonth: boolean, nextYear = false): number {
  const today = new Date(now), y = today.getFullYear(), m = today.getMonth();
  if (month !== null) {
    if (month < 1 || month > 12) return Number.NaN;
    if (nextYear) return daysTo(now, new Date(now - NIGHT_ENDS * 3_600_000).getFullYear() + 1, month - 1, date); // still up on New Year's Eve, "明年" is the year that has just begun
    const thisYear = daysTo(now, y, month - 1, date);
    return thisYear >= 0 ? thisYear : daysTo(now, y + 1, month - 1, date);
  }
  if (nextMonth) return daysTo(now, y, m + 1, date);
  const thisMonth = daysTo(now, y, m, date);
  return thisMonth >= 0 ? thisMonth : daysTo(now, y, m + 1, date);
}

const ZH_NUM = '(?:\\d{1,2}|[零〇一二两三四五六七八九十]{1,3})';
const ZH_NAMED = new RegExp(`(?<!(?:每|上)个?月?)(?:(?<workday>(?:每个?)?工作日)|(?<week>每个?|下下?(?:个|一个)?|(?:这|本)个?)?(?:周|星期|礼拜)(?<wd>[一二三四五六日天])`
  + `|(?:(?<nm>下个?月)|(?<nextYear>(?:明年|后年|去年|前年)\\s*(?:的\\s*)?)?(?<month>${ZH_NUM})月)?(?<![\\d零〇一二两三四五六七八九十])(?<date>${ZH_NUM})[号日](?!线|楼|房|车)|(?<newYear>元旦)|过?(?<span>${ZH_NUM})天(?:之后|以后|后)|过(?<past>${ZH_NUM})天)`, 'gu');
const ZH_CLOCK_AHEAD = `${ZH_NUM}\\s*(?:点|[:：])`;
const ZH_DAY_WORD = /今天|今晚|今早|明天|明早|明晚|后天/u;
const ZH_ANY_TIME = new RegExp(`${ZH_CLOCK_AHEAD}|(?:分钟|小时|钟头)(?:之|以)?后`, 'u');

/**
 * The weekday or date that says when to remind, or null. Only where it stands as the time: right before a clock, a part of the day or the
 * asking words ("下周三三点", "元旦提醒我"), or right after them when no other time is said ("提醒我周一交周报"). Elsewhere it is part of what
 * to remind ("买3号电池", "明天提醒我周一交报告").
 */
export function zhNamedDay(text: string, now: number, trigger: RegExp, number: (raw: string) => number): NamedDay | null {
  for (const match of text.matchAll(ZH_NAMED)) {
    const start = match.index ?? 0, end = start + match[0].length, before = text.slice(0, start), after = text.slice(end);
    if (ZH_DAY_WORD.test(before) || ZH_ANY_TIME.test(before)) continue;
    const asTime = new RegExp(`^[\\s，,]*的?\\s*(?:${dayParts.source}|${ZH_CLOCK_AHEAD})`, 'u').test(after)
      || new RegExp(`^(?:的时候)?[\\s，,]*(?:你?记得)?(?:${trigger.source})`, 'u').test(after)
      || (new RegExp(`(?:${trigger.source})\\s*(?:在|到)?$`, 'u').test(before) && !/^的(?!时候)/u.test(after)
        && !ZH_ANY_TIME.test(after) && !ZH_DAY_WORD.test(after));
    if (!asTime) continue;
    const g = match.groups!, today = new Date(now);
    let days: number, weekly = false;
    if (g.workday || g.week?.startsWith('每')) {
      // Only the time slot, never "非工作日", "三个工作日" or a day in the errand.
      const slot = new RegExp(`(?:^|[，,。！!？?]|(?:${trigger.source}))\\s*(?:麻烦你?|请你?|帮我|就在|在|到|于|记得)*\\s*$`, 'u');
      const clock = new RegExp(`^(?:[\\s，,]*的?\\s*)(?:${dayParts.source})?\\s*${ZH_CLOCK_AHEAD}`, 'u');
      if (!slot.test(before) || !clock.test(after)) return { days: Number.NaN, weekly, start, end };
      if (g.workday) return { days: 0, weekly, workday: true, start, end };
    }
    if (g.wd) {
      const weekday = '日一二三四五六'.indexOf(g.wd === '天' ? '日' : g.wd), monday = (today.getDay() + 6) % 7, wanted = (weekday + 6) % 7;
      if (!g.week || g.week.startsWith('每')) { days = (wanted - monday + 7) % 7; weekly = true; }
      else days = (g.week.startsWith('下下') ? 14 : g.week.startsWith('下') ? 7 : 0) + wanted - monday;
    } else if (g.newYear) days = dateDays(now, 1, 1, false);
    else if (g.nextYear && /^(?:去年|前年)/u.test(g.nextYear)) days = Number.NaN;
    else if (g.nextYear?.startsWith('后年')) {
      const month = number(g.month!);
      days = month >= 1 && month <= 12 ? daysTo(now, new Date(now - NIGHT_ENDS * 3_600_000).getFullYear() + 2, month - 1, number(g.date!)) : Number.NaN;
    }
    else if (g.date) days = dateDays(now, g.month ? number(g.month) : null, number(g.date), !!g.nm, !!g.nextYear);
    else days = number(g.span ?? g.past!);
    return { days, weekly, start, end };
  }
  return null;
}

const EN_WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const EN_MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const EN_NAMED = new RegExp(`\\b(?:on\\s+)?(?:(?:(?<week>next|this)\\s+)?(?<wd>${EN_WEEKDAYS.join('|')})`
  + `|(?<month>jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?\\s+(?<date>\\d{1,2})(?:st|nd|rd|th)?)\\b`, 'giu');
const EN_ASK = '(?:remind me|wake me(?: up)?|ping me|call me(?: up| back)?)';

/** The same for English: beside the clock ("at 3pm on Monday", "on Monday at 3") or beside the asking words. */
export function enNamedDay(text: string, now: number): NamedDay | null {
  if (/\b(?:today|tonight|tomorrow)\b|\bin (?:half an hour|an?|one|two|three|four|five|six|seven|eight|nine|ten|\d{1,3}) ?(?:minutes?|mins?|hours?|hrs?)\b/iu.test(text)) return null;
  for (const match of text.matchAll(EN_NAMED)) {
    const start = match.index ?? 0, end = start + match[0].length, before = text.slice(0, start), after = text.slice(end);
    const asTime = !/^['’]s\b/u.test(after) && (
      new RegExp(`\\b${EN_ASK}\\s*$|\\bat \\d{1,2}(?::\\d{2})?\\s*(?:am|pm|a\\.m\\.|p\\.m\\.)?(?:\\s+(?:in the|at) (?:morning|afternoon|evening|night))?\\s*$`, 'iu').test(before)
      || new RegExp(`^\\s*,?\\s*(?:(?:in the\\s+)?(?:morning|afternoon|evening|night),?\\s+)?(?:at \\d|${EN_ASK}\\b)`, 'iu').test(after));
    if (!asTime) continue;
    const g = match.groups!, today = new Date(now);
    let days: number, weekly = false;
    if (g.wd) {
      const monday = (today.getDay() + 6) % 7, wanted = (EN_WEEKDAYS.indexOf(g.wd.toLowerCase()) + 6) % 7;
      if (g.week?.toLowerCase() === 'next') days = 7 + wanted - monday;
      else { days = (wanted - monday + 7) % 7; weekly = true; }
    } else days = dateDays(now, EN_MONTHS.indexOf(g.month!.slice(0, 3).toLowerCase()) + 1, Number(g.date), false);
    return { days, weekly, start, end };
  }
  return null;
}
