// I-317: the app asked something about one sentence (what time, for how long, whether to note a passed-on notice). The few words that answer it say
// nothing by themselves, so for a little while they are read together with what was asked about. Held in memory only, never written down, and put
// down by anything that shows the talk has moved on. Pure.
import { NAMES_HOUR, names, plain } from './mention';

export interface Asked {
  readonly characterId: string;
  readonly to: string | null;
  /** The user's own words the question is about (more than one when it had to be asked again). */
  readonly about: string;
  /** What the app said was missing. */
  readonly question: string;
  /** 'which': all of them, or which one. */
  readonly kind: 'time' | 'pause' | 'keep' | 'which';
  /** What the reminders kept are about: naming one answers 'which'. */
  readonly whats?: readonly string[];
  readonly at: number;
  /** The reminders kept when it was asked: one more since then means something else was set. */
  readonly had: ReadonlySet<string>;
  /** How many more sentences may still be the answer. */
  left: number;
  /** Every turn whose words are in `about`: deleting any of them takes the question with it. */
  readonly turns: readonly string[];
  /** Some of `about` was passed on from somebody else: nothing of it leaves again without a clear yes or an hour. */
  readonly passedOn: boolean;
}

export const ASKED_MS = 10 * 60_000;
export const KEEP_QUESTION = '要我记吗';
/** As wide as twenty characters of Chinese or Japanese: a Latin letter is a third of one. */
const SHORT = 20;
export const width = (text: string): number => [...text.replace(/\s+/gu, ' ').trim()].reduce((sum, c) => sum + (c.charCodeAt(0) > 0x2e7f ? 1 : 1 / 3), 0);

const DROPS = /^\s*(?:那|那就|还是)?(?:算了|不用了|不用记了?|不记了|别记了|不要记|先不用|不用|不要|没事了|never ?mind|forget it|いいや|やっぱりいい)[吧啦了啊。！!～~\s]*$/iu;
export const putDown = (text: string): boolean => DROPS.test(text);

const TIME = /[0-9０-９一二两三四五六七八九十]\s*(?:点|點|时|時|号|號|分|[:：])|刻钟|钟头|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|凌晨|半夜|睡前|今天|今晚|明天|明早|后天|周[一二三四五六日天末]|星期|那个|那条|朝|夜|昼|時半|\b(?:am|pm|noon|midnight|morning|evening|tonight|tomorrow)\b|\bat \d/iu;
const PAUSE = /もう|いらな|やめ|これから|今後|二度と|不用|不要|今天|今晚|明天|这次|那次|这周|整条|全|都|一直|以后|永久|彻底|就行|停|\b(?:today|tonight|tomorrow|once|forever|all|always|whole)\b|今日|明日|ずっと|全部/iu;
/** A clear yes and nothing else (「要记吗」 is answered by this, not by any sentence with 好 or 要 in it). */
const YES = /^\s*(?:(?:那|那就|嗯)[，,]?\s*)?(?:(?:帮我)?记(?:吧|一下|上|下)?|要(?:记)?|好(?:的|啊)?|行(?:啊)?|可以(?:的)?|麻烦(?:你)?了?|yes(?: please)?|yeah|yep|ok(?:ay)?|sure|please do|はい|お願い(?:します)?)[吧啊呀哦喔了。！!～~.\s]*$/iu;
/** An hour and nothing else (「记一下，九点」; not 「记一下八点交房租」). */
const ONLY_TIME = /^\s*(?:(?:那|就|嗯)[，,]?\s*)?(?:(?:帮我)?记(?:一下|上|下|吧)?[，,\s]*)?(?:at )?(?:今天|今晚|明天|明早|后天|(?:下)?周[一二三四五六日天]|星期[一二三四五六日天])?\s*(?:凌晨|早上|上午|中午|下午|傍晚|晚上)?\s*(?:[0-9０-９]{1,2}(?:[:：][0-9]{2}|\s*(?:am|pm))|[0-9０-９一二两三四五六七八九十]{1,3}\s*[点點时時](?:半|钟|一刻|[0-9一二三四五]{1,2}分?)?)[吧啦了啊呀。！!~～\s]*$/iu;
/** Whether it gives an hour (「我好一点了」 does not). */
export const givesHour = (text: string): boolean => NAMES_HOUR.test(plain(text));

/** Whether these words could be the answer to it, their width aside. */
export function fits(asked: Asked, text: string): boolean {
  // After something passed on, only a clear yes or nothing but a time goes on with it: a sentence with its own business is another one.
  if (asked.passedOn) return YES.test(text) || ONLY_TIME.test(text);
  if (asked.kind === 'which' && (PAUSE.test(text) || (asked.whats ?? []).some(what => names(text, what)))) return true;
  return givesHour(text) || TIME.test(plain(text)) || (asked.kind === 'pause' && PAUSE.test(text));
}
export const answers = (asked: Asked, text: string): boolean => width(text) <= SHORT && fits(asked, text);
/** An answer by its look, but too long to be taken as one: said so, not met with silence. */
export const tooLong = (asked: Asked, text: string): boolean => width(text) > SHORT && fits(asked, text) && givesHour(text);
