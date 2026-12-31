// "把八点的闹钟取消" without saying whose, and none of her own alarms is at that time: the user's reminder is what they mean when exactly one of
// theirs is (2026-12-25, docs/claude/2026-12-25-small-alarm.md). The alarm word is read as "提醒" and the reminders' own picker decides; only a
// pick that rests on the time said counts. Pure.
import { alarmCancelClauses, parseAlarmCancel } from '../../../shared/behaviors/alarms/cancel-words';
import { parseReminderRequest } from '../../../shared/behaviors/moments/reminder-parse';
import { holdsBack } from '../../../shared/behaviors/moments/said-when';
import { nameScore, pickCancelTarget, type CancelTarget, type RecentlySaid } from './cancel-target';
import type { StoredReminder } from './reminder-store';

/** An alarm clock of a device is neither hers nor a reminder of the user's. */
const DEVICE = /手机|平板|电脑/u;
/** "给我取消" / "给我把…" says nothing about which one. */
const FOR_ME = /给(?:我)?(?=取消|删|撤|去掉|清|把)/gu;
/** Tells what was done ("我把…取消了", "八点的闹钟取消了") and asks for nothing. */
const REPORTS = /(?<![帮给替让请])我(?:已经)?把|^(?![^，,。]*[把帮请给])[^，,。]*(?:取消|删掉?|删除|撤掉|去掉|清掉)了[。.!！]*(?=$|[，,])/u;
/** The same of "我" or "你" without "把" in front of them being the report: "我取消了…", "你把…取消了" ("帮我…", "请你…", "…了吧" ask). */
const REPORTS_SELF = /(?<![帮给替让请叫烦要])[我你]们?(?![帮想要来给替])[^，,。把]{0,4}(?:把[^，,。]*)?(?:取消|删掉?|删除|撤掉|去掉|清掉)了(?![吧啦呗])/u;
/** For another time, not now: "明天再把…取消", "到时候帮我取消". */
const LATER = /(?:到时候|回头|晚点|待会儿?|以后|等[^，,。]{1,6}(?:后|了|完))[^，,。]{0,6}(?=取消|删|撤|去掉|清)|再(?=把|取消|删|撤|去掉|清)/u;
/** Taken back in the same message: "…取消，还是算了", "…开玩笑的". */
const TAKEN_BACK = /(?:取消|删|撤|去掉|清)[^]*[，,。.…~～\s](?:我)?(?:开玩笑|逗你|骗你|当我没说|还是算了(?=[吧啦的]*(?:$|[。.!！])))/u;
/** It is to be moved rather than dropped, or the reminding is to stay. */
const NOT_DROPPED = /[改换挪推延调](?:迟|后)?(?:成|到|为)|提醒[^，,。]{0,4}(?:要的|还要|留着|别动|不动|保留)/u;

export function meantByAlarmWord(message: string, waiting: readonly StoredReminder[], recent: RecentlySaid | null, now: number, justSaidMs: number):
  Extract<CancelTarget, { kind: 'cancel' }> | null {
  const cancel = parseAlarmCancel(message);
  if (!cancel || typeof cancel.which === 'number' || holdsBack(message)) return null; // a number is one of hers, on her list
  const { said, others } = alarmCancelClauses(message), words = said.join('');
  if (DEVICE.test(words) || [REPORTS, REPORTS_SELF, LATER, TAKEN_BACK, NOT_DROPPED].some(no => no.test(message))) return null;
  const target = pickCancelTarget(waiting, words.replace(FOR_ME, '').replace(/闹钟/gu, '提醒'), null, recent, now, justSaidMs);
  if (target.kind !== 'cancel' || (target.why !== 'timed' && target.why !== 'named-timed')) return null;
  // Said beside it, and not a new one to be reminded of: a name of another reminder there leaves it unclear which is meant.
  const beside = others.join('，');
  if (beside && parseReminderRequest(beside, now)?.kind !== 'set' && waiting.some(item => item.id !== target.item.id && nameScore(beside, item.what) > 0)) return null;
  return target;
}
