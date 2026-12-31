// Shared fixtures for the her-day tests (I-287 step 1a): a fixed-offset calendar (UTC+8, no DST), a clock helper, a small world page.
import type { HerDayCalendar, HerDayRecord, HerWorldPage } from '../shared/memory/her-day/types';
import { readWorldAnswer } from '../shared/memory/her-day/world';

export const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const OFFSET = 8 * HOUR;

export const calendar: HerDayCalendar = {
  dateKey: ms => new Date(ms + OFFSET).toISOString().slice(0, 10),
  dayStart: ms => Math.floor((ms + OFFSET) / DAY) * DAY - OFFSET,
  nextDayStart: ms => (Math.floor((ms + OFFSET) / DAY) + 1) * DAY - OFFSET,
  minuteOfDay: ms => Math.floor((((ms + OFFSET) % DAY) + DAY) % DAY / MIN),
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

/** Words that tell her what to do or feel. None of the texts for her may contain one (how-we-work.md 「提示不是锁」6-8; the user's timeline line, 2026-12-10). */
export const ORDER_WORDS_ZH = /应该|不要|不可以|必须|一定要|务必|千万|不许|不准|禁止|不得|不能|切记|记得要|该觉得|会觉得|所以她/u;
export const ORDER_WORDS_EN = /\b(?:should(?:n['’]t)?|must(?:n['’]t)?|don['’]t|do not|never|always|need(?:s)? to|have to|has to|avoid|ought|make sure)\b/iu;
/** Feelings a text must not hand her as the result of a fact ("a whole day on the screen, so bored"). */
export const FEELING_WORDS = /无聊|委屈|孤独|孤单|寂寞|难过|想念|生气|bored|lonely|sad|miss(?:ed|es)? (?:you|him|her)|resent|angry/iu;
