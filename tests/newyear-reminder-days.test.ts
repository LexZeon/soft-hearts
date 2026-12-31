// Around New Year (and any midnight, month end or weekday): the day and hour a reminder is set for. Made-up lines only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseReminderRequest } from '../shared/behaviors/moments/reminder-parse';
import { fitsSaid, saidWhen } from '../shared/behaviors/moments/said-when';
import { resolveDue } from '../shared/behaviors/upcoming/due';

const at = (y: number, m: number, d: number, h = 0, mi = 0) => new Date(y, m - 1, d, h, mi).getTime();
const show = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
function set(now: number, text: string) {
  const r = parseReminderRequest(text, now);
  assert.ok(r && r.kind === 'set', `${text} → ${JSON.stringify(r)}`);
  return r as Extract<typeof r, { kind: 'set' }>;
}
const due = (now: number, text: string) => show(set(now, text).dueAt);

const EVE = at(2026, 12, 31, 23); // Thursday
const AFTER = at(2027, 1, 1, 0, 30); // Friday
const XMAS = at(2026, 12, 25, 10); // Friday

test('twelve at night is midnight, not the next noon', () => {
  for (const text of ['晚上十二点提醒我许愿', '半夜12点提醒我许愿', '今晚零点提醒我许愿', '今晚12点提醒我许愿', '晚上零点提醒我许愿', '今天24点提醒我许愿', '凌晨12点提醒我许愿', 'remind me at 12 tonight to make a wish'])
    assert.equal(due(EVE, text), '2027-1-1 0:00', text);
  assert.equal(due(EVE, '明晚12点提醒我许愿'), '2027-1-2 0:00');
  assert.equal(due(EVE, '中午12点提醒我吃饭'), '2027-1-1 12:00');
});

test('one at night is the small hours, not 13:00', () => {
  for (const text of ['晚上一点提醒我睡觉', '今晚1点提醒我睡觉', 'remind me at 1 tonight to sleep']) assert.equal(due(EVE, text), '2027-1-1 1:00', text);
  assert.equal(due(AFTER, '今晚一点提醒我睡觉'), '2027-1-1 1:00');
  assert.equal(due(at(2026, 12, 31, 20), '晚上11点提醒我睡觉'), '2026-12-31 23:00');
});

test('said after midnight, before sleeping, 明天 morning is the morning about to come', () => {
  for (const text of ['明天八点叫我起床', '明早8点叫我起床', 'remind me tomorrow at 8am to get up']) assert.equal(due(AFTER, text), '2027-1-1 8:00', text);
  assert.equal(due(AFTER, '明早叫我'), '2027-1-1 8:00');
  assert.equal(due(AFTER, '后天八点叫我'), '2027-1-2 8:00');
  assert.equal(due(at(2027, 1, 1, 9), '明天八点叫我'), '2027-1-2 8:00', 'in the daytime 明天 is tomorrow');
});

test('a weekday or a date said for a reminder is the day it is set for', () => {
  const cases: [string, string][] = [
    ['下周三下午三点提醒我开会', '2026-12-30 15:00'],
    ['下周三八点提醒我开会', '2026-12-30 8:00'],
    ['周一八点提醒我开会', '2026-12-28 8:00'],
    ['提醒我周一交周报', '2026-12-28 9:00'],
    ['下周三提醒我开会', '2026-12-30 9:00'],
    ['12月31号晚上11点提醒我跨年', '2026-12-31 23:00'],
    ['1月1号八点提醒我打电话', '2027-1-1 8:00'],
    ['元旦八点提醒我打电话', '2027-1-1 8:00'],
    ['28号下午三点提醒我开会', '2026-12-28 15:00'],
    ['周五下午三点提醒我交周报', '2026-12-25 15:00'],
    ['周五八点提醒我交周报', '2027-1-1 8:00'],
    ['大后天八点提醒我出门', '2026-12-28 8:00'],
    ['三天后八点提醒我出门', '2026-12-28 8:00'],
    ['remind me on Monday at 3pm to send the report', '2026-12-28 15:00'],
    ['remind me at 3pm on Monday to send the report', '2026-12-28 15:00'],
    ['remind me on January 1 at 8am to call Mom', '2027-1-1 8:00'],
    ['remind me the day after tomorrow at 8am to leave', '2026-12-27 8:00'],
  ];
  for (const [text, want] of cases) assert.equal(due(XMAS, text), want, text);
  assert.equal(set(XMAS, '提醒我周一交周报').what, '交周报');
  assert.equal(set(XMAS, '下周三下午三点提醒我开会').what, '开会');
  assert.equal(set(XMAS, 'remind me on Monday at 3pm to send the report').what, 'send the report');
});

test('a date further off than a week is said to be too far, never set for today', () => {
  for (const text of ['1月20号八点提醒我', '2月14日下午三点提醒我买花']) {
    const r = parseReminderRequest(text, XMAS) as { kind: string; why?: string };
    assert.deepEqual([r.kind, r.why], ['unclear', 'far'], text);
  }
});

test('a day that is only part of what to remind stays content', () => {
  assert.equal(due(XMAS, '八点提醒我买3号电池'), '2026-12-25 20:00');
  assert.equal(set(XMAS, '下午三点提醒我周一要交报告').dueAt, at(2026, 12, 25, 15));
  assert.equal(set(XMAS, '明天八点提醒我周一开会').dueAt, at(2026, 12, 26, 8));
  assert.equal(set(XMAS, '明天提醒我周一交报告').dueAt, at(2026, 12, 26, 9));
  assert.equal(set(XMAS, '十分钟后提醒我周一交报告').what, '周一交报告');
  assert.equal(set(XMAS, 'remind me at 8pm to buy a gift for Monday').dueAt, at(2026, 12, 25, 20));
});

test('plans she may ask about: last year is past, next year is next year', () => {
  const now = at(2027, 1, 2, 12);
  assert.equal(resolveDue('去年12月31号', now), null);
  assert.equal(show(resolveDue('明年3月5号', now)!), '2028-3-5 18:00');
  assert.equal(show(resolveDue('3月5号', now)!), '2027-3-5 18:00');
  assert.equal(show(resolveDue('明年3月5号', at(2026, 12, 20))!), '2027-3-5 18:00');
});

test('after midnight, 明晚 / 明天晚上 at the night end is the evening about to come, not the one after', () => {
  for (const [text, want] of [['明晚十二点提醒我许愿', '2027-1-2 0:00'], ['明天晚上十二点提醒我许愿', '2027-1-2 0:00'], ['明晚一点提醒我睡觉', '2027-1-2 1:00']])
    assert.equal(due(AFTER, text), want, text);
  assert.equal(due(EVE, '明天晚上一点提醒我睡觉'), '2027-1-2 1:00');
});

test('a weekday named for the night ends the evening of that weekday, also when said in the small hours', () => {
  assert.equal(due(AFTER, '周五晚上一点提醒我睡觉'), '2027-1-2 1:00');
  assert.equal(due(AFTER, '今晚一点提醒我睡觉'), '2027-1-1 1:00');
});

test('before dawn 后天 counts from the same day as 明天, and a cancel finds it', () => {
  for (const [text, want] of [['后天八点叫我', '2027-1-2 8:00'], ['大后天八点叫我', '2027-1-3 8:00'], ['remind me the day after tomorrow at 8am to leave', '2027-1-2 8:00']])
    assert.equal(due(AFTER, text), want, text);
  assert.ok(fitsSaid(saidWhen('后天八点那个取消', AFTER)!, at(2027, 1, 2, 8), AFTER));
  assert.ok(!fitsSaid(saidWhen('后天八点那个取消', AFTER)!, at(2027, 1, 1, 8), AFTER));
  assert.ok(!fitsSaid(saidWhen('周日八点那个取消', AFTER)!, at(2027, 1, 2, 8), AFTER), 'a weekday stays the calendar one');
});

test('every month, or a day of last month, is not a one-off reminder for the next such date', () => {
  const now = at(2026, 12, 28, 10);
  for (const text of ['每月1号提醒我交房租', '每个月1号提醒我交房租', '上个月3号提醒我那笔钱', '提醒我上个月3号那笔钱'])
    assert.equal(parseReminderRequest(text, now)?.kind, 'unclear', text);
});

test('a weekday with a small-hours clock and no part of the day is marked for her to confirm', () => {
  for (const text of ['周五三点提醒我开会', 'remind me on Friday at 3 to call']) assert.equal(set(XMAS, text).guessed, true, text);
  assert.equal(set(XMAS, '周五凌晨三点提醒我开会').guessed, false);
  assert.equal(set(XMAS, '周一八点提醒我开会').guessed, false);
});

test('next year / last year only move the date they are said with', () => {
  const now = at(2027, 1, 2, 12);
  assert.equal(show(resolveDue('3月5号交明年的计划', now)!), '2027-3-5 18:00');
  assert.equal(show(resolveDue('明天交去年的发票', now)!), '2027-1-3 18:00');
  assert.equal(resolveDue('去年12月31号', now), null);
});

test('before dawn, a cancel said the way the reminder was asked for finds it', () => {
  for (const [ask, cancel] of [['今晚一点提醒我睡觉', '今晚一点那个取消'], ['明晚十二点提醒我许愿', '明晚十二点那个取消'], ['明晚一点提醒我睡觉', '明晚一点那个取消']])
    assert.ok(fitsSaid(saidWhen(cancel, AFTER)!, set(AFTER, ask).dueAt, AFTER), cancel);
});
