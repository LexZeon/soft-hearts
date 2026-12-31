// The user takes one of her alarms away and says a clock or a day ("取消她八点的闹钟"): only what that time points at goes, read the same way
// as for the user's reminders (shared/behaviors/moments/said-when.ts). One that only waits for something to happen has no hour and never fits.
import type { AlarmView } from '../../../shared/behaviors/alarms/interface';
import { alarmCancelClauses } from '../../../shared/behaviors/alarms/cancel-words';
import { fitsSaid, holdsBack, mentionsTime, saidWhen } from '../../../shared/behaviors/moments/said-when';
import { nameScore } from './cancel-target';

/** Null: no time was said (taken away as before). `list`: hers as she numbers them. */
export function pickHerByTime(message: string, list: readonly AlarmView[], which: number | 'all' | 'any', now: number): { ids: string[]; miss?: 'none' | 'many' | 'unread' } | null {
  if (holdsBack(message)) return { ids: [], miss: 'unread' };
  // The time said with her alarm comes first: one said of the user's reminder in the same breath is not hers.
  const { said, others } = alarmCancelClauses(message);
  const elsewhere = others.filter(clause => !/提醒|叫我|喊我|remind|wake me/iu.test(clause));
  const when = saidWhen(said.join('，'), now) ?? saidWhen([...elsewhere, ...said].join('，'), now);
  if (!when) return mentionsTime(said.join('，')) ? { ids: [], miss: 'unread' } : null;
  const inTime = list.filter((view, i) => view.at !== null && fitsSaid(when, view.at, now) && (typeof which !== 'number' || i + 1 === which));
  let chosen = inTime;
  if (which === 'any' && inTime.length > 1) {
    // Several at that time: a note named in the words parts them.
    const best = Math.max(...inTime.map(view => nameScore(message, view.note)));
    if (best >= 0.5) chosen = inTime.filter(view => nameScore(message, view.note) === best);
    if (chosen.length > 1) return { ids: [], miss: 'many' };
  }
  return chosen.length ? { ids: chosen.map(view => view.id) } : { ids: [], miss: 'none' };
}
