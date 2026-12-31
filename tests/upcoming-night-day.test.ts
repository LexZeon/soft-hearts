/**
 * "明天 / 后天" said after midnight and before sleeping: the plan she remembers and the reminder count the same day
 * (shared/foundation/said-day.ts), and the day is counted from when those words were said, not from when the chat segment began.
 * Fake local times only.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseReminderRequest } from '../shared/behaviors/moments/reminder-parse';
import { resolveDue } from '../shared/behaviors/upcoming/due';
import { extractUpcoming } from '../shared/behaviors/upcoming/prompt';

/** 2026-12-dd hh:mm local. The 16th is a Wednesday. */
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
const show = (ms: number | null) => { if (ms === null) return 'null'; const d = new Date(ms); return `${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const due = (words: string, when: number) => show(resolveDue(words, when));

test('at 00:30, 明天 and 后天 are counted from the day not yet slept off', () => {
  const rows: [string, string][] = [
    ['明天下午三点', '16 17:00'], ['明天下午', '16 18:00'], ['明天', '16 18:00'], ['明天上午', '16 12:00'], ['明早', '16 12:00'], ['明天早上八点', '16 10:00'],
    ['明晚', '17 08:00'], ['明天晚上八点', '16 22:00'], ['明天晚上十二点', '17 02:00'], ['后天', '17 18:00'], ['后天下午', '17 18:00'], ['大后天', '18 18:00'],
  ];
  for (const [words, expected] of rows) assert.equal(due(words, at(16, 0, 30)), expected, words);
});

test('the small hours named with 明天 are the next calendar day, as for a reminder', () => {
  assert.equal(due('明天凌晨两点', at(16, 0, 30)), '17 04:00');
  assert.equal(due('明天凌晨', at(16, 0, 30)), '17 12:00');
  assert.equal(due('明天半夜两点', at(16, 0, 30)).split(' ')[0], '17');
});

test('the day ends at 05:00: before it "明天" is the coming morning, from it on the next date', () => {
  assert.equal(due('明天下午', at(16, 4, 59)), '16 18:00');
  assert.equal(due('明天下午', at(16, 5, 0)), '17 18:00');
  assert.equal(due('明天下午', at(16, 23, 50)), '17 18:00');
});

test('a weekday, a date and "三天后" are read from the calendar day, before dawn too', () => {
  for (const hour of [0, 10]) {
    assert.equal(due('周五下午', at(16, hour, 30)), '18 18:00');
    assert.equal(due('下周三', at(16, hour, 30)), '23 18:00');
    assert.equal(due('20号下午', at(16, hour, 30)), '20 18:00');
    assert.equal(due('3天后', at(16, hour, 30)), '19 18:00');
    assert.equal(due('今天下午', at(16, hour, 30)), '16 18:00');
  }
});

test('the reminder and the plan agree on the day', () => {
  for (const said of [at(16, 0, 30), at(16, 4, 59), at(16, 5, 0), at(16, 22, 0)]) for (const words of ['明天下午三点', '后天下午三点', '大后天下午三点', '明天早上八点']) {
    const reminder = parseReminderRequest(`${words}提醒我去面试`, said);
    assert.ok(reminder?.kind === 'set', words);
    assert.equal(new Date(resolveDue(words, said)!).getDate(), new Date(reminder.dueAt).getDate(), `${words} said at ${show(said)}`);
  }
});

test('an evening or night clock said with 明天 is read as the reminder reads it, so she never asks before the thing', () => {
  const rows = ['明晚一点', '明天晚上两点', '明天夜里三点', '明天晚上零点', '明天半夜十二点', '明天凌晨十二点', '后天晚上一点', '大后天夜里两点'];
  for (const said of [at(16, 0, 30), at(16, 10, 0)]) for (const words of rows) {
    const reminder = parseReminderRequest(`${words}提醒我去面试`, said);
    assert.ok(reminder?.kind === 'set', words);
    assert.equal(due(words, said), show(reminder.dueAt + 2 * 3_600_000), `${words} said at ${show(said)}`);
  }
  // 傍晚 is an evening hour too: 明天傍晚八点 is not eight in the morning.
  assert.equal(due('明天傍晚八点', at(16, 0, 30)), '16 22:00');
  assert.equal(due('明天傍晚六点', at(16, 0, 30)), '16 20:00');
});

const answer = JSON.stringify({ upcoming: [{ what: '去面试', when: '明天下午' }] });
const dueFrom = (segmentAt: number, messages: { role: string; content: string; at?: number }[]) => show(extractUpcoming(answer, messages, { at: segmentAt })[0]?.dueAt ?? null);

test('the day is counted from when the sentence with those words was said, not from when the segment began', () => {
  assert.equal(dueFrom(at(16, 4, 0), [{ role: 'user', content: '睡不着', at: at(16, 4, 0) }, { role: 'user', content: '我明天下午面试', at: at(16, 10, 0) }]), '17 18:00', 'said at ten in the morning');
  assert.equal(dueFrom(at(15, 23, 50), [{ role: 'user', content: '还没睡', at: at(15, 23, 50) }, { role: 'user', content: '我明天下午面试', at: at(16, 0, 30) }]), '16 18:00', 'said after midnight');
  assert.equal(dueFrom(at(16, 0, 30), [{ role: 'user', content: '我明天下午面试', at: at(16, 0, 30) }, { role: 'assistant', content: '明天下午呀', at: at(16, 10, 0) }]), '16 18:00', 'her words do not move it');
  assert.equal(dueFrom(at(16, 4, 0), [{ role: 'user', content: '我明天下午面试', at: at(16, 4, 0) }, { role: 'user', content: '对，明天下午面试', at: at(16, 10, 0) }]), '17 18:00', 'the last time it was said');
  assert.equal(dueFrom(at(16, 0, 30), [{ role: 'user', content: '我明天下午面试' }]), '16 18:00', 'no time known: the segment start, as before');
});

test('a weekday night can run into the next day without moving the weekday morning', () => {
  for (const [words, want] of [
    ['周五夜里两点我要去接人', '19 04:00'], ['星期五晚上一点半去接车', '19 03:30'],
    ['礼拜六夜里零点交接', '20 02:00'], ['下周一晚上三点出发', '22 05:00'],
    ['本周日夜里四点半到站', '21 06:30'], ['这星期四晚上十二点关门', '18 02:00'],
    ['周五凌晨两点去接人', '18 04:00'], ['周五下午两点去接人', '18 16:00'],
    ['周五晚上八点看电影', '18 22:00'], ['周五上午九点开会', '18 11:00'],
    ['上周五夜里两点我去接了人', 'null'],
    ['周五下午两点到晚上要值班', '18 16:00'], ['周五中午12点到晚上值班', '18 14:00'], ['周五下午一点到晚上十点上班', '18 15:00'], ['周五两点面试，晚上睡不着', '18 16:00'],
  ]) {
    assert.equal(due(words, at(16, 10)), want, words);
    assert.equal(due(words, at(16, 0, 30)), want, words);
  }
});
