// Everyday words the reminders misread (2026-12-25, docs/claude/2026-12-25-night-words.md). All made up.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseReminderRequest } from '../shared/behaviors/moments/reminder-parse';

const NOW = new Date(2026, 11, 25, 15, 0).getTime();
const read = (say: string, ringing?: boolean): string => {
  const r = parseReminderRequest(say, NOW, 40, ringing);
  if (!r) return '-';
  if (r.kind === 'cancel') return r.also ? 'cancel+set' : 'cancel';
  if (r.kind === 'unclear') return `ask [${r.what}]`;
  const due = new Date(r.dueAt);
  return `${due.getDate()} ${due.getHours()}:${String(due.getMinutes()).padStart(2, '0')}${r.guessed ? '?' : ''} [${r.what}]`;
};
const all = (says: readonly string[], want: string) => assert.deepEqual(says.map(say => `${say} => ${read(say)}`), says.map(say => `${say} => ${want}`));

test('taking away the one that calls them up, named with its hour in the middle', () => {
  all(['叫我起床的八点闹钟取消', '取消叫我起床的八点闹钟', '叫我起床的明早八点那个闹钟删掉', '提醒我开会的下午三点提醒不要了'], 'cancel');
});

test('asking whether, with 了, asks for nothing to be noted', () => {
  all(['要不要八点叫我起床了', '要不要叫我起床了', '要不要八点叫我起来了？'], '-');
  all(['要不要八点叫我'], '25 20:00? []');
});

test('words about the other ones are not what to be reminded of', () => {
  all(['八点叫我就行', '八点叫我就行了', '八点叫我就好，其他的不用了', '八点叫我就行，别的不用了', '八点叫我，别的不用了'], '25 20:00? []');
  all(['八点提醒我就行李打个包'], '25 20:00? [就行李打个包]');
});

test('a bit later is not one o’clock', () => {
  all(['晚一点叫我', '迟一点叫我', '晚一点儿叫我', '迟点叫我'], '25 15:20? []');
  all(['早一点叫我'], 'ask []');
  assert.equal(read('温柔一点叫我'), '-');
  assert.equal(read('大声一点叫我起床'), 'ask [起床]');
  assert.equal(read('明天晚一点叫我'), '26 9:00? []');
  // One o'clock is still one o'clock.
  assert.equal(read('一点叫我'), '26 1:00? []');
  assert.match(read('晚一点钟叫我'), /^26 1:00\? /u);
});

test('quarters of an hour are a span', () => {
  assert.equal(read('再过一刻钟叫我'), '25 15:15 []');
  assert.equal(read('一刻钟后叫我'), '25 15:15 []');
  assert.equal(read('过三刻钟提醒我关火'), '25 15:45 [关火]');
  assert.equal(read('再过半小时叫我'), '25 15:30 []');
  assert.equal(read('过半个钟头叫我'), '25 15:30 []');
});

test('a.m. and p.m. written with dots still point at the one to cancel', () => {
  all(['cancel the 8 a.m. reminder', 'cancel my 8 p.m. reminder', 'Cancel the 9:30 A.M. one'], 'cancel');
});

test('hushing words cancel only while one is going off', () => {
  const hush = ['关掉', '关了吧', '别响了', '别叫了', '好了，关掉吧', '把它关了', 'turn it off', 'stop ringing'];
  for (const say of hush) {
    assert.equal(read(say), '-', say);
    assert.equal(read(say, true), 'cancel', say);
  }
  for (const say of ['关掉空调', '别关掉', '把灯关了吧', '别响了我马上起', '关了吗']) assert.equal(read(say, true), '-', say);
});

test('a reminder about cancelling or switching off is still a reminder', () => {
  assert.equal(read('提醒我八点取消订阅'), '25 20:00? [取消订阅]');
  assert.equal(read('八点提醒我取消会员'), '25 20:00? [取消会员]');
  assert.equal(read('提醒我八点关掉空调', true), '25 20:00? [关掉空调]');
});

// Second look at the same night: sentences the first version had made worse.
test('“晚一点” that is part of what is to be said or done stays in the words', () => {
  assert.equal(read('八点提醒我跟妈妈说我会晚一点到'), '25 20:00? [跟妈妈说我会晚一点到]');
  assert.equal(read('八点提醒我告诉他迟一点来'), '25 20:00? [告诉他迟一点来]');
  assert.equal(read('明天早上八点提醒我晚一点出门'), '26 8:00 [晚一点出门]');
  assert.equal(read('提醒我跟他说我晚一点到'), 'ask [跟他说我晚一点到]');
  assert.equal(read('提醒我晚一点吃药'), '25 15:20? [吃药]');
  assert.equal(read('晚一点的时候叫我'), '25 15:20? []');
  assert.equal(read('不用晚一点叫我了'), '-');
});

test('one o’clock of every night, of the evening and nearly reached is still a clock', () => {
  assert.equal(read('每晚一点提醒我睡觉'), '26 1:00? [睡觉]');
  assert.equal(read('傍晚一点叫我'), '26 13:00 []');
  for (const say of ['快一点了叫我', '快一点的时候叫我']) assert.match(read(say), /^26 1:00\? /u, say);
  assert.match(read('快一点了，叫我睡觉'), /^26 1:00\? /u);
});

test('“要不要” is only taken out right in front of the calling', () => {
  all(['要不要八点叫我', '要不要你八点叫我'], '25 20:00? []');
  assert.equal(read('看看要不要带伞，八点提醒我'), '25 20:00? [看看要不要带伞]');
  assert.equal(read('问一下他周末要不要来，八点提醒我'), '25 20:00? [问一下他周末要不要来]');
});

test('an alarm named with its hour behind “那个” is taken away too', () => {
  all(['叫我起床的那个八点的闹钟删掉吧', '叫我起床的那个明天早上八点的闹钟取消'], 'cancel');
});

test('dotted a.m. does not stay behind as what to be reminded of', () => {
  assert.equal(read('wake me up at 7 a.m. tomorrow'), '26 7:00 []');
});
