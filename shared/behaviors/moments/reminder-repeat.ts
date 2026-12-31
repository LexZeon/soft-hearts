// I-317: what a repeating reminder's days and time are, and how they are said (「每天 08:00」「每周一、三 20:00」). Who reads them out of the user's words
// is the small model (electron/initiative/moments/by-ear/); nothing here reads a sentence.

/** `days`: 0 is Sunday, as Date.getDay() counts. */
export interface RepeatSchedule { readonly days: readonly number[]; readonly hour: number; readonly minute: number }

const WORKDAYS = '1,2,3,4,5', WEEKEND = '0,6';
const inWeek = (days: readonly number[]) => [...days].sort((a, b) => (a || 7) - (b || 7));

export function repeatLabel(schedule: RepeatSchedule): string {
  const clock = `${String(schedule.hour).padStart(2, '0')}:${String(schedule.minute).padStart(2, '0')}`, set = [...schedule.days].sort((a, b) => a - b).join();
  if (schedule.days.length === 7) return `每天 ${clock}`;
  if (set === WORKDAYS) return `工作日 ${clock}`;
  if (set === WEEKEND) return `周末 ${clock}`;
  return `每周${inWeek(schedule.days).map(day => '日一二三四五六'[day]).join('、')} ${clock}`;
}
