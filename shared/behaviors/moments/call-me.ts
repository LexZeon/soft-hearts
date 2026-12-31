// "叫我" / "喊我": asking to be called at a time (八点叫我, 叫我起床) or saying what to call the user (叫我哥哥, 别叫我宝贝了, 他们喊我老大)?
// The one judge for typed words, spoken words and the alarm-cancel reader: a use that is not a request is blanked before anything reads the
// message, so it neither notes nor cancels. When in doubt it is not a request. Sentences: tests/fixtures/call-me-exam.ts. Pure.
import { blankPairs } from './reminder-quotes';

const NUM = '(?:\\d{1,3}|[零〇一二两三四五六七八九十]{1,3})';
const TIME_SRC = `(?:过?${NUM}\\s*(?:个半?\\s*|半\\s*)?(?:分钟|小时|钟头|刻钟|秒钟?)|半\\s*(?:个\\s*)?(?:小时|钟头)|半\\s*分钟|(?<![别用要必需])[晚迟]一点儿?|${NUM}\\s*(?:点(?:半|一刻|三刻|${NUM}分?)?|[:：]\\d{1,2})`
  + '|今天|今晚|今早|明天|明早|明晚|后天|凌晨|早上|早晨|清早|上午|中午|下午|傍晚|晚上|夜里|半夜|等一?下|等会儿?|一会儿?|待会儿?|过会儿?|[晚迟]点儿?)(?:以后|之后|后)?';
const TIME = new RegExp(TIME_SRC, 'u');
/** A clock, a span, "等会儿" or a day ahead: with one of these, whatever follows "叫我" is something to do unless it is a name. A bare
 *  "今天 / 晚上" is not enough ("今天叫我寿星"). */
const DUE = new RegExp(`${NUM}\\s*(?:个)?半?\\s*(?:分钟|分|秒|小时|钟头|刻钟|点|[:：]\\d)|半\\s*(?:个)?\\s*(?:小时|钟头)|明天|明早|明晚|后天|等一?下|等会儿?|一会儿?|待会儿?|过会儿?|[晚迟]一?点儿?`, 'u');
/** What to call someone, not something to do: the name has to be where the phrase ends ("叫我宝宝喂奶 / 小组开会 / 奶奶家吃饭" are things). */
const END_OF_NAME = '(?=$|[\\s吧啦啊呀嘛好就也行哦喔呗哈咯噢哟吗么]|可以|别|不要|不然)';
const NAMES = ['宝(?:贝|宝)?', '亲爱', '心肝(?:宝贝)?', '乖乖?', '老(?:公|婆|大(?:哥)?|板|师|[赵钱孙李王张刘陈杨黄周吴])', '小(?![睡心声跑组])[\\u4e00-\\u9fff]{1,2}', '阿[\\u4e00-\\u9fff]{1,2}',
  '[哥姐爸妈爹叔舅您]', '爷爷', '奶奶', '弟弟', '妹妹', '主人', '师傅', '师父', '大小姐', '大人', '大王', '女王', '女神', '男神', '公主', '王子', '陛下', '少爷', '小姐', '先生', '女士',
  '队长', '船长', '学[长姐弟妹]', '.{1,2}(?:长|总|哥|姐)', '前辈', '笨蛋', '傻瓜', '寿星', '名字', '全名', '小名', '大名', '昵称', '外号', '([\\u4e00-\\u9fff])\\1'];
/** A question about what to call ("叫我什么好") or an English name needs no such end. */
const NAME = new RegExp(`^(?:(?:${NAMES.join('|')})(?:儿|的|娘|大人|同学|同志)?${END_OF_NAME}|什么|啥|怎么(?:办|活|好)|[A-Za-z]+$)`, 'u');
/** "从明天开始叫我组长", "明天起叫我…": from then on, so a name. */
const FROM_NOW_ON = /开始|^从|(?<![钟时])起$|(?<![钟时天点])以后$/u;
/** "温柔一点叫我" is how to call, not one o'clock. */
const A_BIT = /(温柔|大声|小声|轻|乖|快|慢|甜|认真|凶|软|亲热|声音[大小])一点/gu;
/** Where a second thing starts inside one clause: what follows is not part of this "叫我". */
const NEXT_THING = new RegExp(`然后|顺便|另外|还有|同时|并且|所以|提醒|取消|(?<=.)把|(?:${TIME_SRC})[^叫喊提]{0,4}(?:提醒|叫醒?|喊)(?:一下)?我`, 'u');
const TIMES = new RegExp(TIME_SRC, 'gu');
/** Words that say "when it is time" without a clock. */
const CUE = /有空|有消息|忙完|(?:睡|考试|开?会|饭)前|起床|饭点|午夜|零点|周[一二三四五六日天末]|(?:星期|礼拜)[一二三四五六日天]|[月年]底|过年|那天|记得|到时候|到点|时间到|点了|好了|完了|结束|到站|到家|到了|的时候|提前|准时|别忘|有事|.(?:以后|之后)/u;

const CALL = /叫醒我|叫我|喊我/u;
const TRIGGERS = /提醒(?:一下)?我|叫醒我|叫我|喊我/gu;
const CLAUSE_BREAK = /[,，。.!！?？;；、~～…]/u;
const NEGATED = /(?:别|不要|不用|不必|无需|请勿|甭|不许|不准|没让你)(?:在|再|老是?|总是?|一直|随便|来)*$/u;
const CALL_THAT = /(?:这么|那么|这样|那样)$/u;
/** Someone else does the calling: "他们喊我…", "老板八点叫我开会". Kin said to her face ("姐姐八点叫我") is not in the list. */
const SOMEONE_ELSE = /(?:(?<!其)他|她|它|大家|别人|人家|有人|朋友|同事|同学|邻居|室友|老板|领导|老师|客户|妈妈|爸爸|[我他她]的?(?:妈|爸|哥|姐|弟|妹|老公|老婆|对象))们?(?:都|也|总是?|老是?|一直|平时|以前|经常|喜欢|爱|就|会|在|又|还|说|让)*[^我你]{0,2}$/u;
/** Already happened, asked about, or not done: "刚才是你叫我吗", "谁叫我", "你怎么不叫我". */
const NOT_ASKING = /(?:(?:刚才|刚刚|昨天|昨晚|上次)(?:是)?(?:你|谁|有人)?(?:在)?|谁|为什么|为啥|干嘛|怎么|听见你?|听到你?|没有?|不(?!用|要|然|过))$/u;

const HALF_HOUR = '半\\s*(?:个\\s*)?(?:小时|钟头)';
/**
 * The minutes of a clock where times stand in a row, with one reading for every row of digits: all of them, or all but the last three when the next
 * number needs those (or the 一 of 一会儿), and "三十半小时" is one span. With any split allowed a time repeated 20 times holds the app (scripts/dev/slow-patterns.mts).
 */
export const MINUTES_IN_ROW = `(?:${['\\d', '[零〇一二两三四五六七八九十]'].map(d => `${d}{1,3}(?:(?!${d}|${HALF_HOUR})|(?=${d}{3}(?!${d})|一会))`).join('|')})`;
const TIME_IN_ROW = TIME_SRC.replace(`${NUM}分?)?`, () => `${MINUTES_IN_ROW}分?)?`)
  .replace('[:：]\\d{1,2}', () => `[:：]\\d(?:(?=\\d{0,3}(?!\\d))|\\d(?:(?!\\d|${HALF_HOUR})|(?=\\d{3}(?!\\d))))`);
const POINTED_AWAY = new RegExp(`^(?:起床|起来)?的那一?[个条](?:(?:${TIME_IN_ROW})的?)*(?:闹钟|提醒)?[，,]?\\s*(?:就|也|帮我|给我)?(?:取消|撤销|撤掉|删掉|删除|删了|去掉|不要了|不用了)`, 'u');
const ENDING = /^(?:(?:吧|哦|喔|啊|呀|哈|呗|啦|噢|嘛|咯|哟|吗|么|好不好|好吗|可以吗|可以不|行吗|行不行|就行|就好|一下|一声|下|声|了)\s*)*$/u;
const LEADING = /^(?:\s|一下|一声|一起|时间|先|再|早点儿?|按时|准时|提前|帮我)+/u;
/** What one is woken or called to do. Verbs that also start a name ("吃货", "睡神", "学长", "老大") take their object. */
const DOING = new RegExp('^(?:吃(?!货)|喝|睡(?!神|美)|休息|下(?:班|课|单|楼|车|载|线|播|锅)|上(?:课|班|线|号|车|楼|厕所|药|床)|出(?:门|发|去)|走(?!$)|开(?!心|朗)|停|翻|上闹钟'
  + '|学(?:习|车|单词)|打(?!工人)|发(?:消息|邮件|快递|工资|朋友圈|红包|周报)|关|收|拿|取|交|写|做|看|回|给|去|要|该|得|别(?!名|字)|记|带|买|洗|晾|遛|背|练|跑|锻炼|运动|站|动'
  + '|订|抢|追|签|换|充|浇|喂|接|送|查|还(?:书|钱|款|伞)|缴|付|刷|复习|预习|读|弹|画|整理|打扫|扔|倒|煮|蒸|直播|集合|面试|考试|挂号|点外卖|参加|报名|提交|准备|检查|确认|联系|预约|继续|把|下?楼'
  + '|删|清|撤|健身|瑜伽|冥想|活动|敷|拖|捞|切|炒|熬|盛|烤|热(?:菜|饭|奶)|晒|擦|铺|叠|剪|卸|护肤|扫|装|修|改|试|搬|收工|干(?:活|饭)|办|弄|搞|领|续|填|传|寄|退|赶|进组|到场)', 'u');
/** Under "别叫我", only these are taken as a call that is taken back; "别叫我看恐怖片" is not about a reminder. */
const DAILY = /^(?:吃(?!货)|喝|睡(?!神|美)|去|上班|上课|下班|出门|开会)/u;
const NO_NEED = /(?:不用|不必|无需|甭)(?:再|来)?$/u;
const QUESTION = /哪|怎么|什么|干嘛/u;

interface Clause { readonly start: number; readonly end: number }

function clauseOf(plain: string, at: number): Clause {
  let start = at, end = at;
  while (start > 0 && !CLAUSE_BREAK.test(plain[start - 1]!)) start--;
  while (end < plain.length && !CLAUSE_BREAK.test(plain[end]!)) end++;
  return { start, end };
}

function asksToBeCalled(message: string, plain: string, at: number, word: string): boolean {
  const clause = clauseOf(plain, at), head = plain.slice(clause.start, at).trim();
  const tail = message.slice(at + word.length, clause.end), next = tail.search(NEXT_THING);
  const rest = (next < 0 ? tail : tail.slice(0, next)).replace(/[「」『』“”‘’"']/gu, '').trim();
  const said = message.replace(A_BIT, '$1');
  // "要不要八点叫我起床了" asks whether; it asks for nothing to be noted.
  if (CALL_THAT.test(head) || (/(?<!不)要不要(?!紧)/u.test(head) && /了(?:吗|吧|啊|呢|呀)?$/u.test(rest))) return false;
  const bare = rest.replace(TIMES, '').replace(LEADING, '').trim();
  const action = /起床|起来|起身/u.test(rest) || (DOING.test(bare) && (TIME.test(said) || !QUESTION.test(bare)));
  // "不用八点叫我了": with 了 behind it, a time between the negation and the word still takes it back.
  if (NEGATED.test(head) || ((ENDING.test(rest) || rest.startsWith('了')) && !head.includes('要不要') && NEGATED.test(head.replace(TIMES, '')))) {
    // "别叫我了让我睡": 了 right behind the word takes the calling back, whatever follows.
    const takenBack = ENDING.test(rest) || rest.startsWith('了') || /起床|起来|起身/u.test(rest) || (action && (DAILY.test(bare) || NO_NEED.test(head) || TIME.test(said)));
    if (!takenBack) return false;
    // "别叫我了，叫我阿明就行": the next clause says what to call instead.
    const next = /^[,，。.!！;；、\s]*(?:要)?(?:叫|喊)我(?![也都就又])/u.exec(plain.slice(clause.end));
    return !next || asksToBeCalled(message, plain, clause.end + next[0].length - 2, '叫我');
  }
  const who = head.replace(TIMES, '').replace(/(?:记得|到时候|到点|时间)+/gu, '').trim();
  if (SOMEONE_ELSE.test(who) || NOT_ASKING.test(who) || /^(?:了|过|的)/u.test(rest)) return false;
  // "那个叫我起床的人"; "叫我起床的那个取消掉" points at one already kept.
  if (/^(?:起床|起来)?的(?:那|人|声)/u.test(rest) && !POINTED_AWAY.test(tail) && !/(?:取消|撤销|撤掉|删掉|删除|去掉)(?:一下|掉)?$/u.test(head)) return false;
  if (action || word === '叫醒我') return true;
  if (!ENDING.test(rest) && !TIME.test(rest.slice(0, 2))) {
    // "八点叫我磨咖啡": no list holds every thing one gets called for, so with a due time only a name is left out.
    return (DUE.test(head.replace(A_BIT, '$1')) || DUE.test(rest.slice(0, 2))) && !NAME.test(bare) && !FROM_NOW_ON.test(head);
  }
  return TIME.test(said) || CUE.test(message) || /了$/u.test(who); // "水开了叫我"
}

/** The message with every "叫我 / 喊我" that asks for nothing blanked (same length): the clause it is in, up to any "提醒" or "取消" after it. */
export function withoutNaming(message: string): string {
  const plain = blankPairs(message);
  let out = message, asking = -1, kept = -1;
  for (const match of plain.matchAll(TRIGGERS)) {
    const at = match.index ?? 0, word = match[0];
    if (at < asking) continue; // words of a reminder already asked for ("提醒我叫我弟起床")
    // What is already blanked is gone for the next one's lead-in too.
    const live = blankPairs(out), clause = clauseOf(live, at), head = live.slice(clause.start, at).trim();
    if (!CALL.test(word) || asksToBeCalled(out, live, at, word)) {
      // Words of a reminder run to the end of the clause; a bare call does not swallow a second thing said after it.
      if (!NEGATED.test(head)) asking = clause.end;
      kept = at;
      continue;
    }
    const more = live.slice(at + word.length, clause.end).search(NEXT_THING);
    // A connector goes with the blanked part, so it does not end up in the next reminder's words.
    const joint = more < 0 ? '' : /^(?:然后|顺便|另外|还有|同时|并且|所以)/u.exec(live.slice(at + word.length + more, clause.end))?.[0] ?? '';
    const end = more < 0 ? clause.end : at + word.length + more + joint.length;
    // Only from after an earlier "提醒 / 取消" or connector: "八点那个提醒取消叫我哥哥" keeps its cancel.
    const before = Array.from(live.slice(clause.start, at).matchAll(/提醒(?!一下我|我)|取消|然后|顺便|另外|所以/gu)).pop();
    // Nor what an earlier call in this clause asks ("不用叫我吃药了叫我哥哥").
    const start = kept >= clause.start ? at : before ? clause.start + before.index + (/提醒|取消/u.test(before[0]) ? before[0].length : 0) : clause.start;
    out = out.slice(0, start) + ' '.repeat(end - start) + out.slice(end);
  }
  return out;
}

/** Does the "叫我 / 喊我" starting at or just after `from` ask for nothing? */
export function isNaming(message: string, from: number): boolean {
  const call = CALL.exec(message.slice(from));
  return !!call && !asksToBeCalled(message, blankPairs(message), from + call.index, call[0]);
}

/** "别叫了，吵死了" is said to a noise, not about a reminder: no 我, no alarm or reminder named, no time. */
export function isHushing(phrase: string, message: string): boolean {
  return /^(?:别|不要)再?(?:叫|喊)了$/u.test(phrase) && !TIME.test(message) && !CUE.test(message) && !/提醒|闹钟/u.test(message);
}
