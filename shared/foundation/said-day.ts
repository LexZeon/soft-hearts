// Which calendar day "明天" means when it is said after midnight and before sleeping. One rule for the reminders
// (shared/behaviors/moments/reminder-day.ts) and the plans she remembers (shared/behaviors/upcoming/due.ts). Pure.

/** Before this hour the user's day has not ended yet. */
export const NIGHT_ENDS = 5;

/** Days to add for a "tomorrow" said at `now`, to a time of this hour ("明天八点" at 00:30 is the morning about to come; "明天凌晨两点" is not). */
export const tomorrowOffset = (now: number, hour: number): number => new Date(now).getHours() < NIGHT_ENDS && hour >= NIGHT_ENDS ? 0 : 1;

/** A clock said with a part of the day that runs past midnight; null when the ordinary morning / afternoon rule applies. */
export function nightClock(period: string, hour: number): { hour: number; nextDay: boolean } | null {
  if (hour === 24) return { hour: 0, nextDay: true };
  if (!/^(?:晚上|夜里|半夜|凌晨)$/u.test(period)) return null;
  const evening = period === '晚上' || period === '夜里';
  if (hour === 12 || (hour === 0 && evening)) return { hour: 0, nextDay: period !== '凌晨' };
  return evening && hour >= 1 && hour < NIGHT_ENDS ? { hour, nextDay: true } : null;
}

// One spelling table for the clock reader and the code looking for a day just before it.
// Longest first: 大半夜 must not leave a stray 大 in the reminder.
const PART_WORDS: Readonly<Record<string, string>> = {
  大清早: '早上', 大半夜: '半夜', 后半夜: '半夜', 深夜: '夜里', 夜晚: '夜里', 夜间: '夜里', 午后: '下午',
  凌晨: '凌晨', 半夜: '半夜', 早上: '早上', 早晨: '早晨', 清早: '清早', 清晨: '早上', 早间: '早上',
  上午: '上午', 中午: '中午', 下午: '下午', 傍晚: '傍晚', 晚上: '晚上', 夜里: '夜里', 晚间: '晚上',
};
export const dayParts = new RegExp('(' + Object.keys(PART_WORDS).join('|') + ')', 'u');
export const partMeaning = (part: string): string => PART_WORDS[part] ?? part;

/** "今日八点", "明儿早上八点": the same length as 今天 and 明天, so every offset stays. Only right before a clock or a part of the day ("明日方舟" is a name). */
export const plainDays = (text: string): string =>
  text.replace(new RegExp(`([今明])[日儿](?=\\s*(?:${dayParts.source}|[\\d零〇一二两三四五六七八九十]{1,3}\\s*(?:点|[:：])))`, 'gu'), '$1天');

// Feasts people name without 节 behind them. A closed list of the calendar's own names, never of ways to say something.
const FEASTS = /(?:中秋|端午|清明|国庆|圣诞|元宵|重阳|冬至|腊八|平安夜|跨年夜?|年三十|大年初[一二三四五六七])$/u;

/** A day beside a clock that the reader could not place ("周末上午十点") is not permission to drop that day: ask which one.
 * Only a word of the calendar asks. Any other word before the clock is the errand, the person or politeness
 * ("提醒我和妈妈八点视频", "提醒我一下八点吃药"): half of the ordinary lines were asked back when an unknown word was enough
 * (2026-12-28). The reader takes the day it recognised out before calling here. */
export function looseDay(prefix: string): boolean {
  const clauses = prefix.split(/[。!！?？;；]/u).at(-1)!.split(/[，,]/u);
  const part = clauses.at(-1)!.replace(/\s+/gu, '')
    .replace(new RegExp(dayParts.source, 'gu'), '')
    .replace(/(?:今天|今晚|今早|明天|明早|明晚|大后天|后天|每天|每日|每晚|每早)/gu, '')
    .replace(/(?:的时候|那会儿|左右|之前|以后|的|在|到|前|后)$/u, '');
  // In 周末，早上八点 the comma separates the day from the clock. Do not read a prior errand as a day.
  if (!part) return clauses.length > 1 && looseDay(clauses.at(-2)!);
  if (/(?:周末|星期[末天一二三四五六日]|礼拜[天一二三四五六日]|周[一二三四五六日天]|[上这本下]个?[周月]|月底|月初|月末|[年岁]底|年初|工作日|休息日|假[日期]|[长寒暑]假|(?:[去前后明新过]|[\d零〇一二三四五六七八九十]{2,4})年|那天|当天|[除七]夕|生日|纪念日|节日|(?<![季细环章关音时情调小礼脱])节|[\d零〇一二三四五六七八九十][日号月]|[正腊]月|[昨前]天)$/u.test(part)) return true;
  return FEASTS.test(part);
}
