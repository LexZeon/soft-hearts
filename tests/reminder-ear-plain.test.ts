// I-317: the most ordinary "stop" and "not today" are done in three languages; 「那个」 alone is not asked; an everyday 「换成」 changes nothing;
// a passed-on timetable and two of one name; a call for something that could not be noted is said so.
import test from 'node:test';
import assert from 'node:assert/strict';
import { speaksOfReminders } from '../electron/initiative/moments/by-ear/mention';
import { BY_EAR_SYSTEM } from '../electron/initiative/moments/by-ear/prompt';
import { rig, json } from './helpers/reminder-ear-rig';

const settle = () => new Promise<void>(resolve => { let n = 0; const turn = (): void => { if (++n > 30) resolve(); else setImmediate(turn); }; turn(); });

test('the model is not told that 「不用提醒」 means do nothing', () => {
  assert.doesNotMatch(BY_EAR_SYSTEM, /说"不用提醒"、说别关掉，都不动/u);
  for (const value of ['forever', 'today', 'until', 'unsaid']) assert.match(BY_EAR_SYSTEM, new RegExp(`"${value}"`, 'u'));
});

test('how long it is off decides: 「今天」 on a stop skips today; no value at all asks, never nothing', async t => {
  const r = await rig(t); r.daily('吃药', 8);
  await r.say('今天不用提醒我吃药', json({ op: 'stop', id: 'R1', for: 'today' })); await settle();
  assert.equal(r.rules().length, 1); assert.deepEqual(r.waiting(), ['29日 8:00 吃药']);
  await r.say('吃药的提醒不要了', JSON.stringify({ do: [{ op: 'stop', id: 'R1' }], ask: null })); await settle();
  assert.match(r.s.notes.at(-1)!.ask!, /停多久/u);
});

test('the ordinary sentences get through the door in three languages', () => {
  for (const line of ['不用提醒我吃药了', '以后不要了，那个吃药的', '今天不用叫我吃药', 'No need to call me for my medicine today', "I don't want that medicine one anymore",
    'もう知らせなくていいよ', '今日は知らせないで', '今日は呼ばなくていい', 'あの薬のは、もうやめて']) assert.ok(speaksOfReminders(line, { kept: ['吃药'], recent: false }), line);
});

test('「那个」 or それ with no wish to stop, change or move is not asked', () => {
  for (const line of ['那个电影真好看', '你觉得那个怎么样', '那个人好奇怪', 'それ美味しそう', 'あれ見た？', 'that one looks nice']) assert.equal(speaksOfReminders(line, { kept: ['吃药'], recent: false }), false, line);
  for (const line of ['那个不要了', '那个往后挪', 'それ止めて', 'that one can go', '那声别再喊了']) assert.ok(speaksOfReminders(line, { kept: ['吃药'], recent: false }), line);
});

test('an everyday 「换成」 that names and points at no reminder changes none', async t => {
  const r = await rig(t); r.daily('带便当', 8);
  await r.say('明天要不换成饭团吧', json({ op: 'change', id: 'R1', what: '饭团', from: null, days: null, date: null, time: null })); await settle();
  assert.deepEqual(r.repeats.all().map(rule => rule.what), ['带便当']);
});

test('two of one name, one asked to be stopped: both are not', async t => {
  const r = await rig(t); r.daily('吃药', 8); r.daily('吃药', 20);
  await r.say('吃药那个停掉吧', json({ op: 'stop', id: 'R1' }, { op: 'stop', id: 'R2' })); await settle();
  assert.equal(r.rules().length, 2);
  assert.match(r.s.notes.at(-1)!.ask!, /哪一条/u);
  await r.say('两个吃药的都停掉', json({ op: 'stop', id: 'R1' }, { op: 'stop', id: 'R2' })); await settle();
  assert.equal(r.rules().length, 0);
});

test('a passed-on timetable with 提醒 in it is asked about, not noted', async t => {
  const r = await rig(t);
  for (const text of ['本周日程：\n周三 15:00 评审（提醒）', '会议提醒：12月30日 15:00 全员大会', '周二下午三点开会提醒\n地点 302\n周四下午三点复盘提醒']) {
    await r.say(text); await settle();
    assert.equal(r.s.notes.at(-1)?.quoted, true, text);
  }
  assert.deepEqual(r.waiting(), []);
});

test('a call for something that nothing came of is said to be unread', async t => {
  for (const text of ['老时间叫我', '老时间喊我一声']) {
    const r = await rig(t);
    await r.say(text, json()); await settle();
    assert.equal(r.s.notes.at(-1)?.failed, true, text);
  }
});

test('asked how long, 「以后都不用了」 is read with the question', async t => {
  for (const [first, answer] of [['吃药那个先停一下', '以后都不用了'], ['薬のそれ、ちょっと止めて', 'もういらない']]) {
    const r = await rig(t); r.daily('吃药', 8);
    await r.say(first!, json({ op: 'stop', id: 'R1', for: 'unsaid' })); await settle();
    await r.say(answer!, json({ op: 'stop', id: 'R1' })); await settle();
    assert.equal(r.rules().length, 0, answer);
  }
});

test('「过二十分钟叫我」 the model gives nothing for is noted by what the app reads itself', async t => {
  const r = await rig(t);
  await r.say('过二十分钟叫我收衣服', json()); await settle();
  assert.equal(r.waiting().length, 1);
});

test('「先停一下」 the model takes as for good is still asked about', async t => {
  const r = await rig(t); r.daily('吃药', 8);
  await r.say('吃药那个提醒先停一下', json({ op: 'stop', id: 'R1' })); await settle();
  assert.equal(r.rules().length, 1);
  assert.match(r.s.notes.at(-1)!.ask!, /停多久/u);
});
