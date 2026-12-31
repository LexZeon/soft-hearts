// 她的一天 (I-287 step 1b): the local calendar the pure logic asks for (shared/memory/her-day/types.ts HerDayCalendar), built on a zone offset that is
// handed in. The default reads the process's own zone through Date (so a day with a daylight-saving change is 23 or 25 hours long, and a time
// bar cut at local midnight follows it); tests hand in their own offset function and never touch the process's time zone.
// Days are found from the offset, not by adding 24 hours: dayStart(ms) is the instant the local date of `ms` began, nextDayStart(ms) the one
// the next local date begins.
import type { HerDayCalendar } from '../../../shared/memory/her-day/types';

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const EARLIEST = -62_135_596_800_000, LATEST = 253_402_300_799_000; // 0001-01-01T00:00:00Z, 9999-12-31T23:59:59Z

/** Minutes the local clock is ahead of UTC at the instant `ms` (positive east: 480 for UTC+8). Must be a pure function of the instant. */
export type ZoneOffset = (ms: number) => number;
export const systemZoneOffset: ZoneOffset = ms => -new Date(ms).getTimezoneOffset();

export function localCalendar(zoneOffset: ZoneOffset = systemZoneOffset): HerDayCalendar {
  // Years 0001..9999: a date key is always four digits (a time far outside is cut to the edge, a number that is not a time is 1970). The wall
  // clock is cut too: an instant cut to the last second of 9999 plus a zone east of UTC would otherwise read as year 10000 ('+010000-01').
  const cut = (ms: number) => Math.max(EARLIEST, Math.min(LATEST, ms));
  const safe = (ms: number) => (Number.isFinite(ms) ? cut(ms) : 0);
  const offset = (ms: number) => { const value = zoneOffset(ms); return Number.isFinite(value) ? value : 0; };
  /** The local wall clock of the instant, as a UTC time. */
  const wall = (ms: number) => safe(ms) + offset(ms) * MINUTE;
  const dateKey = (ms: number): string => { try { return new Date(cut(wall(ms))).toISOString().slice(0, 10); } catch { return '1970-01-01'; } };

  const dayStart = (ms: number): number => {
    const at = safe(ms), key = dateKey(at);
    const midnight = Date.parse(`${key}T00:00:00Z`);
    // The instant whose local clock reads that midnight: the offset around it decides, so look twice (the first guess may be across a change).
    let guess = midnight - offset(at) * MINUTE;
    for (let tries = 0; tries < 3; tries++) {
      if (dateKey(guess) === key && dateKey(guess - 1) !== key) return guess;
      guess = midnight - offset(guess) * MINUTE;
    }
    // A zone that changes at midnight, or a repeated hour: the first instant of that local date, by search.
    let low = at - 27 * HOUR, high = at;
    while (high - low > 1) { const mid = Math.floor((low + high) / 2); if (dateKey(mid) >= key) high = mid; else low = mid; }
    return high;
  };

  return {
    dateKey,
    dayStart,
    // The first instant after `ms` whose local date is another one. 30 hours after a day began is inside the next day for a day of 23 to 25 hours, so that
    // day's start is tried first; it is the answer only when it comes after `ms` and the date of `ms` lasts right up to it. A clock moved across many hours (an
    // offset that jumps: the date line) breaks that: a short date can be stepped over, or a date comes a second time and its first start is already past.
    // Then the answer is searched for, forward from `ms`. For any offset that depends only on the instant, nextDayStart(x) > x and its date is not x's. (A date
    // that comes back for less than an hour may be missed.) The system's own offset knows no journeys: after the zone changed, every past instant reads in the new one.
    nextDayStart: ms => {
      const at = safe(ms), key = dateKey(at), guess = dayStart(dayStart(at) + 30 * HOUR);
      if (guess > at && dateKey(guess) !== key && dateKey(guess - 1) === key) return guess;
      let low = at, high = at + HOUR;
      while (dateKey(high) === key && high - at < 8 * DAY) { low = high; high += HOUR; }
      if (dateKey(high) === key) return at + DAY; // the last date the calendar can name: nothing comes after it
      while (high - low > 1) { const mid = Math.floor((low + high) / 2); if (dateKey(mid) === key) low = mid; else high = mid; }
      return high;
    },
    minuteOfDay: ms => Math.floor((((wall(ms) % DAY) + DAY) % DAY) / MINUTE),
  };
}
