// 她的一天: the words the texts for her are made of, Chinese and English (I-287 step 1a). Pure.
// Everything that reaches her says what happened and what shape to answer in; it never says what to feel or do
// (line on the timeline: the reaction is hers).
import { HER_LIFE_TABLE, type HerLifeActivity } from '../../stage';
import type { HerDayBlock, HerDayCalendar, HerDayEntrySource, HerDayLanguage, UnseenReason } from './types';

const MINUTE = 60_000;
const pick = <T>(language: HerDayLanguage, zh: T, en: T): T => (language === 'en' ? en : zh);

/** English names for her states. A Record, so a new state in her-life.ts fails the type check until it has one here. */
const ACTIVITY_EN: Readonly<Record<HerLifeActivity, string>> = {
  company: 'keeping the user company', daydream: 'daydreaming', humming: 'humming (silently)', thinking: 'thinking something over',
  drowsy: 'getting sleepy', watching: 'watching along with the user',
};
export const activityWords = (activity: HerLifeActivity, language: HerDayLanguage): string =>
  pick(language, HER_LIFE_TABLE[activity]?.chat ?? '', ACTIVITY_EN[activity] ?? '');

// `closed` is said of the app being closed and of the app's own clock having stood still (the computer slept with it open: step 1j, unwitnessed.ts), so it
// only says what the app knows of itself: it was not running. Never "asleep" or "locked": those come only from what 「知道你是不是在忙」 saw.
const REASON_ZH: Readonly<Record<UnseenReason, string>> = { closed: '用户那边软件没在运行', hidden: '她的窗口在用户屏幕上被隐藏了', locked: '用户的屏幕锁着', sleep: '用户的电脑在睡眠' };
const REASON_EN: Readonly<Record<UnseenReason, string>> = { closed: 'on the user\'s side the app was not running', hidden: 'her window was hidden on the user\'s screen', locked: 'the user\'s screen was locked', sleep: 'the user\'s computer was asleep' };
export const reasonWords = (reason: UnseenReason, language: HerDayLanguage): string => pick(language, REASON_ZH, REASON_EN)[reason];

export const clock = (minute: number): string => {
  const m = Math.max(0, Math.min(1440, Math.round(minute)));
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
/** 'HH:MM' of a moment; a span's end at local midnight reads 24:00. */
export const clockAt = (ms: number, calendar: HerDayCalendar, isEnd = false): string => {
  if (isEnd && calendar.dayStart(ms) === ms) return '24:00';
  return clock(calendar.minuteOfDay(ms));
};

/** "3 小时 20 分钟" / "3 h 20 min" / "2 天 4 小时". */
export function durationWords(ms: number, language: HerDayLanguage): string {
  const minutes = Math.max(0, Math.round(ms / MINUTE));
  const days = Math.floor(minutes / 1440), hours = Math.floor((minutes % 1440) / 60), rest = minutes % 60;
  const parts: string[] = [];
  if (language === 'en') {
    if (days) parts.push(`${days} d`);
    if (hours) parts.push(`${hours} h`);
    if (rest && days === 0) parts.push(`${rest} min`);
    return parts.length ? parts.join(' ') : '0 min';
  }
  if (days) parts.push(`${days} 天`);
  if (hours) parts.push(`${hours} 小时`);
  if (rest && days === 0) parts.push(`${rest} 分钟`);
  return parts.length ? parts.join(' ') : '0 分钟';
}

/**
 * When what an entry says happened, as words: the hours of the stretch it hangs on (the night she wrote about in the morning reads as the night), or,
 * for one that hangs on none (or whose stretch is not on the day any more), the time it was written. `at` itself is when it was written and stays so
 * (it also says the recording switch was on then: core.ts witnessed).
 */
export function entryWhen(entry: { block: string; at: number }, blocks: ReadonlyArray<{ id: string; from: number; to: number }>, calendar: HerDayCalendar): string {
  const block = entry.block ? blocks.find(b => b.id === entry.block) : undefined;
  return block ? `${clockAt(block.from, calendar)}-${clockAt(block.to, calendar, true)}` : clockAt(entry.at, calendar);
}

/**
 * Where she was for what an entry says, and on the screen what she was doing: read from the stretch it hangs on (the app recorded it, and it stays on the
 * day while the entry does: days.ts keepPinned), never from her words. She may write about the shop while the user was looking at her on the screen; this
 * is what keeps the two apart wherever the entry is shown to her again. '' for one that hangs on no stretch.
 */
export function entryWhere(entry: { block: string }, blocks: readonly HerDayBlock[], language: HerDayLanguage): string {
  const block = blocks.find(b => entry.block !== '' && b.id === entry.block);
  if (!block) return '';
  if (block.kind === 'unseen') return pick(language, '在自己的世界里', 'in her own world');
  if (block.kind === 'with-you') return pick(language, '在用户的屏幕上', "on the user's screen");
  return pick(language, `在用户的屏幕上${activityWords(block.activity, language)}`, `on the user's screen, ${activityWords(block.activity, language)}`);
}
/**
 * An entry as every text for her shows it: when, where the app knows she was, then her words. What she wrote for her own time on the screen was asked as what was
 * on her mind (prompts.ts) and is called that. This says what the app knows; it does not make a wrong entry right: given "I drifted off on the rear platform"
 * with the place beside it, the chat model still told the user she had been there. Such an entry is not kept at all (screen-place.ts).
 */
export function entryWords(entry: { block: string; at: number; text: string; source: HerDayEntrySource }, blocks: readonly HerDayBlock[], calendar: HerDayCalendar, language: HerDayLanguage): string {
  const where = entryWhere(entry, blocks, language);
  const mind = where && entry.source === 'inner-loop' ? pick(language, '，心里想的', '; what was on her mind') : '';
  return `${entryWhen(entry, blocks, calendar)} ${where ? `${where}${mind}${pick(language, '：', ': ')}` : ''}${entry.text}`;
}

const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 'YYYY-MM-DD' as "12 月 9 日" / "Dec 9". Anything else comes back as it is. */
export function dateWords(key: string, language: HerDayLanguage): string {
  const match = /^\d{4}-(\d{2})-(\d{2})$/u.exec(key);
  if (!match) return key;
  const month = Number(match[1]), day = Number(match[2]);
  return language === 'en' ? `${MONTHS_EN[month - 1] ?? month} ${day}` : `${month} 月 ${day} 日`;
}
/** "今天" / "昨天" / the date. `today` and `yesterday` are date keys. */
export function dayWords(key: string, today: string, yesterday: string, language: HerDayLanguage): string {
  if (key === today) return pick(language, '今天', 'today');
  if (key === yesterday) return pick(language, '昨天', 'yesterday');
  return dateWords(key, language);
}
