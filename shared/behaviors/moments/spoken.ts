// The user's words out loud come in pieces: a pause cuts "十分钟后 / 提醒我喝水" in two, and a second thought ("算了，不用了") follows the first at
// once. Which pieces belong together, and which one takes the last back, is read here; what each means is still parseReminderRequest's answer
// (docs/claude/2026-12-25-behind-callremind.md). Pure.
import { spokenWords } from '../../foundation/spoken-words';
import { parseReminderRequest } from './reminder-parse';

// One reading for every stretch (tests/slow-patterns.test.ts): "那个" beside "取消" is dropped first, then each sound is one filler word.
const LEAD = '(?:嗯|呃|额|啊|哎|诶|唉|哦|喔|那|不对|不是|等等|等一下|还是|我说|你|请|帮我|给我|先|就|把|都)';
const TAIL = '(?:吧|了|啊|啦|呀|哦|好了|谢谢)';
const BETWEEN = '(?:嗯|呃|额|啊|哎|诶|唉|哦|喔|那|不对|不是|等等|等一下|还是|我说|你|请|帮我|给我|先|就|把|都|吧|了|啦|呀|好了|谢谢)';
const IT = '(?:(?:刚才|刚刚)?(?:的|那个|这个|那条|这条|它))';
const VERB = '(?:取消|撤销|撤掉|删掉|去掉)';
const IT_BEFORE = new RegExp(`${IT}(?=${VERB}|(?:别|不用|不要)记)`, 'gu');
const IT_AFTER = new RegExp(`(?<=${VERB}掉?(?:一下)?)${IT}`, 'gu');
const SURE = `${VERB}掉?(?:一下)?|(?:别|不用|不要)记|当我没说过?`;
const MAYBE = `算|不用|不要|不必`; // not "没事": that is as likely to be about something else
const CORE = `(?:${SURE}|${MAYBE})`;
const TAKES_BACK = new RegExp(`^${LEAD}*${CORE}(?:${BETWEEN}*${CORE})*${TAIL}*$|^(?:never ?mind|forget it|cancel (?:that|it)|scratch that)$`, 'u');
const PLAINLY = new RegExp(`${SURE}|cancel|scratch|forget it`, 'u');

/**
 * Nothing but taking back what was just said. 'sure': it says so ("取消吧", "别记了", "当我没说"). 'maybe': "算了" / "不用了" are also an answer to
 * something she asked, so they only count before she has said anything.
 */
export function takesBack(text: string): 'sure' | 'maybe' | null {
  const plain = text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').trim();
  const words = /[a-z]/u.test(plain) ? plain.replace(/\s+/gu, ' ') : plain.replace(/\s/gu, '');
  return !words || words.length > 24 || !TAKES_BACK.test(words.replace(IT_BEFORE, '').replace(IT_AFTER, '')) ? null : PLAINLY.test(words) ? 'sure' : 'maybe';
}

/** Its last clause is a time and nothing else ("嗯，十分钟后"). */
function endsInTime(text: string, now: number): boolean {
  const last = text.split(/[，,。.!！?？;；、\n]+/u).map(part => part.trim()).filter(Boolean).at(-1)?.replace(/^(?:嗯|呃|额|啊|哎|那|就)+/u, '') ?? '';
  const read = last ? parseReminderRequest(`${last}提醒我`, now) : null;
  return read?.kind === 'set' && !read.what;
}

/** Said to her on the spot, not something to be reminded of. */
const TO_HER = /^(?:先?别(?:说话?|讲话?|出声)了?|停(?:一下)?|安静(?:一点|点)?|闭嘴|等(?:一)?下|等等|听得到吗?|听到没有?|在吗|你好)$/u;

/** Could be what to be reminded of: a few words, no question, not just a sound. */
function couldBeWhat(text: string, whatChars: number): boolean {
  const words = spokenWords(text);
  return !!words && !TO_HER.test(words) && Array.from(words).length <= whatChars && !/[?？]|[吗呢么]$/u.test(words) && !/^(?:你|我刚|(?:嗯|呃|额|啊|哎|诶|唉|哦|喔|好|行|对|谢谢|拜托|那个?|就)+(?:了|的|吧|啊)?$)/u.test(words);
}

/**
 * `next` said right after `before`, when only the two together say it. 'what': `before` had the time, `next` is what for. 'whole': read them as one
 * message. Null: `next` stands by itself.
 */
export function joinsSpoken(before: string, next: string, now: number, whatChars = 40): 'what' | 'whole' | null {
  const a = parseReminderRequest(before, now), b = parseReminderRequest(next, now), both = parseReminderRequest(`${before}\n${next}`, now);
  if (both?.kind !== 'set' || (a && a.kind !== 'set' && a.kind !== 'unclear')) return null;
  if (!b && a?.kind === 'set') return !a.what && both.what && couldBeWhat(next, whatChars) ? 'what' : null;
  if (!b && a?.kind === 'unclear') return !a.why && endsInTime(next, now) ? 'whole' : null;
  return !a && b?.kind === 'unclear' && !b.why && endsInTime(before, now) ? 'whole' : null;
}

// ---- What speech adds to a line before it is read: hesitations, a second sentence in the same breath, a correction. Typed words never pass here.

const HESITATION = /^(?:嗯+|呃+|额+|啊+|哎+|喂+|唔+|诶+|那个啥?|就是说?|啊?对了|um+|uh+|er+)$/iu;
const COURTESY = /^(?:谢谢你?啊?|拜托(?:了|啦)?|好不好嘛?|好吗|可以吗|行吗|好嘛)$/u;
const NUMBER_WORDS: Readonly<Record<string, number>> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50 };

/** The clauses of a line, each with the punctuation behind it. */
function clauses(text: string): { say: string; end: string }[] {
  const parts = text.split(/((?:[，,。!！?？;；、…\n]|\.(?=\s|$))+\s*)/u), out: { say: string; end: string }[] = [];
  for (let at = 0; at < parts.length; at += 2) if (parts[at]!.trim()) out.push({ say: parts[at]!.trim(), end: parts[at + 1] ?? '' });
  return out;
}
const joined = (list: readonly { say: string; end: string }[]) => list.map((part, at) => part.say + (at < list.length - 1 ? part.end || '，' : part.end)).join('').trim();

/** The same words for "was this said already": without hesitations, punctuation and the particle at the end. */
export function spokenKey(text: string): string { return spokenWords(plainSpoken(text)).replace(/(?:啊|啦|呀|哦|喔|呢|吧|了|哈)+$/u, ''); }

/** The line without what only speech puts in it; '' when it is nothing but a hesitation. */
export function plainSpoken(text: string): string {
  const mixed = text.replace(/remind\s*(?=我)/giu, '提醒').replace(/remind me\s*(?=[\u4e00-\u9fff]|\d+\s*(?:分钟|小时|点))/giu, '提醒我')
    .replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty|fifty)(?=\s*(?:minutes?|mins?|hours?)\b)/giu, word => String(NUMBER_WORDS[word.toLowerCase()]));
  const all = clauses(mixed).map(part => ({ say: part.say.replace(/^(?:(?:嗯|呃|额|唔|哎|啊对了|那个啥)[\s]*)+(?=.)/u, ''), end: part.end })).filter(part => !HESITATION.test(part.say));
  const kept = all.filter((part, at) => !(at > 0 && (COURTESY.test(part.say) || spokenWords(part.say) === spokenWords(all[at - 1]!.say))));
  const once = joined(kept).replace(/^(.{6,}?)[，,。\s]*\1$/u, '$1'), asked = once.replace(/((?:提醒|叫|喊)(?:一下)?我(?:一下)?)(?:好不好|好|行|可以)?[吗嘛]([?？。]*)$/u, '$1$2');
  return asked === once ? once : asked.replace(/^(?:你)?(?:能不能|可不可以|可以|能)/u, '');
}

const N = '[\\d零〇一二两三四五六七八九十]{1,3}';
const SPAN = `过?(?:${N}个?半?(?:分钟|分|小时|钟头)|半个?(?:小时|钟头))(?:之后|以后|后)?`;
const DAY = '(?:今天|今晚|今早|明天|明早|明晚|后天)', PERIOD = '(?:凌晨|早上|早晨|清早|上午|中午|下午|傍晚|晚上|夜里|半夜)';
const TIME = `(?:${DAY}?${PERIOD}?(?:${SPAN}|${N}(?:点|[:：])(?:半|一刻|三刻|${N}分?)?)|${DAY}${PERIOD}?|${PERIOD})`;
const WRONG = '(?:不对|说错了|我是说|我说的是|改成|应该是|不是(?=[，,。\\s]))';
const CORRECTS = new RegExp(`^(?:(?:啊|哦|呃|嗯|哎|那)*${WRONG}[，,。\\s]*)+`, 'u');
export const CORRECTION_ONLY = /^(?:啊|哦|呃|嗯|哎|那)*(?:不对|说错了|不是)[。.！!，,]*$/u;

/** What follows "不对，" / "改成…", or null when the line does not start by correcting. */
export function afterCorrection(text: string): string | null {
  const found = CORRECTS.exec(text);
  return found && found[0].length < text.length ? text.slice(found[0].length) : null;
}

/** The request `before` with what `after` puts right (the time, or what for), as one line; null when `after` puts nothing of it right. */
export function corrected(before: string, after: string, now: number): string | null {
  let said = after.replace(/[。.!！\s]+$/u, '').replace(/(?:吧|啊|呀|哦|了)+$/u, '').replace(/^(?:是|应该是|改成)/u, '');
  if (new RegExp(`^${N}个?半?(?:分钟|小时|钟头)$`, 'u').test(said)) said += '后';
  const read = parseReminderRequest(said, now), old = parseReminderRequest(before, now);
  if (read?.kind === 'cancel') return null;
  const timed = (time: string) => {
    if (new RegExp(DAY, 'u').test(time) || new RegExp(SPAN, 'u').test(time)) return time;
    const day = new RegExp(DAY, 'u').exec(before)?.[0] ?? '', period = new RegExp(PERIOD, 'u').test(time) ? '' : new RegExp(PERIOD, 'u').exec(before)?.[0] ?? '';
    return day + period + time;
  };
  if (read?.kind === 'set' && read.what) return timed(said);
  if (!old || old.kind === 'cancel') return null;
  const only = new RegExp(`^(${TIME})(?:再?(?:提醒|叫|喊)我)?$`, 'u').exec(said);
  if (only) return `${timed(only[1]!)}提醒我${old.what.replace(/^[，,。\s]+|[，,。\s]+$/gu, '')}`;
  const time = before.match(new RegExp(TIME, 'gu'))?.at(-1);
  return read?.kind === 'unclear' && read.what && !read.why && old.kind === 'set' && time ? `${time}提醒我${read.what}` : null;
}

/** "十分钟后提醒我喝水，不对，二十分钟后" in one breath: the line as it was meant. Unchanged when nothing in it is put right. */
export function selfCorrected(text: string, now: number): string {
  const all = clauses(text);
  for (let at = all.length - 1; at > 0; at--) {
    const bare = /^(?:啊|哦|呃|嗯|哎)*(?:不|不对|不是|说错了)$/u.test(all[at]!.say);
    const after = bare ? joined(all.slice(at + 1)) : afterCorrection(joined(all.slice(at)));
    const fixed = after ? corrected(joined(all.slice(0, at)), after, now) : null;
    if (fixed) return fixed;
  }
  return text;
}

/** One line can hold two asks, and end by taking the last back ("…喝水，算了不用了"). `back`: that ending, or ''. */
export function spokenAsks(text: string, now: number): { asks: string[]; back: string } {
  const all = clauses(text);
  let cut = all.length;
  while (cut > 1 && takesBack(all[cut - 1]!.say) && /算|不用|不要|取消|撤|删|去掉|记|当我|never|cancel|forget|scratch/iu.test(all[cut - 1]!.say)) cut--;
  const asks: { say: string; end: string }[][] = [[]];
  for (const part of all.slice(0, cut)) {
    const last = asks.at(-1)!;
    if (last.length && parseReminderRequest(part.say, now)?.kind === 'set' && parseReminderRequest(joined(last), now)?.kind === 'set') asks.push([part]);
    else last.push(part);
  }
  return { asks: asks.length === 1 && cut === all.length ? [text] : asks.map(joined), back: joined(all.slice(cut)) };
}
