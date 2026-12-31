// I-188 #13: "明天提醒我…" / "等下叫我" / "八点叫我" / "remind me in 20 minutes to …" read locally (no model): a reminder with a time,
// one she should ask about (no time said), or "不用提醒了" (cancel). Common Chinese and English forms only; a time that had to be guessed
// (no am/pm, "等下", a day without a clock) is marked `guessed` so she confirms it in her reply. Pure: the caller gives the wall time; the
// local clock is the system's (Date).
// Round 12 (DeepSeek c607, Codex T-1776): quotations come from one scanner (reminder-quotes.ts), and every cancel in the message is judged on its
// own clause, by one rule, so one message can cancel and ask for a new reminder at once ("不用提醒我取快递了，十分钟后提醒我关窗").
import { dayParts, looseDay, partMeaning, plainDays } from '../../foundation/said-day';
import { wallTime } from '../../foundation/wall-clock';
import { spokenLineMax } from '../../foundation/spoken-line';
import { EN_PART_HOUR, enClockWords, enPartOfDay, halfOfPart, type SaidPart } from './reminder-en-time';
import { isHushing, MINUTES_IN_ROW, withoutNaming } from './call-me';
import { enNamedDay, nightClock, nightOffset, tomorrowOffset, zhNamedDay, type NamedDay } from './reminder-day';
import { blankPairs, scanQuotes } from './reminder-quotes';
export { zhNumber } from './reminder-span';
import { timedCancelRanges } from './said-when';
import { EN_SECONDS, EN_SPAN, ZH_HALF_HOUR, ZH_SECONDS, ZH_SPAN, enLead, enSpan, zhLead, zhNumber, zhSpan, type Lead } from './reminder-span';
import { clauseAround, isDontForget, negatedBefore, reminderWriteVetoed, strayQuoteNear, tidyApostrophes, vetoedCancelRange } from './reminder-intent';

/** A new reminder: with its time, or one she should ask the time of. */
export type NewReminder =
  | { readonly kind: 'set'; readonly dueAt: number; readonly what: string; readonly guessed: boolean }
  /** `why`: a time was read but cannot be kept (gone already, or further off than a week); absent: no time was read. */
  | { readonly kind: 'unclear'; readonly what: string; readonly why?: 'past' | 'far' };

export type ReminderRequest =
  | NewReminder
  | {
    readonly kind: 'cancel';
    /** Round 12: the same message also asks for a new reminder with a time, in a clause of its own ("…不用提醒了，十分钟后提醒我关窗"). */
    readonly also?: Extract<NewReminder, { kind: 'set' }>;
    /** With `also`: the message without the new reminder's clause, so picking which reminder to cancel reads only the cancel's words. */
    readonly about?: string;
  };

interface Range { readonly start: number; readonly end: number }

const MINUTE = 60_000;
const MAX_AHEAD_MS = 7 * 24 * 60 * MINUTE;
const NUM = '(\\d{1,3}|[零〇一二两三四五六七八九十]{1,3})';
const ZH_TRIGGER = /(提醒一下我|提醒我|记得叫我|到时候?叫我|到点叫我|叫醒我|叫我|喊我)/u;
// "不用八点叫我了": a time between the negation and the word still takes it back ("要不要八点叫我了" asks); with what to do behind it: negatedBefore.
const ZH_CANCEL = /(不用|别|(?<!要)不要|甭|无需)再?(提醒|叫|喊)(我)?了|(?:不用|别|(?<!要)不要|甭|无需)再?在?(?:(?:今天|明天|今晚|明早|早上|晚上|上午|下午|中午)?[\d零〇一二两三四五六七八九十]{1,3}点半?|今天|明天|今晚|明早|[\d零一二两三四五六七八九十半]{1,3}个?半?(?:分钟|小时|钟头)(?:之|以)?后)(?:提醒|叫醒?|喊)我(?:了|(?=$|[,，。.!！~～吧啊]))|取消(这个|那个|刚才的|一下)?提醒|提醒(就|也|都)?(取消|算了|不用了)/u;
// "call me" asks only as an order with a clock or a span right after it: "call me Alex" and "they call me at 8" are not reminders.
const EN_TRIGGER = /\b(remind me|wake me(?: up)?|ping me|(?<=(?:^|[.!?,;]\s?|\bplease |\b(?:can|could|will) you |\band |\btomorrow |\btonight ))call me(?: up| back)?(?= (?:at \d{1,2}\b|tomorrow at \d|in (?:half an? (?:hour|minute)\b|(?:an?|one|two|three|four|five|six|seven|eight|nine|ten|\d{1,3}) ?(?:seconds?|secs?|minutes?|mins?|hours?|hrs?)\b))))\b/iu;
const EN_CANCEL = /\b(?:don'?t|do not|no need to|never mind|stop)\b[^.!?,;，。；！？]*\b(?:remind|wak(?:e|ing) me|ping)|\bcancel (?:the|that|my) reminder\b|\bforget the reminder\b/iu;
const global = (re: RegExp) => new RegExp(re.source, re.flags + 'g');
/**
 * The one test for "these words are a cancel", used for a bare message and for a quotation inside a reminder alike (round 9, DeepSeek c605): the
 * quote drop once asked only ZH_CANCEL/EN_CANCEL while a bare "不用提醒我" was a cancel through the negated trigger, so "十分钟后提醒我「不用提醒我」"
 * made the quoted cancel the thing to be reminded of.
 */
function cancelWords(plain: string): boolean {
  if (ZH_CANCEL.test(plain) || EN_CANCEL.test(plain)) return true;
  const zh = ZH_TRIGGER.exec(plain);
  return !!zh && negatedBefore(plain.slice(0, zh.index));
}
const FILLER = /^[，,。.！!？?、\s~～]+|[，,。.！!？?、\s~～]+$/gu;
const ZH_TAIL = /(吧|哦|喔|啊|呀|哈|呗|好吗|好不好|可以吗|行吗|一下)+$/u;
const blankRange = (text: string, range: Range) => text.slice(0, range.start) + ' '.repeat(range.end - range.start) + text.slice(range.end);

/** "关掉" / "别响了" as the whole message: a cancel only while one is going off; any other time they are about something else. */
const HUSH = /^(?:(?:好了|好啦|好的|好|嗯|行了|知道了)[，,。！!\s]*)?(?:(?:把(?:它|这个))?关(?:掉(?:吧|啦|了)?|了吧|了啦|上吧)|把(?:它|这个)关了|别(?:再)?(?:响|叫)了|帮我关掉(?:吧)?|(?:please )?(?:turn (?:it|that) off|shut (?:it|that) off|stop ringing))[吧啦啊呀！!。.~～\s]*$/iu;

/**
 * Read one user message. Null: not about a reminder. `now` is the wall time the message was written.
 * `ringing`: a reminder is being said as the user writes (the caller knows; the words alone cannot).
 */
export function parseReminderRequest(text: unknown, now: number, whatChars = 40, ringing = false): ReminderRequest | null {
  if (typeof text !== 'string' || !text.trim() || text.length > 500 || !Number.isFinite(now)) return null;
  // What to call the user is not read at all (call-me.ts).
  const message = withoutNaming(text.replace(/\s+/gu, ' ').trim()).trim();
  const read = readMessage(message, now, whatChars);
  if (!read.request) return ringing && HUSH.test(message) ? { kind: 'cancel' } : null;
  if (read.request.kind === 'cancel') return withNewReminder(message, read.acting, now, whatChars);
  return readQuoted(read.live, read.request, now, whatChars);
}

/**
 * A cancel that acts takes its clause; the rest of the message is read again for a new reminder (round 12, Codex T-1776 #196). Only one with a
 * time rides along: a reminder without a time beside a cancel ("别叫我了，叫我也没用") is more often words than a request.
 */
function withNewReminder(message: string, acting: readonly Range[], now: number, whatChars: number): ReminderRequest {
  const rest = acting.reduce(blankRange, message);
  const plain = tidyApostrophes(blankPairs(rest));
  const trigger = Array.from(plain.matchAll(global(ZH_TRIGGER))).find(zh => !negatedBefore(rest.slice(0, zh.index))) ?? EN_TRIGGER.exec(plain);
  if (!trigger) return { kind: 'cancel' };
  const side = newSide(message, acting, trigger.index);
  const next = parseReminderRequest(acting.reduce(blankRange, blankOutside(message, side)), now, whatChars);
  if (next?.kind !== 'set') return { kind: 'cancel' };
  return { kind: 'cancel', also: next, about: blankRange(message, side).replace(/\s+/gu, ' ').trim().replace(FIRST_JOINS, '').replace(LAST_JOINS, '') };
}

const blankOutside = (text: string, range: Range) => ' '.repeat(range.start) + text.slice(range.start, range.end) + ' '.repeat(text.length - range.end);
const JOIN = '[,，。.!！?？;；、]|\\band\\b|\\bthen\\b|\\balso\\b|然后|接着|顺便|另外|并且|同时';
const FIRST_JOIN = new RegExp(JOIN, 'iu');
const FIRST_JOINS = new RegExp(`^(?:${JOIN}|\\s)+`, 'iu');
const LAST_JOINS = new RegExp(`(?:${JOIN}|\\s|再)+$`, 'iu');

/**
 * Where the new reminder's half of the message is (Codex T-1973): the cancel's words, what it calls for included, stay with the cancel even when
 * no comma parts the two ("remind me at 1 to close it and cancel the 11:15 reminder to close it").
 */
function newSide(message: string, acting: readonly Range[], trigger: number): Range {
  const earlier = acting.filter(range => range.start < trigger);
  if (!earlier.length) return { start: 0, end: message.slice(0, Math.min(...acting.map(range => range.start))).replace(LAST_JOINS, '').length };
  const end = Math.max(...earlier.map(range => range.end)), join = FIRST_JOIN.exec(message.slice(end, Math.max(end, trigger)));
  return { start: join ? end + join.index : end, end: message.length };
}

/**
 * Round 8 (Codex T-1704/T-1709): ONE quote recogniser reads the whole message, every style (「」 『』 “” "" ‘’ '') the same, in every step.
 * Time and command come only from outside the quotes; the quotes stay as content (T-1621). `live` is the message with the cancels that may not act
 * left out.
 */
function readQuoted(live: string, original: NewReminder, now: number, whatChars: number): ReminderRequest | null {
  // One opaque character per quotation. Keep the original vetoes, never turn a no-write into a write.
  const quotes: string[] = [];
  let outside = '', at = 0;
  for (const pair of scanQuotes(live).pairs) { outside += live.slice(at, pair.start) + String.fromCharCode(0xe000 + quotes.push(pair.text) - 1); at = pair.end; }
  if (!quotes.length) return original;
  outside += live.slice(at);
  if (/[\ue000-\ue0ff]/u.test(live)) return null; // reserved marker in the input
  const lead = outside.split(ZH_TRIGGER, 1)[0];
  if (negatedBefore(lead.replace(ZH_SPAN, '')) || /[\ue000-\ue0ff][，,。.!！?？\s]*(?:翻译|译成|translate\b)/iu.test(outside)) return null;

  const outer = readMessage(outside, now, 500).request;
  if (!outer || outer.kind === 'cancel') return null;
  // A quotation that is itself a cancel phrase is not what to be reminded of ("十分钟后提醒我取件，“取快递不用提醒了”"); round 7, DeepSeek c604.
  let dropped = false;
  const raw = outer.what.replace(/[\ue000-\ue0ff]/gu, token => {
    const quote = quotes[token.charCodeAt(0) - 0xe000], plain = tidyApostrophes(quote);
    if (!cancelWords(plain)) return quote;
    dropped = true;
    return ' ';
  });
  const what = dropped ? raw.replace(FILLER, '') : raw;
  if (dropped && !what) return null;
  const time = original.kind === 'set' && outer.kind === 'set' ? { at: outer.dueAt, guessed: outer.guessed } : null;
  return finish(time, what, now, whatChars);
}

interface Reading {
  readonly request: ReminderRequest | null;
  /** The message with every cancel that may not act left out (blanked, same length): what the new-reminder half reads. */
  readonly live: string;
  /** The clauses of the cancels that act. */
  readonly acting: readonly Range[];
}

/**
 * Round 7 (DeepSeek c604) and round 12: each cancel in the message is judged on its own, by `setAside`. One that must not act (negated, quoted,
 * only reported, beside an unsure quote mark) is blanked and the rest is still read; one that acts takes its clause and the message is a cancel.
 * A negated trigger ("不用提醒我…", "别叫我") is a cancel like the phrases and goes through the same judge (DeepSeek c606, c607).
 */
function readMessage(message: string, now: number, whatChars: number): Reading {
  let live = message, left = false;
  const acting: Range[] = [];
  if (!isDontForget(message)) {
    const cancelText = tidyApostrophes(message);
    for (const re of [ZH_CANCEL, EN_CANCEL]) {
      for (const match of cancelText.matchAll(global(re))) {
        const start = match.index ?? 0, stop = start + match[0].length;
        if (isHushing(match[0], message)) continue;
        const aside = setAside(message, start, stop);
        if (!aside) { acting.push(clauseAround(message, start, stop)); continue; }
        live = blankRange(live, aside);
        left = true;
      }
    }
    // "九点半那条取消" / "cancel my 9:30 reminder": pointed at by its time, none of the phrases above.
    for (const { start, end } of timedCancelRanges(cancelText)) {
      if (!setAside(message, start, end)) acting.push({ start, end });
    }
  }
  // "不用提醒我…" is a cancel: the first trigger of its clause, with a negation right before it. A later trigger in a clause that already asks
  // for a reminder is part of that reminder's words.
  let asking: Range | null = null;
  for (const zh of blankPairs(live).matchAll(global(ZH_TRIGGER))) {
    const start = zh.index ?? 0, stop = start + zh[0].length;
    if (live.slice(start, stop) !== zh[0] || (asking && start < asking.end)) continue; // set aside with an earlier cancel, or words of a reminder
    if (!negatedBefore(live.slice(0, start))) { asking = clauseAround(live, start, stop); continue; }
    const aside = setAside(message, start, stop);
    if (aside) live = blankRange(live, aside);
    else acting.push(clauseAround(message, start, stop));
  }
  if (acting.length) return { request: { kind: 'cancel' }, live, acting };
  const reading = (request: ReminderRequest | null): Reading => ({ request, live, acting });
  const cancelText = tidyApostrophes(live);
  // A reminder whose only words were the phrase left out is no reminder ("十分钟后提醒我“取消提醒”").
  const kept = (result: NewReminder): NewReminder | null => left && !result.what ? null : result;
  // The command is the first trigger outside the quotes (round 9): a quoted "不用提醒我" in front of a real reminder is not a cancel.
  const zh = ZH_TRIGGER.exec(blankPairs(live)) ?? ZH_TRIGGER.exec(live);
  if (zh) {
    const said = plainDays(live), day = zhNamedDay(said, now, ZH_TRIGGER, zhNumber), rest = day ? blankRange(said, day) : said; // the day's words are not the clock's, nor what to remind
    const lead = zhLead(rest, { start: zh.index, end: zh.index + zh[0].length }), core = lead ? blankRange(rest, lead) : rest;
    return reading(reminderWriteVetoed(live, [ZH_TRIGGER]) ? null : kept(finish(before(zhTime(core, now, day, zh), lead), zhWhat(core, zh), now, whatChars)));
  }
  const en = EN_TRIGGER.exec(cancelText);
  if (en) {
    const said = enClockWords(cancelText), command = EN_TRIGGER.exec(said) ?? en;
    const day = enNamedDay(said, now), part = enPartOfDay(said), dayless = day ? blankRange(said, day) : said;
    const rest = part ? blankRange(dayless, part) : dayless; // the day's and the part's words are not what to remind
    const lead = enLead(rest, { start: command.index, end: command.index + command[0].length }), core = lead ? blankRange(rest, lead) : rest;
    return reading(reminderWriteVetoed(live, [EN_TRIGGER]) ? null : kept(finish(before(looseEnglishDay(core, command) ? null : enTime(core, now, day, part), lead), enWhat(core, command), now, whatChars)));
  }
  return reading(null);
}

/**
 * The one judge every cancel goes through (rounds 7-12): null when it may act, else the stretch of the message to leave out. Negated, quoted or
 * reported: `vetoedCancelRange`. Beside a quote mark with no partner, in a message that also asks for a reminder (round 10, Codex T-1746): which
 * way the mark points decides what is quoted, so when unsure the cancel's clause is set aside and the reminder stays.
 */
function setAside(message: string, start: number, stop: number): Range | null {
  return vetoedCancelRange(message, start, stop) ?? (strayQuoteNear(message, start, stop) && asksForReminder(message, start, stop) ? clauseAround(message, start, stop) : null);
}

/** Round 10: does the message, with the cancel phrase at [start, stop) and every paired quotation left out, still hold a reminder command? */
function asksForReminder(message: string, start: number, stop: number): boolean {
  const plain = tidyApostrophes(blankPairs(blankRange(message, { start, end: stop })));
  return ZH_TRIGGER.test(plain) || EN_TRIGGER.test(plain);
}

/** The time said, less what the user asked to be told ahead; an amount that cannot be read leaves no time, so she asks. */
function before(time: { at: number; guessed: boolean } | null, lead: Lead | null): { at: number; guessed: boolean } | null {
  if (!lead || !time) return time;
  return lead.minutes === null ? null : { at: time.at - lead.minutes * MINUTE, guessed: true };
}

function finish(time: { at: number; guessed: boolean } | null, what: string, now: number, whatChars: number): NewReminder {
  const clean = Array.from(what.replace(/[\u0000-\u001f\u007f]/gu, ' ').replace(/\s+/gu, ' ').trim()).slice(0, Math.max(4, spokenLineMax(what, whatChars))).join('');
  if (!time || !Number.isFinite(time.at)) return { kind: 'unclear', what: clean };
  if (time.at <= now || time.at - now > MAX_AHEAD_MS) return { kind: 'unclear', what: clean, why: time.at <= now ? 'past' : 'far' };
  return { kind: 'set', dueAt: Math.round(time.at), what: clean, guessed: time.guessed };
}

// ---------------------------------------------------------------- Chinese

const ZH_SOON = /(等一?下|等会儿?|一会儿?|待会儿?|过会儿?|晚点儿?)/u;
/** "晚一点" says when only beside the calling ("晚一点叫我", "提醒我晚一点吃药"); elsewhere it is part of what is said ("告诉他晚一点到"). */
const LATER = '(?<![别用要今明昨每傍])(?:[晚迟]一点儿?|迟点儿?)';
const ZH_LATER = new RegExp(`${LATER}(?=[，,\\s]*(?:的时候)?(?:你)?(?:帮我)?(?:记得)?(?:再|在)?(?:提醒|叫|喊))|(?<=(?:提醒|叫醒?|喊)(?:一下)?我(?:再|在)?)${LATER}`, 'u');
/** "晚一点叫我" / "大声一点" say how, not one o'clock; "今晚 / 每晚 / 傍晚一点", "晚一点钟" and "快一点了" are the hour. */
const NOT_A_BIT = '(?!(?<=[慢迟轻乖甜凶软]|大声|小声|温柔|认真|亲热|声音[大小]|(?<![今明昨每傍])[早晚])一点(?![钟整半分零〇一二两三四五六七八九十\\d])'
  + '|(?<=快)一点(?![了钟整半分零〇一二两三四五六七八九十\\d]|的时候))';
const ZH_CLOCK = new RegExp(`${NOT_A_BIT}${NUM}\\s*(?:点|[:：])\\s*(半|一刻|三刻|${NUM}\\s*分?)?`, 'u');
const ZH_DAY = /(今天|今晚|今早|明天|明早|明晚|大后天|后天)/u;
const ZH_PERIOD = dayParts;

/** "要不要" with only the time behind it asks her to call, it is no part of the errand ("看看要不要带伞" is one). ZH_CLOCK as it is
 *  would read a row of digits in many ways. */
const ZH_WHETHER = new RegExp(`要不要(?=(?:你|\\s|${[ZH_DAY, ZH_PERIOD, ZH_SOON].map(time => time.source).join('|')}|${NOT_A_BIT}${NUM}\\s*(?:点|[:：])(?:\\s*(?:半|一刻|三刻|${MINUTES_IN_ROW}(?:\\s*分)?))?)*$)`, 'u');

/** Being woken, no am or pm said, is the morning (5 to 11 o'clock); beside a nap the usual reading holds. */
const WAKE = /起床|叫醒|叫我起|\bwake me\b/iu;
const NAP = /午睡|午觉|小睡|打个?盹|眯|\bnap\b/iu;
const wakes = (text: string, hour: number) => hour >= 5 && hour <= 11 && WAKE.test(text) && !NAP.test(text);

function zhTime(text: string, now: number, named: NamedDay | null, trigger: RegExpExecArray): { at: number; guessed: boolean } | null {
  const span = zhSpan(text);
  if (span !== null) return span === 'unread' ? null : { at: now + span * MINUTE, guessed: false };
  const dayWord = ZH_DAY.exec(text)?.[1] ?? '';
  const period = partMeaning(ZH_PERIOD.exec(text)?.[1] ?? (dayWord === '今晚' || dayWord === '明晚' ? '晚上' : dayWord === '今早' || dayWord === '明早' ? '早上' : ''));
  const further = dayWord === '大后天' ? 2 : dayWord === '后天' ? 1 : 0; // counted from 明天, so both move with it before dawn
  const dayOffset = (hour: number) => named ? named.days : further || dayWord.startsWith('明') ? further + tomorrowOffset(now, hour) : 0;
  const weekly = !!named?.weekly, fixed = !!dayWord || !!named;
  if (named && !Number.isFinite(named.days)) return null;
  const clock = ZH_CLOCK.exec(text);
  if (clock) {
    const after = trigger.index + trigger[0].length;
    const first = clock.index < trigger.index;
    const prefix = text.slice(first ? 0 : after, clock.index);
    if (looseDay(prefix)) return null;
    let hour = zhNumber(clock[1]);
    const tail = clock[2] ?? '';
    const minute = tail === '半' ? 30 : tail === '一刻' ? 15 : tail === '三刻' ? 45 : clock[3] ? zhNumber(clock[3]) : 0;
    if (!Number.isFinite(hour) || hour > 24 || !Number.isFinite(minute) || minute > 59) return null;
    if (/[:：]/u.test(clock[0]) && !clock[3]) return null;
    const night = nightClock(period, hour);
    if (night) hour = night.hour;
    else if (period && hour < 12 && ['下午', '傍晚', '晚上', '夜里'].includes(period)) hour += 12;
    else if (period === '中午' && hour <= 3) hour += 12;
    if (named?.workday) return atClock(now, hour, minute, 0, 'workday');
    // 24 asks dayOffset for the evening the day words name; a named day or 明天 ends that evening, never "in a moment".
    const offset = !night?.nextDay ? dayOffset(hour) : named || further || dayWord.startsWith('明') ? dayOffset(24) + 1 : nightOffset(now, 0, hour, minute);
    const open = !period && !fixed && hour >= 1 && hour <= 11, waking = open && wakes(text, hour);
    const time = atClock(now, hour, minute, offset, open && !waking ? 'either' : fixed ? 'fixed' : 'next', weekly);
    if (waking) return time && { at: time.at, guessed: true };
    // "今天八点" said at three in the afternoon is tonight at eight, not a morning that is over.
    if (!period && dayWord === '今天' && !named && hour <= 11 && (!time || time.at <= now)) {
      const evening = atClock(now, hour + 12, minute, offset, 'fixed');
      if (evening && evening.at > now) return { at: evening.at, guessed: true };
    }
    // "周五三点" is more often the afternoon: kept as said, and she checks.
    return time && named && !period && hour >= 1 && hour <= 5 ? { at: time.at, guessed: true } : time;
  }
  if (fixed || period) {
    const guess: Readonly<Record<string, number>> = { 凌晨: 6, 早上: 8, 早晨: 8, 清早: 7, 上午: 10, 中午: 12, 下午: 15, 傍晚: 18, 晚上: 21, 夜里: 22, 半夜: 0 };
    const hour = guess[period] ?? 9, at = atClock(now, hour, 0, dayOffset(hour), fixed ? 'fixed' : 'next', weekly);
    return at ? { at: at.at, guessed: true } : null;
  }
  if (ZH_SOON.test(text) || ZH_LATER.test(text)) return { at: now + 20 * MINUTE, guessed: true };
  return null;
}

/** 'fixed': that day (`weekly`: a week on when it has gone); 'next': today, or tomorrow if past; 'either': the next of h:mm and (h+12):mm (am/pm unknown → guessed). */
function atClock(now: number, hour: number, minute: number, dayOffset: number, mode: 'fixed' | 'next' | 'either' | 'workday', weekly = false): { at: number; guessed: boolean } | null {
  const today = new Date(now), make = (h: number, plusDays: number) => wallTime(today.getFullYear(), today.getMonth(), today.getDate() + plusDays, h, minute, now);
  if (mode === 'workday') {
    // The longest gap is Friday after the requested time through Monday.
    for (let d = 0; d <= 3; d++) {
      const at = make(hour, d), weekday = new Date(at).getDay();
      if (at > now && weekday !== 0 && weekday !== 6) return { at, guessed: false };
    }
    return null;
  }
  if (mode === 'fixed') return { at: make(hour, weekly && make(hour, dayOffset) <= now ? dayOffset + 7 : dayOffset), guessed: false };
  const candidates = mode === 'either' ? [make(hour, 0), make(hour + 12, 0), make(hour, 1)] : [make(hour, 0), make(hour, 1)];
  const next = candidates.filter(at => at > now).sort((a, b) => a - b)[0];
  return next === undefined ? null : { at: next, guessed: mode === 'either' };
}

/** "…就行" and "别的不用了" beside the time are not what to be reminded of. */
const ZH_ENOUGH = /(?<=^|[，,。；;\s])(?:(?:就行|就好|就可以|就够)了?|(?:别的|其他的?|其它的?|其余的?)(?:闹钟|提醒)?(?:都|就)?(?:不用|不要)了?)(?=$|[，,。.！!~～吧啦啊呀哦\s])/gu;

/** What to remind: the words after the trigger (else before it), without the time words, fillers and polite tails. */
function zhWhat(text: string, trigger: RegExpExecArray): string {
  const strip = (part: string) => part.replace(new RegExp(ZH_SPAN.source, 'gu'), '').replace(new RegExp(ZH_SECONDS.source, 'gu'), '').replace(new RegExp(ZH_HALF_HOUR.source, 'gu'), '')
    .replace(new RegExp(ZH_CLOCK.source, 'gu'), '').replace(new RegExp(ZH_DAY.source, 'gu'), '').replace(new RegExp(ZH_PERIOD.source, 'gu'), '')
    .replace(new RegExp(ZH_SOON.source, 'gu'), '').replace(ZH_ENOUGH, '').replace(/^(?:早|快)一?点儿?$/u, '').replace(/^(?:一下|下|去|要|该|得|记得|在|的时候|到时候?)+/u, '').replace(FILLER, '').replace(ZH_TAIL, '').replace(FILLER, '').trim();
  // With a time said, "晚一点出门" behind the calling is what to do.
  const timed = [ZH_CLOCK, ZH_DAY, ZH_PERIOD, ZH_SPAN, ZH_HALF_HOUR, ZH_SECONDS].some(time => time.test(text));
  const tail = text.slice(trigger.index + trigger[0].length);
  const after = strip(timed ? tail : tail.replace(new RegExp(`^(?:再|在)?${LATER}`, 'u'), ''));
  if (after) return after;
  const lead = text.slice(0, trigger.index).replace(new RegExp(`${LATER}(?=[，,\\s]*(?:的时候)?(?:你)?(?:帮我)?(?:记得)?(?:再|在)?$)`, 'u'), '');
  return strip(lead.replace(ZH_WHETHER, '').replace(/(你|麻烦|请|帮我|能不能|可以|记得)+$/u, '').replace(/^(你|麻烦|请|帮我|能不能)+/u, ''));
}

// ---------------------------------------------------------------- English


// A day of the calendar this reader cannot place. "on the dot", "after work", "before bed" are not one.
const EN_CALENDAR = /\b(?:weekends?|weekdays?|holidays?|(?:next|last|this|the) (?:week|month|year)|end of|christmas|thanksgiving|easter|halloween|new year|valentine|[a-z']+ (?:day|eve))\b/iu;
/** Use the space for a day, not the errand after "to" or "about". The known weekday,
 * date and part have already been blanked, at the same offsets. */
function looseEnglishDay(core: string, command: RegExpExecArray): boolean {
  const m = /\bat \d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)?/iu.exec(core);
  if (!m) return false;
  const head = command.index, tail = head + command[0].length;
  const before = core.slice(m.index > head ? tail : 0, m.index);
  const after = core.slice(m.index + m[0].length, m.index < head ? head : undefined).split(/\b(?:to|about|that)\b/iu)[0];
  const left = (before.split(/[!?;]/u).at(-1) ?? '').replace(/[,\s]+$/u, '').trim();
  const day = (part: string) => part.replace(/\b(?:the day after tomorrow|tomorrow|tonight|today|every day|each day|please|this|exactly|around|sharp|again|as usual|all day|(?:nice|great|good|long|busy|hard|rough|bad|lovely|whole) day)\b/giu, '').trim();
  const rest = day(left), end = day(after);
  if (EN_CALENDAR.test(end)) return true;
  return !/\b(?:to|about|that)\b/iu.test(rest) && EN_CALENDAR.test(rest);
}

function enTime(text: string, now: number, named: NamedDay | null, part: SaidPart | null): { at: number; guessed: boolean } | null {
  const lower = text.toLowerCase();
  const span = enSpan(lower);
  if (span !== null) return span === 'unread' ? null : { at: now + span * MINUTE, guessed: false };
  const tomorrow = /\btomorrow\b/u.test(lower), tonight = /\btonight\b/u.test(lower), fixedDay = tomorrow || !!named || !!part?.today;
  if (named && !Number.isFinite(named.days)) return null;
  const dayOffset = (hour: number) => named ? named.days : tomorrow ? tomorrowOffset(now, hour) + (/\bday after tomorrow\b/u.test(lower) ? 1 : 0) : 0;
  const at = /\bat (\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?/u.exec(lower);
  if (at) {
    let hour = Number(at[1]);
    const minute = at[2] ? Number(at[2]) : 0, half = at[3]?.[0] ?? (halfOfPart(part?.part, hour) || undefined);
    if (hour > 23 || minute > 59) return null;
    if (half === 'p' && hour < 12) hour += 12;
    if (half === 'a' && hour === 12) hour = 0;
    if (!half && tonight) hour = hour === 12 ? 0 : hour >= 5 && hour < 12 ? hour + 12 : hour; // "1 tonight" and "12 tonight" are after midnight
    const waking = !half && !tonight && !fixedDay && wakes(lower, hour);
    const time = atClock(now, hour, minute, dayOffset(hour), fixedDay ? 'fixed' : half || tonight || waking || hour >= 12 || hour === 0 ? 'next' : 'either', !!named?.weekly);
    if (waking) return time && { at: time.at, guessed: true };
    return time && named && !half && hour >= 1 && hour <= 5 ? { at: time.at, guessed: true } : time;
  }
  if (fixedDay || tonight) { const hour = tonight ? 21 : part ? EN_PART_HOUR[part.part] : 9, fixed = atClock(now, hour, 0, dayOffset(hour), 'fixed', !!named?.weekly); return fixed ? { at: fixed.at, guessed: true } : null; }
  if (/\b(later|in a bit|in a while|soon)\b/u.test(lower)) return { at: now + 20 * MINUTE, guessed: true };
  return null;
}

function enWhat(text: string, trigger: RegExpExecArray): string {
  const after = text.slice(trigger.index + trigger[0].length);
  const to = /\b(?:to|about|that)\s+(.+)$/iu.exec(after)?.[1] ?? after;
  return to.replace(new RegExp(EN_SPAN.source, 'giu'), '').replace(new RegExp(EN_SECONDS.source, 'giu'), '').replace(/\b(?:at \d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)?|tomorrow|tonight|later|in a bit|in a while|soon|please)(?!\w)/giu, '')
    .replace(/\s+/gu, ' ').replace(FILLER, '').trim();
}
