/**
 * The night the clocks go back shows one hour twice. `new Date(year, month, day, hour, minute)` always means the first time it is shown; said during
 * the second one, "at 01:45" would then be a moment that is gone, and a reminder would be refused, moved to the afternoon or to the next day.
 * The night they go forward leaves one hour out, and `Date` moves a time in it on by that hour: at 02:05 "at 01:30" would ring at 02:30, though the
 * clock has gone past it.
 */
const BACK_BY = [60, 30]; // minutes the clocks go back by: an hour nearly everywhere, half an hour on Lord Howe Island

/** What the wall clock shows at `at`, as a number that can be compared and taken from another. */
const shown = (at: Date) => Date.UTC(at.getFullYear(), at.getMonth(), at.getDate(), at.getHours(), at.getMinutes());

/** The moment the wall clock shows this. Where it shows it twice and the first is not after `after` any more, the second. Where it leaves it out: once `after` is past the gap a moment that is gone, before that as much later as the clock jumps. */
export function wallTime(year: number, month: number, day: number, hour: number, minute: number, after: number): number {
  const first = new Date(year, month, day, hour, minute);
  if (first.getTime() > after) {
    const asked = Date.UTC(year, month, day, hour, minute), leftOut = shown(first) - asked;
    return leftOut > 0 && shown(new Date(after)) > asked ? first.getTime() - leftOut : first.getTime();
  }
  for (const minutes of BACK_BY) {
    const again = new Date(first.getTime() + minutes * 60_000);
    if (again.getTime() > after && again.getDate() === first.getDate() && again.getHours() === first.getHours() && again.getMinutes() === first.getMinutes()) return again.getTime();
  }
  return first.getTime();
}
