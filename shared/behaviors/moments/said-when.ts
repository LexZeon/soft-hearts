// "不用八点叫我了" / "明早那个别提醒了" / "cancel my 9:30 reminder": the clock or day a cancel says, read so the one at that time is the one
// that goes, for the user's reminders and her alarms alike. Only the clauses that take something away are read ("现在都九点了" elsewhere is not
// which one). Spans ("十分钟后那个") are not read. Also the time-pointed cancels the parser's phrases miss ("九点半那条取消"). Pure.

import { everyMatch } from '../../foundation/word-needs';

const DAY_MS = 86_400_000;
const NUM = '(?:\\d{1,2}|[零〇一二两三四五六七八九十]{1,3})';
// "早一点" / "快点" are not one o'clock; "8点以后" is a stretch, not one of them.
const ZH_CLOCK = `(?<![\\d零〇一二两三四五六七八九十])(?!(?<=[快慢有差优缺这早晚重地要])一点)${NUM}\\s*(?:点(?!都|也|儿|点)(?:半|一刻|三刻|钟|整|多|左右|前后|${NUM}分?)?|[:：]\\d{2})(?!\\s*(?:之前|以前|以后|之后|后|前(?!后)))`;
const ZH_DAY = `大后天|后天|明天|明早|明晚|今天|今晚|今早|(?:周|星期|礼拜)[一二三四五六日天]|(?:${NUM}月)?${NUM}[日号](?!线|楼|房|车)`;
const ZH_PERIOD = '凌晨|早上|早晨|清早|上午|中午|下午|傍晚|晚上|夜里|半夜';
const EN_WORD = 'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve';
const EN_N = `(?:\\d{1,2}|${EN_WORD})`;
const EN_CLOCK = `half past ${EN_N}|(?:\\bat\\s+)?\\b\\d{1,2}(?::\\d{2})?\\s*(?:am|pm)\\b|(?:\\bat\\s+)?\\b\\d{1,2}:\\d{2}|(?:\\bat\\s+)?\\b${EN_N}\\s*o['’]?clock|\\bat\\s+${EN_N}\\b(?!:|\\s*(?:min|hour|%))`
  + `|\\b(?:\\d{1,2}|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?=\\s+(?:one|reminder|alarm)\\b)|\\bnoon\\b|\\bmidnight\\b`;
const EN_DAY = 'day after tomorrow|tomorrow|tonight|today|this (?:morning|afternoon|evening)|monday|tuesday|wednesday|thursday|friday|saturday|sunday';
const EN_PERIOD = '\\b(?:morning|afternoon|evening|night)\\b';

const TOKEN = new RegExp(`(?<day>${ZH_DAY}|\\b(?:${EN_DAY})\\b)|(?<period>${ZH_PERIOD}|${EN_PERIOD})|(?<clock>${ZH_CLOCK}|(?:${EN_CLOCK}))`, 'giu');
/** What may stand between two pieces of one time ("明天的早上八点", "the 9:30 one tomorrow"). */
const SAME = /^(?:\s|的|['’]s|提醒|里面?|那[个条]|\bone\b|\breminder\b|\bin the\b|\bat\b)*$/iu;

export interface SaidTime {
  /** Days from today it may be (null: not said). */
  readonly days: readonly number[] | null;
  /** Minutes of the day it may be, as [from, to] pairs, both inclusive (null: neither a clock nor a part of the day said). */
  readonly minutes: readonly (readonly [number, number])[] | null;
  /** A part of the day that runs past midnight: an hour before 05:00 still belongs to the evening before. */
  readonly night: boolean;
  /** The day was counted from today ("后天"), so before dawn it moves as "明天" does; a weekday or a date does not. */
  readonly counted?: boolean;
}

export interface SaidWhen {
  readonly times: readonly SaidTime[];
  /** The clauses the times were looked for in, with the time words blanked: what else was said there. */
  readonly rest: string;
}

const EN_NUMBERS: Readonly<Record<string, number>> = Object.fromEntries(EN_WORD.split('|').map((word, i) => [word, i + 1]));
const ZH_DIGITS = '零一二三四五六七八九';
function num(raw: string): number {
  const text = raw.trim().toLowerCase().replace(/〇/gu, '零').replace(/两/gu, '二');
  if (/^\d+$/u.test(text)) return Number(text);
  if (text in EN_NUMBERS) return EN_NUMBERS[text]!;
  const ten = text.indexOf('十');
  if (ten < 0) return text.length === 1 ? ZH_DIGITS.indexOf(text) : NaN;
  return (ten ? ZH_DIGITS.indexOf(text[0]!) : 1) * 10 + (ten < text.length - 1 ? ZH_DIGITS.indexOf(text[ten + 1]!) : 0);
}

const PERIODS: Readonly<Record<string, readonly (readonly [number, number])[]>> = {
  凌晨: [[0, 359]], 早上: [[240, 659]], 早晨: [[240, 659]], 清早: [[240, 539]], 上午: [[360, 719]], 中午: [[660, 839]], 下午: [[720, 1139]], 傍晚: [[960, 1199]],
  晚上: [[1080, 1439], [0, 299]], 夜里: [[1080, 1439], [0, 299]], 半夜: [[1380, 1439], [0, 179]],
  morning: [[240, 719]], afternoon: [[720, 1139]], evening: [[1020, 1439]], night: [[1080, 1439], [0, 299]],
};
const NIGHT = /^(?:晚上|夜里|night|evening)$/u;
const AFTERNOON = /^(?:下午|傍晚|afternoon|evening)$/u;

interface Piece { day?: string; period?: string; clock?: string; start: number; end: number }

function dayOf(word: string, now: number): { days: number[]; period?: string } | null {
  const w = word.toLowerCase();
  if (w === '大后天') return { days: [3] };
  if (w === '后天' || w === 'day after tomorrow') return { days: [2] };
  if (w === '明早') return { days: [1], period: '早上' };
  if (w === '明晚') return { days: [1], period: '晚上' };
  if (w === '今早') return { days: [0], period: '早上' };
  if (w === '今晚' || w === 'tonight') return { days: [0], period: '晚上' };
  if (w === '明天' || w === 'tomorrow') return { days: [1] };
  if (w === '今天' || w === 'today') return { days: [0] };
  if (w.startsWith('this ')) return { days: [0], period: w.slice(5) };
  const today = new Date(now);
  const zhWeek = /^(?:周|星期|礼拜)(.)$/u.exec(w), enWeek = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].indexOf(w);
  const weekday = zhWeek ? '日一二三四五六'.indexOf(zhWeek[1] === '天' ? '日' : zhWeek[1]!) : enWeek;
  if (weekday >= 0) { const ahead = (weekday - today.getDay() + 7) % 7; return { days: ahead ? [ahead] : [0, 7] }; }
  const date = new RegExp(`^(?:(${NUM})月)?(${NUM})[日号]$`, 'u').exec(w);
  if (!date) return null;
  for (let ahead = 0; ahead <= 8; ahead++) {
    const d = new Date(now); d.setDate(d.getDate() + ahead);
    if (d.getDate() === num(date[2]!) && (!date[1] || d.getMonth() + 1 === num(date[1]))) return { days: [ahead] };
  }
  return { days: [] };
}

/** The clock's minutes of the day, or null when it is no time ("晚上25点"). */
function clockOf(word: string, period: string | undefined): [number, number][] | null {
  const w = word.toLowerCase().replace(/^at\s+/u, '').trim();
  let hour: number, minute = 0, loose = '', half = '';
  if (w === 'noon') return [[720, 720]];
  if (w === 'midnight') return [[0, 0]];
  const past = /^half past (\w+)$/u.exec(w), en = /^([a-z]+|\d{1,2})(?::(\d{2}))?\s*(am|pm|o['’]?clock)?$/u.exec(w);
  if (past) { hour = num(past[1]!); minute = 30; }
  else if (en) { hour = num(en[1]!); minute = en[2] ? Number(en[2]) : 0; half = en[3] === 'am' || en[3] === 'pm' ? en[3] : ''; }
  else {
    const zh = new RegExp(`^(${NUM})\\s*(?:点(.*)|[:：](\\d{2}))$`, 'u').exec(w);
    if (!zh) return null;
    hour = num(zh[1]!);
    const tail = zh[2] ?? zh[3] ?? '';
    if (tail === '多' || tail === '左右' || tail === '前后') loose = tail;
    else minute = tail === '半' ? 30 : tail === '一刻' ? 15 : tail === '三刻' ? 45 : tail === '' || tail === '钟' || tail === '整' ? 0 : num(tail.replace(/分$/u, ''));
  }
  if (!(hour >= 0 && hour <= 24 && minute >= 0 && minute <= 59)) return null;
  let hours = hour === 24 ? [0] : [hour];
  if (half) hours = [hour % 12 + (half === 'pm' ? 12 : 0)];
  else if (period && hour <= 12) {
    if (NIGHT.test(period)) hours = [hour === 12 ? 0 : hour < 5 ? hour : hour + 12];
    else if (AFTERNOON.test(period)) hours = [hour < 12 ? hour + 12 : hour];
    else if (period === '中午') hours = [hour <= 3 ? hour + 12 : hour];
    else if (period === '半夜' || period === '凌晨') hours = [hour === 12 ? 0 : hour];
  } else if (hour >= 1 && hour <= 12) hours = [hour, (hour + 12) % 24]; // morning or evening not said
  return hours.map(h => {
    const at = h * 60 + minute;
    return loose === '多' ? [at + 1, at + 59] : loose ? [at - 30, at + 30] : [at, at];
  });
}

const CLAUSE = /[^,，。.!！?？;；、\n]+/gu;
/** A clause that takes something away, or speaks of reminding / calling. */
const TAKES = /不用|别|不要|无需|甭|取消|删|去掉|撤|算了|提醒|叫|喊|cancel|don['’]?t|do not|remind|forget|delete|remove|never ?mind|no need|stop|scrap|drop|turn off|wake|ping/iu;
/** "八点那个" alone, then what to do with it. */
const POINTS = /(?:那一?[个条次]|这[个条])(?:提醒)?[吧啊]?\s*$/u;
/** Keeps it, asks about it, or is about the taking itself: not which one to take. */
const KEEPS = /(?:别|不要|不用|没让你)\s*(?:再)?\s*(?:取消|撤销|删)|(?:取消|删)[了掉]?\s*(?:吗|么)|\b(?:don['’]?t|do not|never) (?:cancel|delete|stop)\b/iu;

/** "改成十点" / "不用提醒了改成十点提醒我开会": the time to move to, not the one that goes. */
function isNewTime(before: string, after: string): boolean {
  return /(?:改|换|挪|推|延|调)(?:迟|后)?(?:成|到|为|在)\s*$/u.test(before) || (/(?:不用|取消|别|算了)[^，]{0,8}了/u.test(before) && /^[^那]{0,4}(?:再)?(?:提醒|叫)我(?![^，]*那[个条])/u.test(after));
}

/** The times said where the message takes something away; null when none is (then nothing changes about which one goes). */
export function saidWhen(message: string, now: number): SaidWhen | null {
  const text = String(message).replace(/[０-９：]/gu, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/\b([ap])\.m\.?/giu, '$1m');
  const clauses = Array.from(text.matchAll(CLAUSE), match => match[0]).filter(clause => clause.trim());
  const scope = clauses.filter((clause, i) => !KEEPS.test(clause) && (TAKES.test(clause) || (POINTS.test(clause) && i + 1 < clauses.length && TAKES.test(clauses[i + 1]!))));
  const times: SaidTime[] = [], rest: string[] = [];
  for (const clause of scope) {
    let left = clause, piece: Piece | null = null;
    const pieces: Piece[] = [];
    for (const match of clause.matchAll(TOKEN)) {
      const start = match.index ?? 0, end = start + match[0].length;
      if (/不是\s*$|\bnot\s+$/iu.test(clause.slice(0, start)) || isNewTime(clause.slice(0, start), clause.slice(end))) continue;
      const kind = match.groups!.day ? 'day' : match.groups!.period ? 'period' : 'clock';
      // A bare "一点" / "两点" with nothing saying it is an hour ("有两点意见").
      if (kind === 'clock' && /^[一两]点$/u.test(match[0]) && !(piece && (piece.period || piece.day)) && !/^\s*(?:那|的|钟|提醒|叫)/u.test(clause.slice(end))) continue;
      left = left.slice(0, start) + ' '.repeat(end - start) + left.slice(end);
      if (!piece || piece[kind] || !SAME.test(clause.slice(piece.end, start))) { piece = { start, end }; pieces.push(piece); }
      piece[kind] = match[0]; piece.end = end;
    }
    for (const each of pieces) {
      const day = each.day ? dayOf(each.day, now) : null;
      const period = each.period?.toLowerCase() ?? day?.period;
      const minutes = each.clock ? clockOf(each.clock, period) : period ? PERIODS[period] ?? null : null;
      if (!day && !minutes) continue;
      times.push({ days: day?.days ?? null, minutes, night: !!period && NIGHT.test(period), counted: /后天|day after/iu.test(each.day ?? '') });
    }
    rest.push(left);
  }
  return times.length ? { times, rest: rest.join('，') } : null;
}

/** Is something due at `dueAt` one that these words may mean? */
export function fitsSaid(when: SaidWhen, dueAt: number, now: number): boolean {
  const due = new Date(dueAt), today = new Date(now);
  const day = Math.round((new Date(due.getFullYear(), due.getMonth(), due.getDate()).getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / DAY_MS);
  const minute = due.getHours() * 60 + due.getMinutes();
  return when.times.some(time => {
    if (time.minutes && !time.minutes.some(([from, to]) => minute >= from && minute <= to)) return false;
    if (!time.days) return true;
    const belongs = time.night && minute < 300 ? day - 1 : day;
    if (time.days.includes(belongs)) return true;
    if (today.getHours() >= 5) return false;
    // Said after midnight and before sleeping, "明天" is as often the day that has just begun, "后天" the one after it, and the small
    // hours at the end of "今晚" / "明晚" are counted by the calendar (reminder-day.ts sets them so).
    if (minute < 300) return time.night && time.days.includes(day);
    return (belongs === 0 && time.days.includes(1)) || (!!time.counted && time.days.includes(belongs + 1));
  });
}

/** Words of the message's cancel that name nothing. */
const FILLER_ZH = /帮我|帮忙|麻烦你?|请|把|那一?[个条项次]|这[个条]|那|的|提醒一下我|提醒我|提醒|叫醒我|叫我|喊我|取消|撤销|撤掉|删掉|删除|删了|去掉|清掉|不要|不用|不必|无需|甭|算了|别|叫|喊|再|在|掉|了|吧|啦|啊|呀|哦|喔|呢|嘛|呗|噢|哈|嗯|好吗|行吗|好不好|可以吗|可以|好的|好吧|好|知道|也|就|都|全部|全|所有|先|还是|一下|谢谢|不|我|你/gu;
const FILLER_EN = /\b(?:cancel|delete|remove|forget|scrap|drop|turn|off|don['’]?t|do|not|no|need|never|mind|stop|remind|reminding|reminders?|wake|waking|ping|alarms?|me|my|the|that|this|one|ones|at|on|for|about|in|to|of|please|thanks|thank|you|anymore|any|more|up|can|could|will|would|just|okay|ok|hey|yeah|and|now|it|all)\b|['’]s\b/giu;

/** Whether the clauses say anything besides the time and the taking away ("今天太累了不用提醒了" does: then the time alone decides nothing). */
export function saysMore(when: SaidWhen): boolean {
  return /[\p{L}\p{N}]/u.test(when.rest.replace(FILLER_EN, ' ').replace(FILLER_ZH, ' '));
}

// ---- messages that must not take anything away on a guess

const EXCEPT = /除了|除开|以外的|之外的|\bexcept\b|\bbut not\b|\bother than\b|\ball but\b/iu;
/** Asks whether it was taken away; "能取消吗" asks for it and is not this. */
const ASKED = /(?:取消|删)(?:[了掉]|[^，,。.!！?？了]{1,14}了)(?:吗|么|没)|\bdid (?:you|i) (?:cancel|delete)\b/iu;

/** "不要把八点的取消了" / "算了还是别取消了": told not to after all. */
const KEPT_AFTER_ALL = /(?:别|不要|不许|不准|不能|没让你|不是让你)[^，,。.!！?？]{0,4}把[^，,。.!！?？]{0,14}(?:取消|删)|还是(?:别|不要|不用)(?:取消|删)|还是留着/u;

/** "除了开会别的都取消" names the one to keep; "取消了吗" asks: nothing goes on either. */
export function holdsBack(message: string): 'except' | 'asked' | 'keep' | null {
  return EXCEPT.test(message) ? 'except' : ASKED.test(message) ? 'asked' : KEPT_AFTER_ALL.test(message) ? 'keep' : null;
}

const EN_AFTER = `(?:\\d{1,4}|half|quarter|noon|${EN_WORD})`;
/** Anything that reads like a time or a span, whether or not it could be read: with one said, "the newest" is a guess. */
const SOME_TIME = new RegExp([`(?!(?<=[快慢有差优缺这早晚重地要好])一点)[\\d零〇一二两三四五六七八九十廿半几]\\s*个?\\s*半?\\s*(?:分钟|小时|钟头|刻钟|点|點|时(?!候|间))`,
  '[早晚][七八九十](?![一二三四五六七八九十天个次])', '\\d\\s*[.:h：]\\s*\\d', '\\d{3,4}', '\\d\\s*(?:h|hr|hrs|min|mins)\\b', '\\b(?:minutes?|hours?)\\b',
  `\\b(?:before|after|past|til|until)\\s+${EN_AFTER}\\b`].join('|'), 'iu');
/** "两小时后那个": points at another by a span, which is not read; the one ringing is not it either. */
export const pointsBySpan = (message: string): boolean => /(?:分钟|小时|钟头|刻钟)(?:之|以)?后(?:的|那)/u.test(message);
export function mentionsTime(message: string): boolean { return SOME_TIME.test(message.normalize('NFKC')); }

// ---- cancels that point by time, which the parser's cancel phrases miss

const T_ZH = `(?:(?:${ZH_DAY}|${ZH_PERIOD}|${ZH_CLOCK})的?\\s*){1,3}`;
/** One reading each: no word that others here make up together ("那就", "麻烦你"), or a repeated one holds the app (scripts/dev/slow-patterns.mts). */
const LEAD = '(?:好的?|好吧|嗯|哦|那|就|还是|帮我|帮忙|麻烦|请|把|你|先|\\s|[，,])*';
const POINT = '(?:那一?[个条](?:提醒)?|提醒)';
const AWAY = '(?:取消掉?|撤销|撤掉|删掉|删除|删了|去掉|不要了|不用了|算了)';
const DROP_EN = '\\b(?:cancel|delete|remove|forget|scrap|drop|turn off)\\s+';
/** A few words naming it between the time and "那条" ("十二点吃饭那条"); never one that makes it a question or other news. */
const NAMED = '(?:[^，,。.！!？?会了吗没别不]{0,8}?)';
const END = '(?:吧|啦|啊|呀|哦|呗|好吗|行吗|好不好|可以吗|谢谢|\\s)*(?=$|[。.!！~～，,]|然后|接着)';
const T_EN = `(?:(?:${EN_DAY}|${EN_PERIOD}|${EN_CLOCK})(?:['’]s)?\\s*){1,3}`;
/** "叫我起床那个" / "提醒我开会的闹钟": one already kept, pointed at by what it calls for. Never across "把" or a "别 / 不" ("提醒我把那个取消"). */
const CALLING = `(?:(?:${T_ZH})?(?:叫醒?|提醒|喊)(?:一下)?我[^，,。.!！?？把别不]{0,10}?(?:那一?[个条](?:闹钟|提醒)?|的(?:那一?[个条])?(?:\\s*${T_ZH})?(?:那一?[个条])?(?:闹钟|提醒)))`;
/** Where a cancel that begins with its verb may stand: after a comma or "然后" too ("…提醒我关窗，取消11:15的关窗提醒"). */
const AFTER_BREAK = '(?<=^|[。.!！?？，,;；\\n]|然后|接着|顺便|另外)';
const CANCEL_VERB = '(?:取消|撤销|撤掉|删掉|删除|去掉)(?:一下|掉)?';
/** "取消11:15的关窗提醒": the time, a few words naming it, the reminder. */
const TIMED_NAMED = `\\s*(?:我)?${T_ZH}${NAMED}(?:那一?[个条])?提醒`;

const TIMED_CANCELS: readonly RegExp[] = [
  new RegExp(`(?<=^|[。.!！?？\\n])${LEAD}${CALLING}[，,]?\\s*(?:就|也|帮我|给我)?${AWAY}${END}`, 'gu'),
  new RegExp(`(?<=^|[。.!！?？\\n])${LEAD}(?:取消|撤销|撤掉|删掉|删除|去掉)(?:一下|掉)?\\s*${CALLING}${END}`, 'gu'),
  new RegExp(`${AFTER_BREAK}${LEAD}${CANCEL_VERB}\\s*(?:我)?${T_ZH}${POINT}${END}`, 'gu'),
  new RegExp(`${AFTER_BREAK}只?${LEAD}${CANCEL_VERB}${TIMED_NAMED}${END}`, 'gu'),
  // "可以帮我取消…吗？" asks for it.
  new RegExp(`${AFTER_BREAK}(?:可以|能不能|能否)${LEAD}${CANCEL_VERB}${TIMED_NAMED}(?:吗|么)?[？?]?${END}`, 'gu'),
  new RegExp(`(?<=^|[。.!！?？\\n])${LEAD}${T_ZH}${NAMED}${POINT}[，,]?\\s*(?:就|也|都|可以|帮我|给我)?${AWAY}${END}`, 'gu'),
  // "八点叫我就不用了": the calling named first, then taken back.
  new RegExp(`(?<=^|[。.!！?？\\n])${LEAD}${T_ZH}(?:叫醒?|提醒|喊)(?:一下)?我[^，,。.!！?？不别]{0,6}?(?:就|也)?(?:不用|免)了${END}`, 'gu'),
  new RegExp(`${DROP_EN}(?:(?:the|my|that|this)\\s+)?${T_EN}(?:reminder|one)\\b`, 'giu'),
  // "cancel my wake up reminder at 8": named, then the time behind.
  new RegExp(`${DROP_EN}(?:the|my|that|this)\\s+(?:[a-z]+\\s+){0,3}reminder\\s+(?:(?:for|on)\\s+)?${T_EN}`, 'giu'),
];

/** Where the message cancels by pointing at one: its time or its calling ("九点半那条取消", "叫我起床那个取消", "cancel my 9:30 reminder"). */
export function timedCancelRanges(message: string): { readonly start: number; readonly end: number }[] {
  const text = message.replace(/\b([ap])\.m\.?/giu, said => `${said[0]}m`.padEnd(said.length)); // the same length, so the places hold
  return TIMED_CANCELS.flatMap(form => everyMatch(form, text).map(match => ({ start: match.index, end: match.index + match[0].length })));
}
