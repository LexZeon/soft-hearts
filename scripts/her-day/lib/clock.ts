// I-287 step 0: the one way a scenario writes a time. "HH:MM" is local wall-clock time counted from the local midnight of the
// scenario's date; hours may run past 23 ("25:30" is 01:30 the next morning) so a night that crosses midnight is one straight line.
// Pure; no time zones or Date here (a scenario is a day of wall-clock minutes, the zone is only a label for the people reading it).

export const DAY_MINUTES = 1440;

/** "HH:MM" (one to three digits of hours: a 7-day window runs to 167:59) to minutes since the local midnight of the scenario's date; null when it is not that shape. */
export function parseClock(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{1,3}):([0-5]\d)$/u.exec(value.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Minutes back to "HH:MM" (hours past 23 kept, so a round trip is exact). */
export function formatClock(minutes: number): string {
  const whole = Math.max(0, Math.round(minutes));
  return `${String(Math.floor(whole / 60)).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}`;
}

/** Which local day (0 for the scenario's own date, 1 for the next one ...) a minute falls on, and its clock on that day. */
export function dayOf(minutes: number): { dayIndex: number; clock: string } {
  const dayIndex = Math.floor(minutes / DAY_MINUTES);
  return { dayIndex, clock: formatClock(minutes - dayIndex * DAY_MINUTES) };
}

/** "YYYY-MM-DD" plus whole days (calendar arithmetic in UTC, so the machine's zone never matters); null for a bad date. */
export function addDays(date: string, days: number): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(date);
  if (!match) return null;
  const at = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const check = new Date(at);
  if (check.getUTCFullYear() !== Number(match[1]) || check.getUTCMonth() !== Number(match[2]) - 1 || check.getUTCDate() !== Number(match[3])) return null;
  return new Date(at + days * 86_400_000).toISOString().slice(0, 10);
}
