// I-317: whether a sentence of the user's is worth asking the small model about. This reads nothing and decides nothing about the reminder. Two things
// are looked for, not words one by one: is there a time in it, and is there a wish to be called (noted, told) or to do something to one that is kept.
// A time alone ("我明天三点才能睡") is not asked. A sentence that says it outright (提醒、remind…) is one her reply waits a moment for; any other is
// read behind her back and written under her reply.
import { parseReminderRequest } from '../../../../shared/behaviors/moments/reminder-parse';

/** Thanks, praise and "I heard you": no reminder is spoken of. */
const NOT_ONE = /(?:你|您)(?:这么?一说)?(?:倒是)?提醒(?:到)?我了(?!吗|么|没)|(?:别(?:喊|叫)了[，,。 ]*)?我?(?:听见|听到)了|不用了[，,。 ]*(?:谢谢|多谢)(?:你|啦|了)?|(?:谢谢?|多亏|感谢|幸亏|听了)(?:你|您)?(?:的)?(?:好心)?提醒|(?:善意|温馨|友情)(?:的)?提醒|提醒得(?:对|好|是)|thanks?(?: you)? for (?:the )?(?:reminder|reminding)|\breminds? me of\b|friendly reminder/giu;

export const OUTRIGHT = /提醒|叫醒|叫(?:我)?起床|闹钟|\bremind(?:er)?s?\b|\bremind|\balarms?\b|\bwake me\b|リマインド|アラーム|起こして/iu;
/** 「一点」 that means "a little" (小声一点、过来一点), not one o'clock. */
const A_LITTLE = /(?<=[声来去些好快慢大小多少高低轻重近远有差再])一点点?(?![钟半整多叫喊前后]|\d|[零一二三四五]?十?[零一二三四五六七八九]分)/gu;
/** The sentence without the 「一点」 that is no hour. */
export const plain = (text: string): string => text.replace(A_LITTLE, ' ');
/** A time or a day, or the shape of one. */
export const WHEN = /[0-9０-９一二两三四五六七八九十]+\s*(?:点|點|时|時|分钟|分鐘|个?小时|時間|分後|号|號)|[0-9]{1,2}[:：][0-9]{2}|半(?:个)?(?:小时|钟头)|刻钟|个钟头|点半|明天|明早|明晚|今晚|今早|后天|下(?:个)?(?:周|星期|礼拜|月)|周[一二三四五六日天末]|星期[一二三四五六日天]|礼拜[一二三四五六天]|每(?:天|晚|早|周|个?星期|礼拜|个?月|年|个?小时|隔)|月底|晚点|到时候|\bat \d|\bin (?:\d+|a|an|half an)\s*(?:sec|min|hour|day|week|bit|while)|\btomorrow\b|\btonight\b|\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b|\b\d{1,2}\s*[ap]\.?m\b|\bnoon\b|\bmidnight\b|\bnext (?:week|month)\b|\bevery (?:day|morning|night|evening|week|month|hour|other)|明日|あした|今夜|今晩|来週|毎(?:日|朝|晩|週|月|時)|曜日|あとで/iu;
/** 「一会儿」「待会儿」 count only beside a wish to be called. */
const SOON = /老时间|同一时间|いつもの時間|等会|待会|一会儿?|过会儿?/u;
/** Calling, urging, nudging, noting, telling. 「叫我」 counts only beside a time or what one is called for (「叫我小王」 is a name). */
const CALLS = /(?:叫|喊)我(?:起|醒|一声|一下)|催(?:我|一下|着我)|敲(?:我|一下)|记(?:个|一下|下)(?:事|着|儿)?(?![住得性忆])|记个事|记得(?:叫|喊|告诉|跟我说)|帮我记|别忘|别让我忘|通知我|吱(?:个|一)声|招呼(?:我)?一?声|告诉我一声|跟我说一声|\b(?:nudge|ping|poke|buzz|notify)\b|\bheads[- ]up\b|don'?t let me forget|\bmake sure i\b|知らせて|通知して|教えて|声(?:を)?かけて/iu;
/** Being told: a wish to be called only beside a time (「告诉我」「tell me a story」 alone is talk). */
const TOLD = /告诉我|跟我说|\b(?:tell|let) me\b/iu;
const CALL_ME = /(?:叫|喊)我(?!们)/u;
/** Asking to be called to do something, with no time in it (she asks for one). 「别忘了我们的约定」「keeps pinging me」 are not this. */
const ASKS_ME = /(?:叫|喊|催|敲|通知|招呼)我(?:起|醒|一声|一下|吃|喝|去)|帮我记|记个事|记(?:个|一下)(?![住得性忆])|吱(?:个|一)声|声(?:を)?かけて|知らせて|通知して|教えて/u;
export const calling = (said: string): boolean => ASKS_ME.test(said) || ((CALLS.test(said) || CALL_ME.test(said) || TOLD.test(said)) && (WHEN.test(said) || SOON.test(said)));
/** Pointing at one without naming it: 「那个」「早上那条」「那声」, それ・あれ・その, "that one". 「那个，……」 is a filler. */
export const POINTS = /那(?:[两几]?[个條条](?:铃)?|声)(?![，,…])|(?:早上|早晨|上午|中午|下午|傍晚|晚上|夜里|一次|每天|点)的?这(?:个|条)|只(?:设|定|记)了?一次的|それ|あれ|その|そっち|あの[^、。]{0,6}(?:の|やつ)|\b(?:that|the)(?: \w+)? one\b/iu;
/** Taking a step back: what was just stopped, skipped or changed is to be as before. */
export const PUT_BACK = /^\s*(?:(?:算了|哎|啊|那|嗯)[，,。 ]*)?(?:还是(?:照常|照旧|留着|别停|别取消|别删|按原来的?)|(?:算了[，, ]*)(?:照常|照旧|留着)|(?:恢复|改回|换回)(?:原来|原样)(?:的|那样)?|别停了|不停了|不取消了|keep it(?: after all)?|put it back|never ?mind,? keep (?:it|that)|やっぱり(?:そのまま|戻して|残して)(?:で)?|元に戻して(?:ください)?)[吧啦了啊呀哦。！!～~.\s]*$/iu;
/** Wanting it after all. Asked about only while a day of one kept is skipped or moved (ear.ts takes). */
export const WANTS_BACK = /还是(?:要|得|叫)|照(?:常|旧)|\bafter all\b/iu;
/** Taking back what was just said, in the usual words. Looked for only while a day of one kept is skipped or moved (ear.ts). */
const RETRACTS = String.raw`(?:就)?当我(?:没说|没讲)|撤销|撤回|收回|把?(?:(?:刚才|刚刚)?那一?次)?(?:给我)?恢复(?:(?:刚才|刚刚)?那一?次|原样)?|我?改主意了|我?反悔了|取消刚才(?:的|那个)?|undo(?: that| it)?|never ?mind(?: that)?|(?:i(?:'ve| have)? )?changed my mind|take (?:that|it) back|scratch that|forget (?:that|i said (?:that|anything))|(?:bring|put) (?:it|that)(?: one)? back|restore (?:it|that)`;
/** Somewhere in the sentence: the model reads it. */
export const RETRACT = new RegExp(RETRACTS, 'iu');
/** The whole sentence is that: the last step is taken back as by the button. */
export const RETRACT_ONLY = new RegExp(String.raw`^\s*(?:(?:算了|哎|啊|那|嗯|呃|等等|ok(?:ay)?|oh|wait|actually)[，,。 ]*)?(?:${RETRACTS})[吧啦了啊呀哦。！!～~.\s]*$`, 'iu');
/** Words that stop, skip, move or change. Said of anything, so by themselves they mean nothing: see touches(). */
export const CHANGES = /改|删|换|挪|推迟|提前|延后|延到|取消|停|关(?:掉|了)|撤(?:掉|了)|不用|不要|算了|跳过|别喊|对调|调一下|先别|别响|不响|响|等我说|照旧|跟[^，。]{0,6}一样|\b(?:skip|cancel|stop|move|change|reschedule|postpone|delete|remove|push|kill|swap|pause|mute|hold off|drop|turn off|same as|turn (?:it|that) off|can go|don'?t want|no longer|anymore)\b|やめ|消して|けして|削除|キャンセル|変えて|変更|ずらし|入れ替え|いらな|止め|とめて|停止|中止|延期|早めて|遅らせ|スキップ|オフに|しなくていい|なくていい|ないで|もういい|休み/iu;
/** "Don't call me for it": this is about reminders by itself. */
export const NOT_CALL = /(?:不用|不要|别|甭)(?:再)?(?:叫|喊|催|通知)(?:我)?(?=了|啦|$|[，。！!])|(?:知らせ|呼ば|起こさ|声(?:を)?かけ)(?:なくて|ないで)|鳴らさないで|\bno need to (?:call|tell|remind|wake|nudge|ping)\b|\b(?:don'?t|stop) (?:call|wak|nudg|ping|notify)\w* me\b/iu;
/** Said right after something was noted or rang: short words that take it back or put it right. */
export const TAKES_BACK = /^[^，。]{0,8}(?:算了|不用了|取消|不对|记错了|说错了|改成|改到|换成|never mind|cancel that|やっぱり)/iu;
/** It reads as something passed on: 【…】, a sender with a time, a date with a clock, or lines that look like a timetable. */
export const FORWARDED = /(?:日程|安排|课表|行程|通知|予定|schedule|agenda)[^\n]{0,4}[:：][ \t]*\n|^[^\n:：，。]{0,8}提醒[:：]\s*\d{1,2}[月/]|^(?![\s\S]*(?:提醒|叫|喊)(?:一下)?我)[^\n]*(?:(?:十一|[0-9两二三四五六七八九十])\s*[点點]|\d[:：]\d{2})[^\n]*(?:\n[^\n]*)*?\n[^\n]*(?:(?:十一|[0-9两二三四五六七八九十])\s*[点點]|\d[:：]\d{2})|【[^】\n]{0,20}】|\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?\s*\d{1,2}[:：]\d{2}|^[^\n:：，。]{1,16}[ \t]+(?:上午|下午)?\d{1,2}[:：]\d{2}(?::\d{2})?[ \t]*\n|(?:^[ \t]*(?:[-*•·]|\d{1,2}[.、)])?[ \t]*(?:\d{1,2}[:：]\d{2}|\d{1,2}[月/]\d{1,2}日?|周[一二三四五六日])[^\n]*\n){1,}[ \t]*(?:[-*•·]|\d{1,2}[.、)])?[ \t]*(?:\d{1,2}[:：]\d{2}|\d{1,2}[月/]\d{1,2}日?|周[一二三四五六日])/mu;

/** Some of what it is about stands in the sentence: two characters of it side by side, or a word of it. */
export function names(said: string, what: string): boolean {
  const text = said.toLowerCase(), about = what.toLowerCase();
  if ((about.match(/[a-z]{3,}/gu) ?? []).some(word => !['the', 'and', 'for', 'with', 'you', 'your', 'time', 'today', 'tomorrow'].includes(word) && new RegExp(`\\b${word}`, 'u').test(text))) return true;
  const han = [...about.replace(/[^\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]/gu, '')];
  return han.length === 1 ? text.includes(han[0]!) : han.some((char, i) => i > 0 && text.includes(han[i - 1]! + char));
}
/** Whether it reads like setting a time to be called: then a read that fails is said so, even if nothing says 提醒. */
export const timedCall = (text: string, now: number): boolean => parseReminderRequest(text, now) !== null || ((WHEN.test(text) || SOON.test(text)) && calling(text));

/** Calling me for something at a time: when nothing comes of such a sentence, it is said so. */
export const callsMe = (text: string): boolean => /(?:叫|喊|催|敲)我(?!们)|\b(?:nudge|ping|wake) me\b|起こして/iu.test(text) && (WHEN.test(plain(text)) || SOON.test(text));

/**
 * The one rule for "is this about a kept reminder", for the door (all that are kept) and for what the model says to stop, skip or change (the one it
 * named): it says 提醒 or 闹钟, or "don't call me", or names it; or a word that stops or changes stands beside a time, a pointing word, or
 * something noted or rung a moment ago.
 */
export const touches = (said: string, whats: readonly string[], recent: boolean): boolean => OUTRIGHT.test(said) || NOT_CALL.test(said) || whats.some(what => names(said, what))
  || (CHANGES.test(said) && (recent || POINTS.test(said) || WHEN.test(plain(said))));

/** Words that sound like stopping or changing something: when such a short sentence is not asked about, she is given the fact that nothing was done. */
export const soundsLikeStop = (text: string): boolean => CHANGES.test(text) || NOT_CALL.test(text) || /别(?:再)?(?:叫|喊)|不需要|免了|\bnever ?mind\b/iu.test(text);

export interface MentionContext {
  /** What the kept reminders are about. */
  readonly kept: readonly string[];
  /** A reminder was noted by the small model, or one rang, a moment ago. */
  readonly recent: boolean;
}

/** 'said': it says so outright (her reply waits a moment for the read); 'maybe': worth a read, nobody waits for it; false: not asked. */
export function speaksOfReminders(text: string, context: MentionContext, now = Date.now()): 'said' | 'maybe' | false {
  const said = text.replace(NOT_ONE, ' ').replace(A_LITTLE, ' ').trim();
  if (!said || said.length > 600) return false;
  if (OUTRIGHT.test(said) || (CALL_ME.test(said) && (WHEN.test(said) || SOON.test(said)))) return 'said';
  if (context.recent && TAKES_BACK.test(said)) return 'said';
  if (parseReminderRequest(said, now) !== null) return 'said';
  if (calling(said)) return 'maybe';
  return context.kept.length && touches(said, context.kept, context.recent) ? 'maybe' : false;
}

/** A line at the top that says the rest is from somewhere else: what follows is not the user asking. */
export const QUOTED = /^\s*[【\[（(]?\s*(?:聊天(?:记录|截图)|消息记录|转发(?:的消息|消息|内容)?|引用|截图|forwarded(?: message)?|screenshot|転送|スクショ|スクリーンショット)\s*[】\]）):：]/iu;
/** A repeat the app cannot keep (only by the day and the week): that once is noted, and it is said so. */
export const NOT_KEPT_REPEAT = /每(?:个)?(?:小时|钟头|月|年)|每隔|一?(?:个)?(?:小时|钟头)一次|[0-9一二两三四]+个?小时一次|[0-9０-９一二三]時間(?:に[0-9一]回)|隔天|隔一天|每(?:两|二|三|几)(?:天|个?星期|周|礼拜)|单周|双周|\bevery (?:hour|month|year|other|two|three|\d+)\b|\b(?:hourly|monthly|yearly|annually|fortnight(?:ly)?|biweekly)\b|毎時|毎月|毎年|時間ごと|日おき|週おき/iu;
/** Whether the sentence names an hour at all ("早上叫我" does not: she asks, she does not make one up). */
export const NAMES_HOUR = /[0-9０-９]|刻钟|[零一二两三四五六七八九十]+\s*(?:点|點|时|時|分|个?小时|个?钟头)|半(?:个)?(?:小时|钟头)|\b(?:noon|midnight|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|half an hour|an hour)\b|[一二三四五六七八九十]+時|正午|一样|same|同じ/iu;
