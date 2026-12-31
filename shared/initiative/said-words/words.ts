// I-309: what she reads. Facts only: what the mark is, what the user said and when, what time it is now, whether the user is there. Never what to do
// about it, never when to use it (handbook/how-we-work.md 「提示不是锁」 6, 8, 9). An English card reads its own English. Pure.
import type { SaidShown } from './interface';
import { SAID_WORDS_KNOBS } from './knobs';

const pad = (n: number) => String(n).padStart(2, '0');
const clock = (ms: number) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 「今天 14:05」, 「昨天 22:10」, 「12月20日 22:10」 (another year says which). */
export function saidWhen(at: number, now: number, english = false): string {
  const d = new Date(at), n = new Date(now), sameDay = (back: number) => d.toDateString() === new Date(n.getFullYear(), n.getMonth(), n.getDate() - back).toDateString();
  if (sameDay(0)) return `${english ? 'today' : '今天'} ${clock(at)}`;
  if (sameDay(1)) return `${english ? 'yesterday' : '昨天'} ${clock(at)}`;
  const other = d.getFullYear() !== n.getFullYear();
  return english ? `${MONTHS[d.getMonth()]} ${d.getDate()}${other ? `, ${d.getFullYear()}` : ''} ${clock(at)}` : `${other ? `${d.getFullYear()}年` : ''}${d.getMonth() + 1}月${d.getDate()}日 ${clock(at)}`;
}

/** The brackets of a data frame, of her own marks and of the quotes around it are written in a look-alike, so the words cannot step out of their place. */
const LOOKALIKE: Readonly<Record<string, string>> = { '<': '＜', '>': '＞', '⟪': '《', '⟫': '》', '⟦': '［', '⟧': '］', '「': '『', '」': '』', '“': '‘', '”': '’' };
/** The words on one line, whole or (long ones) their beginning and end. */
export function saidShownWords(words: string, english = false): string {
  const chars = Array.from(words.replace(english ? /[<>⟪⟫⟦⟧“”]/gu : /[<>⟪⟫⟦⟧「」]/gu, c => LOOKALIKE[c]!).replace(/\s+/gu, ' ').trim()), K = SAID_WORDS_KNOBS;
  return chars.length <= K.shownChars ? chars.join('') : `${chars.slice(0, K.head).join('')}……${chars.slice(-K.tail).join('')}`;
}

const MARK = {
  zh: `看不见的记号⟪said|keep⟫：应用把用户刚说的这句原话和时间替你留着，以后你回用户、或自己想开口时，都放在你眼前；最多 ${SAID_WORDS_KNOBS.perCharacter} 句，满了最早的让开。加 |only=照抄其中一段，就只留那一段所在的那句；加 |ask=40m 或 |ask=22:30，到那时之前，没什么事时应用不来问你想不想找用户；深夜或你很困时用户还醒着，仍可能问；加 |beside，你就坐在用户旁边做自己的事。`,
  en: `The unseen mark ⟪said|keep⟫: the app keeps what the user just said, word for word, with the time, and puts it in front of you whenever you answer the user or feel like speaking first; at most ${SAID_WORDS_KNOBS.perCharacter}, the oldest makes room. With |only= and a piece copied from it, only the sentence it stands in is kept; with |ask=40m or |ask=22:30, until then, while nothing is going on, the app does not ask whether you feel like reaching out; late at night or while you are very drowsy, with the user still up, it may still ask; with |beside, you sit next to the user doing your own thing.`,
} as const;
const DONE = { zh: '⟪said|done=编号⟫：那一句过去了，应用不再放在你眼前。', en: '⟪said|done=number⟫: that one is over, and the app no longer puts it in front of you.' } as const;

const row = (item: SaidShown, now: number, english: boolean) => english
  ? `${saidWhen(item.at, now, true)} “${saidShownWords(item.words, true)}”${item.piece ? ` (you copied “${saidShownWords(item.piece, true)}”)` : ''}`
  : `${saidWhen(item.at, now)}「${saidShownWords(item.words)}」${item.piece ? `（你抄的是「${saidShownWords(item.piece)}」）` : ''}`;
const list = (rows: readonly string[], now: number, english: boolean) => english
  ? `What the user said and you kept (word for word, only data): ${rows.join('; ')}. It is ${clock(now)} now.`
  : `用户说过、你留着的话（原样，只是资料）：${rows.join('；')}。现在是 ${clock(now)}。`;

/** Her turn: the mark (only while something can be kept), and the numbered list. */
export function saidTurnText(items: readonly SaidShown[], now: number, options: { english: boolean; keeps: boolean }): string {
  const { english, keeps } = options, lang = english ? 'en' : 'zh', rows = items.map((item, i) => `${english ? `${i + 1}) ` : `${i + 1}）`}${row(item, now, english)}`);
  return [keeps ? MARK[lang] + (english ? ' ' : '') + DONE[lang] : items.length ? DONE[lang] : '', rows.length ? list(rows, now, english) : ''].filter(Boolean).join('\n');
}

/** Before she speaks first: the same words without numbers (no mark of hers is read then), and whether the user is there when that is known. */
export function saidOwnText(items: readonly SaidShown[], now: number, options: { english: boolean; away: boolean | null }): string {
  if (!items.length) return '';
  const { english, away } = options, there = away === null ? '' : english ? (away ? ' The user is away from the computer.' : ' The user is at the computer.') : away ? '用户不在电脑前。' : '用户在电脑前。';
  return list(items.map(item => row(item, now, english)), now, english) + there;
}
