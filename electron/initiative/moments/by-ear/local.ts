// I-317: the few sentences the computer reads by itself with the switch on, at once and without a request: one reminder, said once, and every
// character of the sentence accounted for ("十分钟后提醒我喝水", "明天早上八点叫我起床"). Anything left over goes to the small model.
import { parseReminderRequest } from '../../../../shared/behaviors/moments/reminder-parse';

const NUMBER = '(?:\\d{1,3}|[一二两三四五六七八九十]{1,3})';
/** What is to be done: a short run with nothing in it that repeats, denies, asks, joins a second thing or changes something. */
const ZH_THING = '(?:(?!每|天天|周|星期|礼拜|月|别|不|如果|要是|吗|呢|么|和|跟|还有|再|改|取消|删|停|或|前|每隔)[^\\s，,。.！!？?、；;\\n]){0,14}';
const ZH_END = '[。！!～~]*';
const ZH_ASK = `(?:提醒|叫|喊)我(?:一下)?`;
const ZH_DAY = '(?:(?:今天|今晚|明天|明早|后天)(?:早上|早晨|上午|中午|下午|晚上|傍晚)?|早上|早晨|上午|中午|下午|晚上|傍晚)';
const EN_THING = "(?:(?!\\b(?:every|each|daily|weekly|not|don't|if|or|and|then|again|cancel|stop)\\b)[a-z0-9' -]){1,40}";
const EN_WHEN = '(?:in (?:\\d{1,3}|a|an|half an) (?:minutes?|mins?|hours?)|(?:tomorrow (?:morning |afternoon |evening )?)?at \\d{1,2}(?::\\d\\d)?(?: ?[ap]\\.?m\\.?)?(?: tomorrow| today| tonight)?)';

const WHOLE: readonly RegExp[] = [
  new RegExp(`^(?:请|麻烦)?(?:过)?(?:${NUMBER}(?:分钟|个?小时)|半个?小时)(?:之|以)?后${ZH_ASK}${ZH_THING}${ZH_END}$`, 'u'),
  new RegExp(`^(?:请|麻烦)?${ZH_DAY}(?:的)?${NUMBER}点(?:半|钟|${NUMBER}分?)?(?:的时候)?${ZH_ASK}${ZH_THING}${ZH_END}$`, 'u'),
  new RegExp(`^(?:please )?(?:remind me(?: to ${EN_THING})?|wake me(?: up)?) ${EN_WHEN}(?: please)?[.!]*$`, 'iu'),
  new RegExp(`^(?:please )?${EN_WHEN},? (?:please )?(?:remind me(?: to ${EN_THING})?|wake me(?: up)?)(?: please)?[.!]*$`, 'iu'),
];

export function readWhole(text: string, now: number): boolean {
  const said = text.trim();
  if (said.length > 60 || !WHOLE.some(pattern => pattern.test(said))) return false;
  const read = parseReminderRequest(said, now);
  return read?.kind === 'set';
}
