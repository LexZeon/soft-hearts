// I-317: what she is told of what the app did with the sentence. Facts only; how she says it is hers.
import { repeatLabel } from '../../../../shared/behaviors/moments/reminder-repeat';
import { dueWords } from '../cancel-target';
import { safeWords } from '../reminder-chat';
import { dayKeyOf, type DayMark } from '../reminder-days';
import type { Done } from './apply';

export const EAR_LATE_LINE = '（应用提示：应用还在听这句提醒，记成什么会写在你这条回复下面。现在还不知道结果，别说记好了。）';
export const EAR_LATE_CALL_LINE = '（应用提示：应用还在听这句提醒，下一轮告诉你记成了什么。现在还不知道结果，别说记好了。）';
export const EAR_FAILED_LINE = '（应用提示：应用这次没能读这句提醒（没连上、超时或读到的对不上），所以什么都没有记下，也没有改动。）';
export const EAR_UNDONE_LINE = '（应用提示：用户点了「撤销」，应用前面按那句提醒做的已经收回，现在和说那句之前一样。）';
export const EAR_QUOTED_LINE = '（应用提示：用户这段话像是转来的内容或一份日程，应用没有当成要提醒的话，什么都没记。问用户一句「要我记吗」，要记的话请用户自己说一句记什么、几点。）';
export const EAR_CLOSED_LINE = '（应用提示：前面说下一轮告诉你的那句提醒，应用没有读完（记录或这个功能在那之前关掉了），什么都没记，也没有改动。）';
export const earKeptLine = (whats: readonly string[]): string => `（应用提示：用户点了「撤销」，能收回的都收回了；${whats.map(what => `「${safeWords(what)}」`).join('、')}已经响过或后来又改过，没有动。）`;
export const EAR_BACK_LINE = '（应用提示：用户改了主意，应用把刚才停掉、跳过或改过的那一步收回来了，现在和那一步之前一样。）';
export const EAR_NOT_BACK_LINE = '（应用提示：用户想收回刚才那一步，可是那一条后来又变过，应用没有动它。）';
export const EAR_UNHEARD_LINE = '（应用提示：用户这一句话，应用没有停、改或删掉任何提醒；它没认出这句说的是不是提醒。）';
export const EAR_STILL_ASKING_LINE = '（应用提示：应用还在等用户说停多久。）';
/** The reminder line with the fact that nothing was done put in, only when neither the old way nor her alarms had anything to say. */
export const orUnheard = (reminder: string, alarm: string, unheard: string | undefined): string => reminder || alarm ? reminder : unheard ?? '';
export const UNSAVED_LINE = '（应用提示：提醒文件这会儿写不进去（可能被别的程序占着，或磁盘满了），最近记下、停掉或改过的提醒还没存下来，现在不能算记下了；应用在重试，存下来之前关掉应用会丢。）';
export const SAVED_LINE = '（应用提示：刚才告诉你没存下来的提醒改动，现在已经存进文件了。）';
export const EAR_NOTHING_LINE = '（应用提示：应用读了这句话，没有按它记下或改动任何提醒。）';

const when = (done: Done, now: number) => done.days ? repeatLabel({ days: done.days, hour: done.hour!, minute: done.minute! }) : done.dueAt ? dueWords(done.dueAt, now) : '';
const NONE = { gone: '那一条已经变了或没有了', 'not-today': '它今天本来就不响', 'not-that-day': '那一天它本来就不响', 'not-skipped': '那一天它本来就照响', past: '那个时间已经过了', full: '记着的太多，或者记录读不了', unread: '应用没做成' } as const;

const dayWords = (at: number): string => { const d = new Date(at); return `${d.getMonth() + 1}月${d.getDate()}日（周${'日一二三四五六'[d.getDay()]}）`; };
/** The days of one kept already that do not come as usual: she must not say those will. */
function marked(marks: readonly DayMark[] | undefined): string {
  if (!marks?.length) return '';
  const each = marks.map(one => {
    const [y, m, d] = one.day.split('-').map(Number), day = dayWords(new Date(y!, m! - 1, d).getTime());
    if (one.to === undefined) return `${day}那次跳过着，不响`;
    const to = new Date(one.to), clock = `${String(to.getHours()).padStart(2, '0')}:${String(to.getMinutes()).padStart(2, '0')}`;
    return `${day}那次挪到 ${dayKeyOf(one.to) === one.day ? clock : `${to.getMonth() + 1}月${to.getDate()}日 ${clock}`}`;
  });
  return `（其中${each.join('、')}）`;
}

/** Something was to be taken back and nothing was: which days are still off. */
export function earStillOff(off: readonly { readonly what: string; readonly marks?: readonly DayMark[] }[]): string {
  return `（应用提示：应用这次什么都没有恢复。${off.map(one => `「${safeWords(one.what)}」${marked(one.marks)}`).join('；')}。要恢复哪一天，让用户说一声。）`;
}

export function earWords(done: readonly Done[], ask: string | null, now: number, notedSingle: (done: Done) => string): string {
  const lines = done.map(one => {
    const what = `「${safeWords(one.what)}」`;
    if (one.action === 'none') return `（应用提示：关于${what}，应用什么都没有改：${NONE[one.reason ?? 'unread']}。）`;
    if (one.action === 'noted' && one.item) return notedSingle(one) + (one.once ? '\n（应用提示：用户要的那种重复应用做不到（只会按天、按周重复），所以只记了这一次，不会重复。）' : '');
    if (one.action === 'noted') return `（应用提示：应用已经记下，${when(one, now)} 提醒用户${what}，以后按这个时间重复，到时候由那时在桌面上的那一位告诉用户。到点时用户不在电脑前、电脑睡眠或应用没开的话，当时响不了。）`;
    if (one.action === 'had') return `（应用提示：这条应用早就记着了，${when(one, now)}${what}${marked(one.marks)}，到时候照常提醒。）`;
    if (one.action === 'skipped' && one.ons) return `（应用提示：应用只跳过了${[...one.ons].sort((x, y) => x - y).map(dayWords).join('、')}那几次${what}，以后照旧。）`;
    if (one.action === 'restored' && one.ons) return `（应用提示：应用已经把${[...one.ons].sort((x, y) => x - y).map(dayWords).join('、')}那几次${what}恢复了，到时候照常响。）`;
    if (one.action === 'skipped' && one.on) return `（应用提示：应用只跳过了${dayWords(one.on)}那一次${what}，以后照旧。）`;
    if (one.action === 'skipped') return `（应用提示：应用只跳过了今天的${what}（${dayWords(now)}），以后照旧。）`;
    if (one.action === 'restored') return `（应用提示：应用已经把${dayWords(one.on!)}那一次${what}恢复了，到时候照常响。）`;
    if (one.action === 'stopped') return `（应用提示：应用已经把${what}这条提醒${one.days ? '整条停掉了' : '取消了'}。）`;
    return `（应用提示：应用已经按用户的话改了${what}，现在是 ${when(one, now)}。）`;
  });
  if (ask) lines.push(`（应用提示：应用没有记下或改动其中缺信息的那一项：${safeWords(ask)}）`);
  return lines.join('\n') || EAR_NOTHING_LINE;
}
