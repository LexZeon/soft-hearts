// I-195 / I-309: the user's words that take her alarms away, read locally. The app acts only when one clause plainly says it: a word that takes
// away, said of her alarm (取消她的闹钟 / 闹钟不要了 / 把她的闹钟删掉), or the name alone and then the word alone (她的闹钟，取消). Anything else that
// merely has both words somewhere is left as it is: her turn has the message and her list, and ⟪alarm|done=…⟫ is hers to write.
// docs/claude/2026-12-25-audit-c646-648-cancel.md has the sentences (also the questions for a later small-model trial). Pure.
import { isNaming } from '../moments/call-me';
import { reminderWriteVetoed } from '../moments/reminder-intent';
import { zhNumber } from '../moments/reminder-parse';

const THING_SRC = '(?:闹钟|留心|留的心|留了个心|[她你]自己(?:定|留|记)的|[她你]给自己(?:定|留|记)的?(?:提醒|事|心)?|她的提醒|她定的提醒)';
const THING = new RegExp(THING_SRC, 'u');
const HERS = /[她你]|给自己|留心|留的心|留了个心/u;
/** Words that take away whatever follows them. */
const STRONG = '(?:取消|撤销|撤掉|删掉|删除|去掉|清掉|清空)';
/** Words that only do so when it is plainly hers, or plainly over ("不用闹钟了"). */
const WEAK = '(?:不要|不用|别留|别要|算了)';
const NUM = '(?:\\d{1,2}|[零〇一二两三四五六七八九十]{1,3})';
const ALL = '(?:全部|所有|全都|统统|通通|都|全)';
// What may repeat below has one reading for every stretch: no word that others beside it make up together ("全都" is 全 + 都, "这个" 这 + 个), or a
// phrase repeated 30 times holds the app for minutes (scripts/dev/slow-patterns.mts; tests/slow-words.test.ts).
const ALL_IN_ROW = '(?:全部|所有|统统|通通|都|全)';
/** What may stand between the word and the name without making them about something else. */
const MOD_WORDS = `一下|那些|这些|那|这|刚才|刚刚|之前|现在|[她你]|第\\s*${NUM}\\s*[个条项]|[一两几]个|个|条|${ALL_IN_ROW}|一起|今天|明天|今晚|明早|早上|晚上|上午|下午|中午|${NUM}点半?|自己|定|留|记|设`;
const MOD = `(?:${MOD_WORDS}|的|给自己|什么的|啥的)`;
/** A description of which one ("那个喝水的"), never one that turns the word to another matter. */
const WHICH = '(?:(?!订单|订阅|会员|忘)[^的]){0,10}的';
/** Any row of MOD and WHICH: up to each 的 it is words of MOD and then at most ten others, looked at once and read in one piece. */
const MOD_OR_WHICH = `(?:(?=(?:${MOD_WORDS}|给自己)*${WHICH})[^的]*的)*?(?:${MOD_WORDS}|给自己)*?`;
const FILL = `(?:${MOD_WORDS}|的|什么的|啥的|[呢啊呀嘛吧]|就|也|还是|我|想|要|帮|给|请|麻烦|可以|先)`;
/** After the word that takes hers away: nothing that gives it another object ("闹钟取消订单"). "好不好吗" is read as 好不 + 好吗. */
const DONE = `(?=(?:掉|了|一下|吧|啦|啊|哦|呗|嘛|好吗|行吗|行不行(?!吗)|行不|好不好(?!吗)|好不|可以吗|吗|就好|就行|就是了|谢谢|先|我改主意了|${ALL_IN_ROW})*(?:$|今天|明天|后天|${NUM}点|提醒|叫我|喊我))`;
/** "里叫我起床那条": which of hers, said behind the name. */
const POINTING = '[^，]{0,12}?(?:叫|提醒|喊)[^，]{0,10}?那一?[个条]', POINTED = `(?:${POINTING})?`;
/** Not her alarm but something of an alarm clock. */
const PART_OF_IT = /^的?(?:声音|铃声|响声|震动|功能|说明)|^这个?功能/u;
/** Said right before the name: an alarm clock of a device, never hers. */
const ON_A_DEVICE = /(?:手机|平板|电脑)(?:上面?|里面?)?的?(?:[那这]个)?$/u;

const FORMS: readonly RegExp[] = [
  new RegExp(`(?<verb>${STRONG})(?:一下|掉|了)?${MOD_OR_WHICH}(?<thing>${THING_SRC})`, 'gu'),
  new RegExp(`(?<weak>${WEAK})(?:${MOD})*?(?<thing>${THING_SRC})`, 'gu'),
  new RegExp(`(?<thing>${THING_SRC})${POINTED}(?:的事)?(?:${FILL}|能不能|可不可以|能)*?(?<verb>${STRONG}${DONE}|(?:不要|不用|别留|别要)(?=(?:叫我|叫醒我|定)?了|吧|$)|算了)`, 'gu'),
  // "取消喝水闹钟": a few words that say which one, with nothing after the name that turns it to another matter.
  new RegExp(`(?<verb>${STRONG})(?:一下|掉|了)?(?:(?!订单|订阅|会员|忘|响)[^的了着过时后把]){1,4}(?<thing>闹钟)${DONE}`, 'gu'),
  // The pointing holds any words, so a row of them has no single reading: at most two in one clause, more than anybody says of one alarm.
  new RegExp(`把[^把]{0,20}?(?<thing>${THING_SRC})(?:里|中|上面|${FILL})*?(?:${POINTING}(?:里|中|上面|${FILL})*?){0,2}?(?<verb>${STRONG}|不要了|不用了)`, 'gu'),
];

/** The word alone, its object named before it. */
const BARE = new RegExp(`^(?:${FILL})*(?:${STRONG}(?:掉|了|一下|吧|啦|啊|${ALL_IN_ROW})*|(?:不要|不用|别要)(?:了|吧)+|算了吧?)$`, 'u');
const TOPIC = new RegExp(`${THING_SRC}(?:的事|那个)?(?:别响了)?[呢啊吧嘛呀]?$`, 'u');
/** A clause that only says which one, or how many. */
const POINTER = new RegExp(`(?:那一?[个条](?:闹钟|提醒)?|^(?:就)?第\\s*${NUM}\\s*[个条项](?:闹钟|提醒)?)[吧啊呀]?$`, 'u');
const MORE = new RegExp(`^(?:就)?(?:第\\s*${NUM}\\s*[个条项](?:闹钟|提醒)?|${ALL})(?:吧|了|啦|取消|删掉|不要了)*$`, 'u');

const NEGATED = /(?:别|不要|不用|没让你|不是让你|不是要|不是|不想(?:让你)?|甭|无需|不需要|不必|不许|不准|(?<!能)不能|(?<!可)不可以|没有|(?<!有)没)(?:再|去|急着|给我|帮我|随便|老是?|总是?|让你|你|全部|全|都|所有)*(?:把[^把]{0,14})?$/u;
const ASKING = /怎么|如何|为什么|为啥|是不是|有没有|要不要|谁让|谁叫/u;
const ASKED_AFTER = /^[^，]{0,4}?(?:了(?:吗|么|没)|没有?$)/u;
const ASK = /(?<![别用要])(?:提醒(?:一下)?我|叫我|叫醒我|喊我)/u;
const WHEN = new RegExp(`今天|明天|后天|今晚|明早|早上|晚上|上午|下午|中午|${NUM}\\s*(?:个)?(?:小时|分钟|点|分)半?|[之以]?后|记得|一下|帮我|[去要也再你我]`, 'gu');

/** "提醒我取消闹钟": the words are what the user wants to be reminded of. With something else to be reminded of first, only "把…" or "她的" parts them. */
function reminded(clause: string, at: number, form: string): boolean {
  const ask = ASK.exec(clause);
  if (!ask || ask.index >= at || isNaming(clause, ask.index)) return false;
  const from = ask.index + ask[0].length, hold = clause.indexOf('把', from), until = hold >= 0 && hold < at + form.length ? hold : at;
  const between = clause.slice(from, Math.max(from, until)).replace(WHEN, '');
  return !between || !(hold >= 0 || /[她你]/u.test(form));
}

/** "提醒我买个闹钟" is about the user's reminder; "她叫我起床的闹钟" only says which of hers. */
function askedFor(clause: string): boolean {
  const ask = ASK.exec(clause);
  return !!ask && !isNaming(clause, ask.index) && !/她/u.test(clause.slice(0, ask.index));
}

function takesAway(clause: string): boolean {
  for (const form of FORMS) {
    for (const match of clause.matchAll(form)) {
      const at = match.index ?? 0, words = match[0], groups = match.groups!;
      const after = clause.slice(at + words.length), nameEnd = at + words.indexOf(groups.thing!) + groups.thing!.length;
      if (PART_OF_IT.test(clause.slice(nameEnd))) continue;
      if (ON_A_DEVICE.test(clause.slice(0, at + words.indexOf(groups.thing!)))) continue;
      if (groups.weak && !HERS.test(words) && !/^(?:叫我|叫醒我)?[了吧啦]/u.test(after)) continue;
      const verb = groups.verb ?? groups.weak!, verbAt = groups.weak ? at : at + words.lastIndexOf(verb);
      const before = clause.slice(0, verbAt);
      const then = clause.slice(verbAt + verb.length);
      if (NEGATED.test(before) || ASKING.test(before) || ASKED_AFTER.test(then) || then.startsWith('的')) continue; // "删掉的闹钟" tells which, not what to do
      if (reminded(clause, at, words)) continue;
      return true;
    }
  }
  return false;
}

/** The message in clauses; a space after a word that wants an object does not end one. */
function clausesOf(message: string): string[] {
  return message.replace(new RegExp(`(${STRONG}|把|的|[她你])\\s+`, 'gu'), '$1')
    .split(/[，,。.!！?？;；、~～…\s]+|然后|顺便|另外|还有|同时|并且/u).filter(Boolean);
}

/** The clauses that say it, or [] when none does. */
function saying(clauses: readonly string[]): string[] {
  const out = new Set<number>();
  clauses.forEach((clause, i) => {
    if (takesAway(clause)) out.add(i);
    else if (BARE.test(clause)) {
      let j = i - 1;
      while (j >= 0 && POINTER.test(clauses[j]!) && !THING.test(clauses[j]!)) j--;
      if (j >= 0 && TOPIC.test(clauses[j]!) && !askedFor(clauses[j]!) && !NEGATED.test(clauses[j]!) && !ON_A_DEVICE.test(clauses[j]!.split(THING)[0]!)) for (let k = j; k <= i; k++) out.add(k);
    }
  });
  for (const i of [...out]) for (let j = i + 1; j < clauses.length && MORE.test(clauses[j]!); j++) out.add(j);
  return [...out].sort((a, b) => a - b).map(i => clauses[i]!);
}

// "都不用早起了" is not "all of them": the word after 都 ends there, or says the alarm.
const EVERY = new RegExp([`${ALL}(?:给我|帮我|给)?(?:${STRONG}|不要|不用)(?=(?:掉|了|吧|啦|啊|一下|谢谢|吗)*(?:$|${THING_SRC}|[她你]的))`, `${STRONG}(?:了|掉|一下)?[她你]?的?(?:全部|所有)`, `(?:全部|所有)的?(?:[她你]的?)?${THING_SRC}`,
  `^(?:就)?${ALL}(?:吧|了|啦|取消|删掉|不要了)*$`].join('|'), 'u');
const NTH = new RegExp(`第\\s*(${NUM})\\s*(?:个|条|项)`, 'u');

/** "取消她的闹钟" / "她给自己留的心不要了" / "把她的闹钟都取消": null when the message does not plainly take her alarms away. */
export function parseAlarmCancel(text: unknown): { which: number | 'all' | 'any' } | null {
  const message = typeof text === 'string' ? text.slice(0, 400) : '';
  if (!THING.test(message)) return null;
  // Words only quoted or passed on are not the user taking anything away.
  if (reminderWriteVetoed(message, [new RegExp(`${STRONG}|${WEAK}`, 'u')])) return null;
  const clauses = saying(clausesOf(message));
  if (!clauses.length) return null;
  if (clauses.some(clause => EVERY.test(clause))) return { which: 'all' };
  for (const clause of clauses) {
    const nth = NTH.exec(clause), n = nth ? zhNumber(nth[1]!) : NaN;
    if (n >= 1) return { which: n };
  }
  return { which: 'any' };
}

const SAID_HERS = /她|你(?:自己)?(?:定|留|记|设)?的|给自己|留了?的?个?心/u;
/** Takes an alarm away without saying it is hers: the user may well mean a reminder of their own ("把八点的闹钟取消"). */
export function alarmNotSaidHers(text: unknown): boolean {
  return !!parseAlarmCancel(text) && !SAID_HERS.test(String(text));
}

/** The clauses that take hers away, and the rest of the message's. */
export function alarmCancelClauses(message: string): { said: string[]; others: string[] } {
  const all = clausesOf(message), said = saying(all);
  return { said, others: all.filter(clause => !said.includes(clause)) };
}

const ASKS = /提醒(?:一下)?我|叫我|叫醒我|喊我/u;
/** Where what the user asks for ends and taking hers away begins, said in one breath. */
const JOINS = /顺便|另外|还有|同时|并且/u;
const AWAY = /(?:把|取消|撤销|撤掉|删掉|删除|去掉|清掉|清空)(?=[她你])/u;
const CANCEL = new RegExp(`${STRONG}|${WEAK}`, 'u');
/** "…叫我的那个" says which of hers, not what to be reminded of. */
const POINTS = /(?:提醒|叫醒?|喊)(?:一下)?我.{0,12}那一?[个条](?:闹钟|提醒)?(?:取消|撤掉|删掉|删除|去掉|不要了|不用了)?[吧了]*$/u;
/** Glued behind the name: still about hers ("里叫我…"), or asking for nothing ("不要她的闹钟叫我"). */
const STILL_HERS = /^(?:里|中|上面)|^(?:提醒|叫醒?|喊)(?:一下)?我(?:起床)?[了吧啊]*$/u;

/** One stretch of the message: what of it can still be the user's own request. */
function besidesIn(part: string): string {
  const names = Array.from(part.matchAll(new RegExp(THING.source, 'gu')));
  const last = names.pop();
  if (!last) return POINTS.test(part) ? '' : part;
  const ask = ASKS.exec(part), from = ask ? ask.index + ask[0].length : 0;
  if (ask && last.index >= from) { // the reminder is asked for first
    if (!CANCEL.test(part.replace(/(?:不要|别|不用)忘/gu, ''))) {
      // Its own words name an alarm clock ("提醒我带上闹钟"), unless they are a description of one of hers.
      const before = part.slice(0, last.index);
      if (!/那一?[个条]?$/u.test(before) && !(/^[叫喊]/u.test(ask[0]) && before.endsWith('的'))) return part;
    } else {
      const tail = part.slice(from), joined = JOINS.exec(tail), away = AWAY.exec(tail);
      if (joined) return part.slice(0, from + joined.index);
      if (away && tail.slice(0, away.index).replace(/记得|去|要|也|再/gu, '')) return part.slice(0, from + away.index);
    }
  }
  const after = part.slice(last.index + last[0].length).replace(/^(?:以后|之后)/u, '');
  return ASKS.test(after) && !STILL_HERS.test(after) && !POINTS.test(after) ? after : '';
}

/**
 * A message that takes hers away, without the words that do it: what is left is still read for the user's own reminders ("取消她的闹钟，
 * 三点提醒我交报告"). Words that are only quoted or passed on leave nothing to read (judged on the whole message, before its lead-in could be
 * left out). Null: the message takes nothing of hers away.
 */
export function besidesAlarmCancel(text: unknown): string | null {
  if (!parseAlarmCancel(text)) return null;
  if (reminderWriteVetoed(String(text), [ASKS])) return '';
  return String(text).split(/([，,。.!！?？;；、\s]+|然后)/u).map(besidesIn).join('');
}
