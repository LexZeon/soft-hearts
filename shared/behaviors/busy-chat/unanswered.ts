/**
 * Replaces the old hard stop "after speechWithoutReply unanswered lines she never speaks again" (改成大幅降低接着说的欲望).
 * Pure; the factor is in knobs.ts. Imported by shared/foundation/mood.ts (the gate) and the inner loop's prompt.
 */
import { BUSY_CHAT_KNOBS, type BusyChatKnobs } from './knobs';

/** How many unanswered lines are "over" the card's own allowance (0 while within it). */
export function unansweredOver(unanswered: number, allowance: number): number {
  return Math.max(0, Math.floor(unanswered) - Math.floor(allowance) + 1);
}

/** The speech interval after `unanswered` lines without a reply: the (possibly busy-chat adjusted) interval × factor, once per line over the allowance. */
export function speechIntervalAfterUnanswered(intervalMs: number, unanswered: number, allowance: number, knobs: BusyChatKnobs = BUSY_CHAT_KNOBS): number {
  const over = unansweredOver(unanswered, allowance);
  if (over === 0) return intervalMs;
  // Capped, and a card whose own interval is already longer keeps it: the cap never shortens, nor stretches further.
  return Math.max(intervalMs, Math.min(intervalMs * Math.pow(knobs.unansweredFactor, over), knobs.unansweredCapMinutes * 60_000));
}

/** How much of a wish to speak first is left after `unanswered` lines without a reply: each one divides it by the same factor (never 0: no hard stop). */
export function shareAfterUnanswered(unanswered: number, knobs: BusyChatKnobs = BUSY_CHAT_KNOBS): number {
  return knobs.unansweredFactor ** -(Number.isFinite(unanswered) ? Math.max(0, Math.floor(unanswered)) : 0);
}

/**
 * The facts for her prompt (I-309: what happened, no way of doing it): how many lines of her own went unanswered and how long ago the last
 * one was; '' while nothing is unanswered. `minutesSince` null: the time is not known and is left out.
 */
export function unansweredSentence(unanswered: number, minutesSince: number | null = null, language = 'zh-CN'): string {
  const n = Math.floor(unanswered);
  if (!(n >= 1)) return '';
  const en = language === 'en';
  const known = typeof minutesSince === 'number' && Number.isFinite(minutesSince) && minutesSince >= 0;
  const total = known ? Math.max(1, Math.round(minutesSince)) : 0, hours = Math.floor(total / 60), minutes = total % 60;
  const unit = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
  const ago = en
    ? [...(hours ? [unit(hours, 'hour')] : []), ...(minutes || !hours ? [unit(minutes, 'minute')] : [])].join(' ')
    : [...(hours ? [`${hours} 小时`] : []), ...(minutes || !hours ? [`${minutes} 分钟`] : [])].join(' ');
  if (en) return `You have spoken first ${unit(n, 'time')} and the user has not replied yet${known ? `; your last line was ${ago} ago` : ''}.`;
  return `你主动说了 ${n} 句，用户还没回${known ? `；上一句是 ${ago}前说的` : ''}。`;
}
