/**
 * The private line her next turn gets after the user locked the screen in a call, or with the camera on (docs/claude/2026-12-28-call-when-locked.md): one
 * fact, from when to when nothing was heard from the user's side (a call), or the camera rested and she did not see them. What she makes of it is hers. How the lock was told from the computer's own is never in it.
 */
import type { CardLanguage } from '../foundation/character-card';

const two = (value: number) => String(value).padStart(2, '0');
function clock(at: Date, withDay: boolean, english: boolean): string {
  const time = `${two(at.getHours())}:${two(at.getMinutes())}`;
  return !withDay ? time : english ? `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${time}` : `${at.getMonth() + 1} 月 ${at.getDate()} 日 ${time}`;
}

interface Span { readonly from: number; readonly to: number }
const HEARD = { zh: '你没有听到用户这边的声音', en: "you heard nothing from the user's side" }, SEEN = { zh: '摄像头停着，你没有看到用户', en: 'the camera was off and you did not see the user' };

/** '' when there is nothing to say. `unheard`: a call's; `unseen`: the camera's. The same stretch of both is one line. A stretch that is not all of today says its day. */
export function callLockedNote(unheard: Span | null, language?: CardLanguage | null, unseen: Span | null = null, now = new Date()): string {
  if (unheard && unseen && unheard.from === unseen.from && unheard.to === unseen.to)
    return line(unheard, language, now, { zh: `${HEARD.zh}；${SEEN.zh}`, en: `${HEARD.en}, ${SEEN.en}` });
  return line(unheard, language, now, HEARD) + line(unseen, language, now, SEEN);
}

function line(span: Span | null, language: CardLanguage | null | undefined, now: Date, what: { zh: string; en: string }): string {
  if (!span || !Number.isFinite(span.from) || !Number.isFinite(span.to) || span.to < span.from) return '';
  const english = language === 'en', from = new Date(span.from), to = new Date(span.to), days = [from, to].some(at => at.toDateString() !== now.toDateString());
  const start = clock(from, days, english), end = clock(to, days, english);
  return english ? `\n(From ${start} to ${end} the user's screen was locked; during that time ${what.en}.)`
    : `\n（从 ${start} 到 ${end}，用户的电脑锁着屏，这段时间${what.zh}。）`;
}
