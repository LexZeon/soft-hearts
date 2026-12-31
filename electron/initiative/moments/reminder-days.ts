// I-317: how single days of a repeating reminder stand, and which rows are the user's one reminder (kept under more than one character). Pure.
// The table of states and what is done to them: docs/claude/2026-12-29-reminders-three.md.

export interface DayRule { readonly id: string; readonly what: string; readonly hour: number; readonly minute: number; readonly days: readonly number[]; readonly done: string; readonly skips?: readonly string[]; readonly lastItemId: string | null }
export interface DayItem { readonly state: string; readonly dueAt: number; readonly of?: { readonly rule: string; readonly day: string } }
export interface DayItems { find(id: string): DayItem | null; movedFor(ruleId: string): readonly (DayItem & { readonly id: string })[] }
/** A day that does not come as usual: skipped, or (`to`) coming at another moment. */
export interface DayMark { readonly day: string; readonly to?: number }

export const dayKeyOf = (at: number): string => { const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** The same words at the same time of the same days: one reminder of the user's, whoever keeps it. */
export const ruleSignature = (rule: { readonly what: string; readonly hour: number; readonly minute: number; readonly days: readonly number[] }): string => JSON.stringify([rule.what, rule.hour, rule.minute, rule.days]);

/** From today on, in order. A day whose moved time has been said is over: not listed, and not to be brought back. */
export function dayMarks(rule: DayRule, store: DayItems, now: number): DayMark[] {
  const today = dayKeyOf(now), days = new Set((rule.skips ?? []).filter(day => day >= today));
  // "Not today's", said before its time came: it can still come.
  const last = rule.done === today && rule.lastItemId ? store.find(rule.lastItemId) : null;
  if (last?.state === 'missed' && dayKeyOf(last.dueAt) === today && last.dueAt > now) days.add(today);
  return [...days].sort().flatMap(day => {
    const moved = store.movedFor(rule.id).filter(item => item.of!.day === day);
    if (moved.some(item => item.state === 'fired')) return [];
    const waiting = moved.find(item => item.state === 'due');
    return [waiting ? { day, to: waiting.dueAt } : { day }];
  });
}
