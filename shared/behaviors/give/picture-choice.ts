/**
 * I-309 B20（点头）：留不留一张图给你，由她自己定。程序不再替她数"一天一张"，只在她递东西的那一次询问里把事实告诉她：
 * 今天留过几张、上一张几点。她想留，就在同一个回答里多写一个字段；不另问一次模型，没有新的花费。
 * 什么时候问（特别的时候）在 choose.ts 的 pictureMoment；防失控的上限在 pictureAllowed。纯的：不存、不拍、不发。
 */
import type { CardLanguage } from '../../foundation/character-card';
import type { PictureReason } from './choose';

/** The one extra field of her answer. Anything but `true` is "no". */
export const GIVE_PICTURE_FIELD = 'picture';

export interface GivePictureFacts {
  readonly reason: PictureReason;
  /** How many she left today (this computer's day), and when the last one was (null: never, or not known). */
  readonly today: number;
  readonly lastAt: number | null;
  readonly now: number;
}

const two = (n: number) => String(n).padStart(2, '0');
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function countText({ today, lastAt, now }: GivePictureFacts, en: boolean): string {
  // A clock set back can leave the last one in the future: then its time is not said.
  const at = lastAt !== null && Number.isFinite(lastAt) && lastAt <= now ? new Date(lastAt) : null;
  const when = !at ? '' : sameDay(at, new Date(now)) ? `${two(at.getHours())}:${two(at.getMinutes())}` : en ? `${MONTHS[at.getMonth()]} ${at.getDate()}` : ` ${at.getMonth() + 1} 月 ${at.getDate()} 日`;
  if (en) return `${today > 0 ? `You have left ${today} today` : 'You have not left one today'}${when ? `; the last one was ${sameDay(at!, new Date(now)) ? 'at' : 'on'} ${when}` : ''}.`;
  return `今天你${today > 0 ? `留过 ${today} 张` : '还没留过'}${when ? `，上一张是${sameDay(at!, new Date(now)) ? ` ${when} ` : `${when}`}留的` : ''}。`;
}

/** What she is told in that one question: what a picture is, how many there were, and the field. Facts and the shape of the answer, no advice. */
export function givePictureText(facts: GivePictureFacts, language: CardLanguage = 'zh-CN'): string {
  const en = language === 'en', special = facts.reason === 'special-day';
  return en
    ? `[A picture] As you hand it over, the app can keep how you look on the screen right then as a picture; the user sees it together with the line you just said, and it is kept in "Our little things". If the moment is interrupted there is no picture.${special ? ' Today is a special day the user told you about.' : ''} ${countText(facts, true)} To leave one, the JSON of "speak" has one more field, "${GIVE_PICTURE_FIELD}": true; without it there is none.`
    : `【一张图】你把东西递过去的那一刻，应用能把你在屏幕上的样子存成一张图，和你说的这句话一起给用户看，收在「我们的小东西」里；中途被打断就没有这张图。${special ? '今天是用户告诉过你的特别的日子。' : ''}${countText(facts, false)}要留，speak 的 JSON 里就多一个字段 "${GIVE_PICTURE_FIELD}": true；没有这个字段就是不留。`;
}

/**
 * Takes the field out of her answer before the usual strict reading (which refuses fields it does not know), so her line is judged exactly as
 * it always was. An answer that is not one JSON object comes back as it is, with no picture.
 */
export function splitPictureAnswer(raw: string): { decision: string; leave: boolean } {
  if (typeof raw !== 'string' || raw.length > 2000) return { decision: raw, leave: false };
  let data: unknown;
  try { data = JSON.parse(raw.trim().replace(/^```(?:json)?\s*/u, '').replace(/\s*```$/u, '')); } catch { return { decision: raw, leave: false }; }
  if (!data || typeof data !== 'object' || Array.isArray(data) || !Object.prototype.hasOwnProperty.call(data, GIVE_PICTURE_FIELD)) return { decision: raw, leave: false };
  const { [GIVE_PICTURE_FIELD]: picture, ...rest } = data as Record<string, unknown>;
  return { decision: JSON.stringify(rest), leave: picture === true };
}
