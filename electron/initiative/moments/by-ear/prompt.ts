// I-317: what the small model is told and given. It gets the time, the next 15 days, the reminders already kept (numbered) and the sentence the user
// typed or said: nothing of hers, of the chat before, of pictures or web pages (electron/brain/she-hears/own-words.ts decides what is the user's).
import type { DayMark } from '../reminder-days';
import { repeatLabel } from '../../../../shared/behaviors/moments/reminder-repeat';

export interface ListedReminder {
  /** R1, R2 …: the only names it may act on. */
  readonly key: string;
  readonly kind: 'rule' | 'once';
  /** The store's own id (never sent). */
  readonly id: string;
  readonly what: string;
  /** A rule's days (0 is Sunday) and time; a single one's moment. */
  readonly days: readonly number[] | null;
  readonly hour: number;
  readonly minute: number;
  readonly dueAt: number | null;
  /** The same one kept under another character (same words, same time): the user's one reminder, shown once and acted on together. */
  readonly twins?: readonly ListedReminder[];
  /** A repeating one: the days to come that do not come as usual. */
  readonly marks?: readonly DayMark[];
}

export const BY_EAR_SYSTEM = `你替一个桌面应用读一句话：用户有没有要应用到时候提醒自己、或者改动已经记着的提醒。只输出一个 JSON，不写别的字。

{"do":[…],"ask":null}

do 里每一项是下面几种之一，没有就空着：
{"op":"add","what":"要做的事，几个字，用用户的语言（英文句子就写英文）","days":[1,3,5],"date":null,"time":"08:00"}  新记一条。重复的写 days（1 是周一，7 是周日，每天就是七个数）；只有一次的 days 写 null，date 写 "YYYY-MM-DD"。用户要记的和已经记着的某一条一样（同一件事、同样的时间和重复）时，照样按 add 写出来（应用自己认得出，不会记两份），不要空着
{"op":"skip","id":"R1","for":"today"}  只有今天这次不要，以后照旧
{"op":"skip","id":"R1","for":"day","date":"YYYY-MM-DD"}  只有某一天那一次不要（明天那次、后天那次、周五那次），以后照旧；date 写那一天
{"op":"unskip","id":"R1","date":"YYYY-MM-DD"}  清单里写着跳过或挪走的某一天，用户又要它照原样响（"那个还是照响""明天那次还是要"）；date 写那一天。清单里有跳过或挪走的，用户说收回的话（"当我没说""撤销吧""我改主意了""never mind"）也是这个。说不清是哪一天才问。一句话停几天（"明后天都不用"）就按天各写一项（"周四周五别叫了"没说每周、以后，是停马上到的这两天，不要 change 掉星期几）
{"op":"stop","id":"R1","for":"forever"}  整条不要了
停和跳过都要写 for，只能是这五个之一："forever"（从此不要："不用…了""以后…""不要了"）、"today"（只今天这一次："今天…"）、"day"（只有另一天的那一次，date 写那一天）、"until"（停到某一天、停一段时间，不是只少某一次）、"unsaid"（只说先停停、歇一下、缓一缓、暂停，没说多久）。任何语言都一样。
{"op":"change","id":"R1","what":null,"from":null,"days":null,"date":null,"time":"21:30"}  改动已有的一条，只写改了的，没改的写 null。要做的事换了、时间不动，就只写 what。只挪重复提醒的某一次时，from 写原来那次的日期，date 写挪到哪天（同一天也写）

ask：用户确实想设或想改，可是缺了非知道不可的（没有说几点、分不清是哪一条、改成什么时候没说），写一句缺什么，do 里不写那一项；其余写 null。

只算用户自己现在要的：转述别人的话、问怎么翻译、抱怨、玩笑、假设、叫别关掉，都不动。在讲一件事或发牢骚时带出的"不用提醒我"（冲着别人、广告、手环、别的应用说的，或只是当时想喊的）不是要停这里记着的。对记着的那一条说"不用提醒了""不要了""别叫了"就是要停或跳过，一定写进 do，不要空着。说到一半改口的，按最后说的算。说了每天、每周、工作日这类的才写 days（"每天早上的闹钟"就是七个数）；只说周几、没说每周的，记一次。what 照用户说的语言、用用户句子里的字，不要翻译。只会按天、按周重复；每月、每年、每小时、隔几天这种，按最近的一次记（days 写 null）。time 用 24 小时制；说了上午下午晚上的照说的，只说了几点没说上午下午的按做那件事平常的时候。连几点都没说（只说了哪天、或只说早上晚上），不要自己定时间：ask 里问几点。`;

const WD = '日一二三四五六';
const pad = (n: number): string => String(n).padStart(2, '0');
export const dayText = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const AHEAD_DAYS = 15;

function mark(one: DayMark): string {
  const [y, m, d] = one.day.split('-').map(Number), day = `${m}月${d}日 周${WD[new Date(y!, m! - 1, d).getDay()]}`, to = one.to === undefined ? null : new Date(one.to);
  return to ? `${day}那次挪到了 ${to.getMonth() + 1}月${to.getDate()}日 ${pad(to.getHours())}:${pad(to.getMinutes())}` : `跳过：${day}`;
}

function line(item: ListedReminder): string {
  const what = item.what.replace(/\s+/gu, ' ').slice(0, 60);
  if (item.kind === 'rule') return `${item.key}：重复，${repeatLabel({ days: item.days!, hour: item.hour, minute: item.minute })}，「${what}」${item.marks?.length ? `（${item.marks.map(mark).join('；')}）` : ''}`;
  const at = new Date(item.dueAt!);
  return `${item.key}：只一次，${dayText(at)} 周${WD[at.getDay()]} ${pad(at.getHours())}:${pad(at.getMinutes())}，「${what}」`;
}

/** `asked`: the app asked something about an earlier sentence of the user's, and this one may be the answer. */
export function byEarInput(now: number, listed: readonly ListedReminder[], text: string, asked: { readonly about: string; readonly question: string } | null = null): string {
  const bare = (words: string): string => words.replace(/<<<|>>>/gu, ' ');
  const before = asked ? `\n刚才用户说过这句话：\n<<<\n${bare(asked.about)}\n>>>\n应用就这句话问过用户：${bare(asked.question)}\n下面是用户接着说的。是在回答的话，连同刚才那句一起办（问停多久时，"以后都不用了"是 forever，"就今天"是 today；明说不记了、别停了才什么都不做）；是另一件完整的提醒（说了做什么、几点），照平常读它、写进 do，不写 other；跟那件事无关，输出 {"do":[],"ask":null,"other":true}。` : '';
  const at = new Date(now);
  const next = Array.from({ length: AHEAD_DAYS }, (_, i) => { const d = new Date(at.getFullYear(), at.getMonth(), at.getDate() + i); return `${dayText(d)} 周${WD[d.getDay()]}${i === 0 ? '（今天）' : i === 1 ? '（明天）' : ''}`; });
  return `现在：${dayText(at)} 周${WD[at.getDay()]} ${pad(at.getHours())}:${pad(at.getMinutes())}\n接下来的日子：${next.join('，')}\n已经记着的提醒：${listed.length ? '\n' + listed.map(line).join('\n') : '没有'}\n${before}\n用户说的话：\n<<<\n${bare(text)}\n>>>`;
}
