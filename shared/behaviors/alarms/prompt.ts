// I-195: what her alarms add to her prompts. Only while the switch is on: one sentence (how to write a marker; every chat turn) and, when she has
// any waiting, one short list (so she notices a "when he talks about X" herself and does not set the same twice). When one wakes, the moments host
// tells her as information (the I-188 rule: the app only says what happened; what she does is hers). Her notes are her own words, cut and cleaned.
// Pure.
import { ALARM_EVENTS, type AlarmView, type AlarmWhy } from './interface';
import { cleanAlarmWords } from './parse';
import { englishPageTrigger } from './page-when';
import { currentUiLanguage } from '../../foundation/ui-language';
import { SOURCE_UI_LANGUAGE } from '../../foundation/ui-languages';
import { ALARM_KNOBS } from './knobs';

/** The events the app recognises only while the two of them watch the screen. */
const SEEN_ONLY: readonly string[] = ['video-end', 'screen-error', 'game-over', 'win', 'download-done'];

/** The one sentence in her chat prompt (switch on): the marker, its trigger words, the event words. Kept short: it is paid for on every turn. */
export function alarmSentence(): string {
  return `回复里写看不见的记号⟪alarm|in=20m|note=给自己的话⟫，就是给自己留个心：到时应用会告诉你（user-sleep 除外），同时最多留 ${ALARM_KNOBS.perCharacter} 个。`
    + '时间写 in=20m|2h|3d、at=21:30、day=tomorrow|2026-12-01|mon|next-mon（可再加 at）；等事写 on=' + ALARM_EVENTS.filter(e => !SEEN_ONLY.includes(e)).join('|') + '，一起看屏幕时才有 ' + SEEN_ONLY.join('|') + '；等用户说到某词写 talk=词；时间和 on 可一起写。'
    + '⟪alarm|done=编号⟫取消下面列的一条。记号不会显示。';
}

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const EVENT_WORDS: Readonly<Record<string, string>> = {
  back: '用户回到座位时', 'first-today': '今天第一次见时', 'fullscreen-back': '用户从全屏程序出来时', 'user-sleep': '用户说要睡了时', 'video-end': '视频放完时', sitting: '用户坐很久时',
  'screen-error': '屏幕上报错时', 'game-over': '游戏输了时', win: '游戏赢了时', 'download-done': '下载完成时', kiss: '亲亲时', hug: '抱抱时', 'late-night': '深夜用户还在用电脑时',
};
const clock = (ms: number) => { const d = new Date(ms); return `${d.getMonth() + 1}月${d.getDate()}日周${WEEK[d.getDay()]} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

/** One alarm in words, for her list and (`who`: 你) the user's own page: when / what it waits for. */
export function describeTrigger(alarm: Pick<AlarmView, 'at' | 'on' | 'talk'>, now?: number, who = '用户'): string {
  // The page (你) is read in the interface language; her own list is part of her prompt and stays as written.
  if (who === '你' && currentUiLanguage() !== SOURCE_UI_LANGUAGE) return englishPageTrigger(alarm, now);
  const time = alarm.at === null ? '' : (now !== undefined && new Date(alarm.at).toDateString() === new Date(now).toDateString() ? '今天' + clock(alarm.at).split(' ')[1] : clock(alarm.at));
  if (alarm.on) return (time ? `${time} 以后，` : '') + (EVENT_WORDS[alarm.on]?.replace('用户', who) ?? '那件事发生时');
  if (alarm.talk) return (time ? `${time} 以后，` : '') + `${who}说到「${cleanAlarmWords(alarm.talk, ALARM_KNOBS.talkChars)}」时`;
  return time;
}

/** Her waiting alarms as one list line block (numbered as she cancels them); '' when none. `asItWas`: the user's words just took some away. */
export function alarmListLine(alarms: readonly AlarmView[], now: number, asItWas = false): string {
  if (!alarms.length) return '';
  return (asItWas ? '你给自己留着的心的单子（应用按用户这句话取消掉的也还列着；备注是你自己写的）：' : '你给自己留着的心（备注是你自己写的）：') + alarms.map((a, i) => `${i + 1}）${describeTrigger(a, now)}「${cleanAlarmWords(a.note, ALARM_KNOBS.noteChars)}」`).join('；');
}

/** The user's words took none of hers: why, as it stands (`had`: how many waited when they were read; `left`: how many are listed now). */
export function cancelMissedLine(which: number | 'all' | 'any', had: number, left: number): string {
  const now = left ? `下面单子上现在还有 ${left} 个` : '现在单子上没有还留着的了';
  const why = !had ? '不过现在没有留着的' : typeof which === 'number' ? `可是单子上没有第 ${which} 个；应用没有取消，${now}`
    : `可是没说是哪一个；应用没有取消，${now}${left ? '，你可以问问用户，或等用户说第几个、全部' : ''}`;
  return `（应用提示：用户说想取消你给自己留的心，${why}。）`;
}

/** The user's words said a time, and it did not point at exactly one of hers. */
export function cancelTimeMissedLine(why: 'none' | 'many' | 'unread', left: number): string {
  const found = why === 'many' ? '对得上这个时间的不止一个' : why === 'unread' ? '应用读不出指的是哪一个' : '单子上没有对得上这个时间的';
  return `（应用提示：用户说想取消你给自己留的心，话里说了时间，${found}；应用没有取消，${left ? `下面单子上现在还有 ${left} 个` : '现在单子上没有还留着的了'}。）`;
}

/** The user's words would take hers away, but her list was not read this time. */
export function cancelUnreadLine(): string {
  return '（应用提示：用户说想取消你给自己留的心，可是应用这次没读到记录，所以一个也没有取消；现在留着几个，应用说不上来。）';
}

/** When one wakes: the information handed to her (never a reaction; I-188). `late`: minutes past a time alarm's time. */
export function alarmWokeLine(note: string, why: AlarmWhy, late = 0): string {
  const words = cleanAlarmWords(note, ALARM_KNOBS.noteChars);
  const cause = why === 'time' ? `到点了${late >= 10 ? `（已经过了约 ${Math.round(late)} 分钟）` : ''}` : why === 'talk' ? '用户说到了你等的那个词' : `${EVENT_WORDS[why] ?? '那件事发生了'}已经到了`;
  return `你之前给自己留了个心（你自己写的备注：「${words}」），现在${cause}。`;
}

// The user's words that take hers away (cancel-words.ts).
export { besidesAlarmCancel, parseAlarmCancel } from './cancel-words';
