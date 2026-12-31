// I-317: a belt on what the small model says to do. It once answered 「我明天三点才能睡」 with "stop 吃药". What stops, skips or changes a kept reminder
// passes the same rule as the door (touches()); new words for one need it named or pointed at; a new one needs a wish to be called or noted, unless
// it answers what the app asked. Unclear for how long, two of one name, or one stopped and the new one unnoted: nothing is done, and she asks. Pure.
import { parseReminderRequest } from '../../../../shared/behaviors/moments/reminder-parse';
import type { EarAnswer, EarOp } from './answer';
import type { ListedReminder } from './prompt';
import { OUTRIGHT, POINTS, calling, names, touches } from './mention';

function justified(op: EarOp, said: string, asked: boolean, recent: boolean, now: number): boolean {
  if (op.op === 'unskip') return true; // it only rings more
  if (op.op === 'add') return asked || OUTRIGHT.test(said) || calling(said) || parseReminderRequest(said, now) !== null;
  if (op.op === 'change' && op.what) return OUTRIGHT.test(said) || POINTS.test(said) || names(said, op.target.what);
  return touches(said, [op.target.what], recent);
}

export const EAR_ASK_HOW_LONG = '要停多久？只停今天那次，还是整条停掉？';
export const EAR_ASK_WHICH = '同名的不止一条，停哪一条？';
/** "For now" in so many words, with nothing saying how long: asked even if the model took it as for good. */
const FOR_NOW = /暂停|先停|歇一|缓一缓|一時停止|一旦止め|しばらく|ちょっと(?:止め|休)|\bpause\b|\bhold off\b/iu;
const HOW_LONG = /今天|今晚|今早|明天|这次|那次|整条|以后|从此|永远|彻底|一直|全部|都|今日|明日|もう|ずっと|これから|\b(?:today|tonight|tomorrow|forever|for good|anymore|this time)\b/iu;
const ALL_OF_THEM = /都|全|两|俩|一起|ぜんぶ|両方|\b(?:both|all|every)\b/iu;
export const EAR_ASK_WHOLE = '新的那条还没弄清，旧的先没动';

export const EAR_ASK_ALL = '是全部都停，还是只停哪一条？';
const AT_AN_HOUR = /[0-9０-９一二两三四五六七八九十]+\s*[点點时時]|\d[:：]\d{2}|\d\s*[ap]\.?m\b|\b(?:noon|midnight)\b/iu;
const PART_OF_DAY = /早上|早晨|上午|中午|下午|傍晚|晚上|夜里|睡前|\b(?:morning|afternoon|evening|night)\b/iu;

/**
 * 「明天别响了」 with more than one that would ring, none named and not "all": nobody can tell which, so it is asked. One picked by the model is
 * let through when something in the words can have pointed at it (a time, 「那个」, one that just rang).
 */
function whichUnsaid(stops: readonly Extract<EarOp, { op: 'skip' | 'stop' }>[], listed: readonly ListedReminder[], said: string, recent: boolean, now: number): boolean {
  if (!stops.length || ALL_OF_THEM.test(said) || AT_AN_HOUR.test(said) || stops.every(op => names(said, op.target.what))) return false;
  const comes = (item: ListedReminder, at: { year: number; month: number; day: number } | null) => !at || (item.kind === 'rule' ? item.days!.includes(new Date(at.year, at.month, at.day).getDay()) : new Date(item.dueAt!).toDateString() === new Date(at.year, at.month, at.day).toDateString());
  const today = new Date(now), ofStop = stops.map(op => op.on ?? (op.op === 'skip' ? { year: today.getFullYear(), month: today.getMonth(), day: today.getDate() } : null));
  if (listed.filter(item => ofStop.some(at => comes(item, at))).length < 2) return false;
  return new Set(stops.map(op => op.target.key)).size > 1 || !(recent || POINTS.test(said) || PART_OF_DAY.test(said));
}

export function judged(answer: EarAnswer, said: string, asked: boolean, recent: boolean, now: number, listed: readonly ListedReminder[] = []): EarAnswer {
  const ops = answer.ops.filter(op => justified(op, said, asked, recent, now)), touches = answer.ops.some(op => op.op !== 'add');
  const stops = ops.flatMap(op => op.op === 'stop' || op.op === 'skip' ? [op] : []);
  if (stops.some(op => !op.howLong || (op.op === 'stop' && FOR_NOW.test(said) && !HOW_LONG.test(said)))) return { ops: [], ask: EAR_ASK_HOW_LONG };
  // Two of one name (one of them twice over, for two days, is one).
  if (new Set(stops.map(op => op.target.what)).size < new Set(stops.map(op => op.target.key)).size && !ALL_OF_THEM.test(said)) return { ops: [], ask: EAR_ASK_WHICH };
  if (!asked && whichUnsaid(stops, listed, said, recent, now)) return { ops: [], ask: EAR_ASK_ALL };
  // All of it or none of it.
  const short = !!answer.ask || answer.ops.some(op => op.op === 'add' && !ops.includes(op));
  if (touches && short && ops.length) return { ops: [], ask: answer.ask ?? EAR_ASK_WHOLE };
  return { ops, ask: answer.ask };
}
