// C829. Local Monday, 28 Dec 2026 at 10:00. Expected dates are calendar literals, independent of both parsers.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseReminderRequest } from '../shared/behaviors/moments/reminder-parse';
import { resolveDue } from '../shared/behaviors/upcoming/due';

const dec = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
const jan = (day: number, hour: number, year = 2027) => new Date(year, 0, day, hour).getTime();
const now = dec(28, 10);
function ask(text: string) {
  const r = parseReminderRequest(text, now);
  assert.ok(r?.kind === 'unclear', text + ' → ' + JSON.stringify(r));
  return r;
}
function set(text: string, when: number) {
  const r = parseReminderRequest(text, now);
  assert.ok(r?.kind === 'set', text + ' → ' + JSON.stringify(r));
  assert.equal(r.dueAt, when, text);
  return r;
}

test('an unresolved day cannot silently become a bare clock in a reminder or plan', () => {
  for (const words of [
    '周末上午十点', '这个周末早上九点', '这周末八点', '下周末早上九点', '周六周日早上八点',
    '月底上午九点', '下个月初九点', '春节早上八点', '情人节晚上七点', '圣诞节早上八点',
    '除夕晚上八点', '清明那天早上八点', '高考那天早上六点',
  ]) {
    ask(words + '提醒我出门');
    assert.equal(resolveDue(words, now), null, words);
  }
  ask('周末上午十点提醒我买菜');
  ask('提醒我周末上午十点买菜');
  ask('请提醒我春节早上八点出门');
});

test('C835: a weekly phrase with a clock picks just the next occurrence', () => {
  assert.deepEqual(set('每周五晚上八点提醒我倒垃圾', jan(1, 20)),
    { kind: 'set', dueAt: jan(1, 20), what: '倒垃圾', guessed: false });
  set('请提醒我每周五晚上八点倒垃圾', jan(1, 20));
  set('每周一晚上八点提醒我倒垃圾', dec(28, 20));
  set('每周一早上八点提醒我倒垃圾', jan(4, 8));
  set('remind me every Friday at 8pm to take out the trash', jan(1, 20));
  ask('每周五提醒我倒垃圾');
  ask('每周五晚上提醒我倒垃圾');
  ask('每周六周日早上八点提醒我买菜');
  assert.notEqual(parseReminderRequest('别在每周五晚上八点提醒我倒垃圾', now)?.kind, 'set');
  assert.equal(set('明天早上八点提醒我看工作日报', dec(29, 8)).what, '看工作日报');
});

test('C835: workdays use the nearest future Monday–Friday clock, including New Year', () => {
  const text = '工作日早上七点半叫我起床';
  const at = (day: number, hour: number, minute = 0) => new Date(2027, 0, day, hour, minute).getTime();
  for (const [from, dueAt] of [
    [at(1, 20), at(4, 7, 30)], [at(2, 6), at(4, 7, 30)], [at(3, 6), at(4, 7, 30)],
    [at(1, 7, 29), at(1, 7, 30)], [at(4, 7, 30), at(5, 7, 30)],
  ] as const) assert.deepEqual(parseReminderRequest(text, from), { kind: 'set', dueAt, what: '起床', guessed: false });
  set('工作日早上七点提醒我出门', dec(29, 7));
  set('提醒我工作日早上七点出门', dec(29, 7));
  ask('非工作日早上八点提醒我出门');
  ask('三个工作日早上八点提醒我出门');
  ask('工作日提醒我出门');
  assert.equal(resolveDue('工作日早上七点', now), null); // plans have no new rule
});

test('English: a leftover day before the clock is not an invitation to guess', () => {
  for (const text of [
    'remind me this weekend at 8 to buy milk', 'remind me on christmas at 8am to call mom',
    'remind me at the end of the month at 9am to pay rent', 'remind me next month at 9am to pay rent',
  ]) ask(text);
  set('remind me tomorrow at 8am to call mom', dec(29, 8));
  set('remind me on friday at 8pm to call mom', jan(1, 20));
  set('please remind me at 8am to buy milk', dec(29, 8));
});

test('a past year never rolls forward; distant plans keep their dates beyond the reminder horizon', () => {
  ask('去年1月3日提醒我出门');
  assert.equal(resolveDue('去年1月3日', now), null);
  for (const [words, due] of [['下下周一八点', jan(11, 10)], ['后年1月3日', jan(3, 18, 2028)]] as const) {
    assert.equal(ask(words + '提醒我出门').why, 'far', words);
    assert.equal(resolveDue(words, now), due, words);
  }
});

test('named day and period stay together; plans follow the actual clock by two hours', () => {
  for (const [words, when] of [
    ['周五深夜十一点', jan(1, 23)], ['周五深夜一点', jan(2, 1)],
    ['周五夜晚九点', jan(1, 21)], ['明天夜晚九点', dec(29, 21)], ['周五夜间两点', jan(2, 2)],
    ['周五午后三点', jan(1, 15)], ['后天午后三点', dec(30, 15)], ['周五大清早七点', jan(1, 7)],
    ['周五大半夜两点', jan(1, 2)], ['周五后半夜两点', jan(1, 2)], ['周五半夜两点', jan(1, 2)],
    ['周五夜里两点', jan(2, 2)], ['周五晚上九点', jan(1, 21)], ['周五下午三点', jan(1, 15)],
    ['明天早上八点', dec(29, 8)], ['今晚八点', dec(28, 20)], ['后天上午十点', dec(30, 10)],
    ['1月3日上午九点', jan(3, 9)], ['下周一早上八点', jan(4, 8)], ['元旦早上八点', jan(1, 8)],
  ] as const) {
    assert.equal(set(words + '提醒我出门', when).guessed, false, words);
    assert.equal(resolveDue(words, now), when + 2 * 3_600_000, words);
  }
});

test('keep the action, politeness, one-shot daily wording and relative delays', () => {
  assert.equal(set('开会八点提醒我', dec(28, 20)).what, '开会');
  set('麻烦你明天早上八点提醒我买菜', dec(29, 8));
  set('请八点提醒我买菜', dec(28, 20));
  assert.match(set('明天早上八点提醒我买春节礼物', dec(29, 8)).what, /春节礼物/u);
  assert.equal(set('每天八点提醒我出门', dec(28, 20)).guessed, true);
  set('每天早上八点提醒我出门', dec(29, 8));
  set('remind me every day at 8am to take my pills', dec(29, 8));
  for (const words of ['每天八点', '每天早上八点']) assert.equal(resolveDue(words, now), dec(29, 10), words);
  set('半小时后提醒我出门', dec(28, 10, 30));
  set('十分钟后提醒我出门', dec(28, 10, 10));
  assert.equal(resolveDue('十分钟后', now), dec(28, 12, 10));
});

test('a comma keeps the adjacent day, but the errand after to is still the errand', () => {
  for (const word of ['周末', '春节']) {
    ask(word + '，早上八点提醒我出门');
    assert.equal(resolveDue(word + '，早上八点', now), null);
  }
  set('周五，早上八点提醒我出门', jan(1, 8));
  set('请于下午三点提醒我开会', dec(28, 15));
  ask('remind me at 8am Christmas Day to call mom');
  ask('remind me next month, at 8am to get milk');
  set('remind me at 8am to buy Christmas gifts', dec(29, 8));
  ask('夏令营开放那天八点提醒我接人');
});

test('an impossible calendar date is not a free-standing time; keep a real leap day', () => {
  for (const words of ['明年2月29日早上八点', '4月31号下午三点', '后年2月30日晚上']) {
    ask(words + '提醒我出门');
    assert.equal(resolveDue(words, now), null, words);
  }
  assert.equal(resolveDue('后年2月29日早上八点', now), new Date(2028, 1, 29, 10).getTime());
});

test('vacation spans still need a day even with no task or no part of day', () => {
  for (const words of ['国庆长假八点', '寒假早上八点', '暑假，上午十点']) {
    ask(words + '提醒我');
    ask(words + '提醒我出门');
    assert.equal(resolveDue(words, now), null, words);
  }
  assert.equal(set('开会八点提醒我', dec(28, 20)).what, '开会');
  assert.match(set('明早八点提醒我安排暑假行程', dec(29, 8)).what, /暑假行程/u);
});

test('as usual is not a date and does not excuse an unknown date beside it', () => {
  const r = set('remind me at 8am as usual to take my pills', dec(29, 8));
  assert.equal(r.what, 'take my pills');
  ask('remind me at 8am as usual Christmas Day to call mom');
});

test('only a word of the calendar asks which day: a person, an errand or politeness before the clock does not', () => {
  const from = dec(28, 15, 20);
  for (const [text, when] of [
    ['提醒我和妈妈八点视频', dec(28, 20)], ['提醒我跟老板四点开会', dec(28, 16)], ['提醒我晚饭后八点吃药', dec(28, 20)],
    ['提醒我一下八点吃药', dec(28, 20)], ['等会儿八点提醒我吃药', dec(28, 20)], ['最迟五点提醒我出门', dec(28, 17)],
    ['亲爱的八点提醒我吃药', dec(28, 20)], ['提醒我超市九点关门', dec(28, 21)], ['提醒我节目八点开始', dec(28, 20)],
    ['提醒我3号线八点关门', dec(28, 20)], ['提醒我和小月八点吃饭', dec(28, 20)], ['我这个月好忙，八点提醒我交报表', dec(28, 20)],
    ['remind me after work at 7 pm to buy milk', dec(28, 19)], ['remind me before bed at 11 pm to lock the door', dec(28, 23)],
    ['remind me at 8 pm on the dot to log in', dec(28, 20)], ['on my way home at 6 pm remind me to buy milk', dec(28, 18)],
    ['have a nice day and at 9 pm remind me to sleep', dec(28, 21)],
  ] as const) {
    const r = parseReminderRequest(text, from);
    assert.ok(r?.kind === 'set', text + ' → ' + JSON.stringify(r));
    assert.equal(r.dueAt, when, text);
  }
  for (const text of ['提醒我中秋八点打电话', '月底八点提醒我交房租', '过节八点提醒我打电话', 'remind me on Christmas Eve at 5 pm to call'])
    assert.equal(parseReminderRequest(text, from)?.kind, 'unclear', text);
});

test('明日 is tomorrow and 今日 today, and today at eight said in the afternoon is tonight', () => {
  const from = dec(28, 15, 20), at = (text: string) => { const r = parseReminderRequest(text, from); assert.ok(r?.kind === 'set', text + ' → ' + JSON.stringify(r)); return r; };
  assert.equal(at('明日早上八点提醒我吃药').dueAt, dec(29, 8));
  assert.equal(at('明儿八点提醒我吃药').dueAt, dec(29, 8));
  for (const text of ['今日八点提醒我吃药', '今天八点提醒我吃药', '提醒我今天八点吃药']) {
    assert.equal(at(text).dueAt, dec(28, 20), text);
    assert.equal(at(text).guessed, true, text);
    assert.equal(at(text).what, '吃药', text);
  }
  assert.match(at('提醒我八点玩明日方舟').what, /明日方舟/u);
  const over = parseReminderRequest('今天早上八点提醒我吃药', from);
  assert.ok(over?.kind === 'unclear' && over.why === 'past');
});
