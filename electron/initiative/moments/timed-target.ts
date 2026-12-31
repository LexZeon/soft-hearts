// Which one a cancel that says a clock or a day means (shared/behaviors/moments/said-when.ts), for the user's reminders. Only the one that
// time (and the name, when one is said) points at goes; several, none, or a name and a time that disagree: nothing goes and she is told the facts.
import { fitsSaid, saysMore, type SaidWhen } from '../../../shared/behaviors/moments/said-when';
import type { CancelTarget, RecentlySaid } from './cancel-target';
import type { StoredReminder } from './reminder-store';

export interface NameRead { readonly score: number; readonly clear: boolean }

export function pickByTime(when: SaidWhen, waiting: readonly StoredReminder[], nameOf: (what: string) => NameRead,
  current: StoredReminder | undefined, justSaid: RecentlySaid | null, now: number): CancelTarget {
  const rest = (item: StoredReminder) => waiting.filter(other => other !== item);
  const inTime = waiting.filter(item => fitsSaid(when, item.dueAt, now));
  const saidFits = !!justSaid && fitsSaid(when, justSaid.dueAt ?? justSaid.at, now);
  const saidName = justSaid ? nameOf(justSaid.what) : null;
  const miss = (why: 'none' | 'many' | 'clash', matches: readonly StoredReminder[] = []): CancelTarget =>
    ({ kind: 'time-miss', why, matches, waiting, now, ...(why === 'many' && saidFits && justSaid ? { said: justSaid } : {}) });
  // A name said with the time: a clear one if any reads clear, else a partial one.
  const clear = waiting.some(item => nameOf(item.what).clear) || !!saidName?.clear;
  const partial = !clear && (waiting.some(item => nameOf(item.what).score > 0) || !!saidName && saidName.score > 0);
  if (clear || partial) {
    const names = (read: NameRead) => clear ? read.clear : read.score > 0;
    let both = inTime.filter(item => names(nameOf(item.what)));
    const best = Math.max(0, ...both.map(item => nameOf(item.what).score));
    both = both.filter(item => nameOf(item.what).score === best);
    if (saidFits && justSaid && saidName && names(saidName)) return both.length ? miss('many', both) : { kind: 'already-said', said: justSaid, others: waiting, now };
    if (both.length === 1) return { kind: 'cancel', item: both[0]!, why: 'named-timed', others: rest(both[0]!), now };
    return both.length ? miss('many', both) : miss('clash');
  }
  // Other words that match nothing: the time alone decides nothing, only the one being said or just said answers as before.
  if (saysMore(when)) {
    if (current && inTime.includes(current)) return { kind: 'cancel', item: current, why: 'being-said', others: rest(current) };
    if (saidFits && justSaid) return { kind: 'already-said', said: justSaid, others: waiting, now };
    return waiting.length ? miss('clash') : { kind: 'none' };
  }
  if (inTime.length + (saidFits ? 1 : 0) > 1) return miss('many', inTime);
  if (inTime.length === 1) return { kind: 'cancel', item: inTime[0]!, why: 'timed', others: rest(inTime[0]!), now };
  if (saidFits && justSaid) return { kind: 'already-said', said: justSaid, others: waiting, now };
  return waiting.length ? miss('none') : { kind: 'none' };
}
