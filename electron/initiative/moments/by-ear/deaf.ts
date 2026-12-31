// I-317: 「允许记录」 is off (the default of a new install), so the small model does not listen and only the app's own reading acts. When that reading
// does nothing with a sentence about a kept reminder, her turn is given what is true: nothing changed, what will still ring, and what the user can say.
// Nothing is kept, sent or decided here; no reminder is touched. No new words: the matchers of mention.ts are reused. No module-level side effects.
import { repeatLabel } from '../../../../shared/behaviors/moments/reminder-repeat';
import { dueWords } from '../cancel-target';
import { safeWords } from '../reminder-chat';
import type { ListedReminder } from './prompt';
import { CHANGES, FORWARDED, NOT_CALL, POINTS, QUOTED, TAKES_BACK, WHEN, names, plain, soundsLikeStop, speaksOfReminders } from './mention';

const ANY_CHANGE = `(?:${CHANGES.source}|(?:不用|不要|别|甭)(?:再)?(?:叫|喊)(?:我)?|不需要|免了|never ?mind)`;
/** A short sentence that ends on the word that stops it: 「今天不用了」「先停一下」. 「不用客气」「换首歌吧」 go on after the word, so they are not this. */
const ENDS_ON_IT = new RegExp(`^[^，。,]{0,4}${ANY_CHANGE}(?:一下|了|吧|啦|啊|呀|哦|嘛|喔)*[。！!？?～~.\\s]*$`, 'iu');
/** Or starts on it and says a time: 「推迟半小时」「提前十分钟」. */
const STARTS_ON_IT = new RegExp(`^.?${ANY_CHANGE}`, 'iu');

/**
 * Whether the sentence is about a kept reminder. `recent`: one was noted or rang a moment ago; only then do short words that say no name, no pointing
 * word and no 提醒 count ("今天不用了"). Narrower than the door to the small model: there is nobody behind this to say "that was not about it".
 */
export function aboutAReminder(text: string, kept: readonly string[], recent: boolean, now: number): boolean {
  const said = text.trim();
  if (!said || said.length > 600 || QUOTED.test(said) || FORWARDED.test(said)) return false;
  // It says it outright (提醒、闹钟、叫我…), or points at one, or names one, beside a word that stops or changes.
  if (speaksOfReminders(said, { kept: [], recent: false }, now) === 'said' || NOT_CALL.test(said)) return true;
  if (kept.some(what => names(said, what)) && soundsLikeStop(said)) return true;
  if (CHANGES.test(said) && POINTS.test(said)) return true;
  if (!recent) return false;
  return ENDS_ON_IT.test(said) || (WHEN.test(plain(said)) && (TAKES_BACK.test(said) || STARTS_ON_IT.test(said)));
}

export function deafLine(text: string, listed: readonly ListedReminder[], recent: boolean, now: number): string {
  if (!listed.length || !aboutAReminder(text, listed.map(item => item.what), recent, now)) return '';
  const rings = listed.map(item => `${item.days ? repeatLabel({ days: item.days, hour: item.hour, minute: item.minute }) : dueWords(item.dueAt!, now)}「${safeWords(item.what)}」`).join('、');
  const page = listed.some(item => item.kind === 'rule') ? '整条重复的提醒也能在用户画像页的「你让她提醒的事」里点停掉。' : '';
  return `（应用提示：用户这一句话，应用没有取消、改动或跳过任何提醒。还会照旧响的：${rings}。要取消哪一条，用户可以照这样说：「不用提醒我${safeWords(listed[0]!.what)}了」；要改时间，取消后带上新时间再说一次。${page}）`;
}
