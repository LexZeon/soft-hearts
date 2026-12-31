// Fixtures for the I-287 1a counterexample tests (this file is not a test itself).
// Kept local on purpose so the review tests do not depend on tests/her-day-support.ts.
import type { HerDayCalendar, HerDayRecord, HerWorldPage } from '../shared/memory/her-day/types';
import { readWorldAnswer } from '../shared/memory/her-day/world';

export const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR, OFFSET = 8 * HOUR;

/** UTC+8, no DST: the calendar the rest of the her-day tests use. */
export const calendar: HerDayCalendar = {
  dateKey: ms => new Date(ms + OFFSET).toISOString().slice(0, 10),
  dayStart: ms => Math.floor((ms + OFFSET) / DAY) * DAY - OFFSET,
  nextDayStart: ms => (Math.floor((ms + OFFSET) / DAY) + 1) * DAY - OFFSET,
  minuteOfDay: ms => Math.floor(((((ms + OFFSET) % DAY) + DAY) % DAY) / MIN),
};

/** Local time: at('2026-12-10', '14:05'). */
export function at(date: string, hhmm = '00:00'): number {
  const [h, m] = hhmm.split(':').map(Number);
  return Date.parse(`${date}T00:00:00Z`) - OFFSET + h * HOUR + m * MIN;
}

export const WORLD_JSON = JSON.stringify({
  home: { name: '小木屋', note: '山脚下的一间屋子' },
  places: [{ name: '面包店', note: '街角的店' }, { name: '河边', note: '傍晚散步' }, { name: '集市', note: '周末热闹' }],
  beings: [{ name: '阿福', note: '邻居家的猫' }, { name: '老杨', note: '卖面包的人' }],
  habits: [{ name: '烤饼干', note: '' }],
  likes: [{ name: '下雨天', note: '' }],
});

export const world = (): HerWorldPage => {
  const read = readWorldAnswer(WORLD_JSON, '2026-12-01');
  if (!read.page) throw new Error('fixture world did not read');
  return read.page;
};

export const emptyRecord = (date: string, blocks: HerDayRecord['blocks'] = []): HerDayRecord => ({ date, blocks, entries: [], next: [] });
