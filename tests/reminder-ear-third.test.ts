// I-317: what a third unseen exam found (the sentences here are made up anew): all of an answer or none of it, a failed read of a timed call said so,
// the door drawn by "is there a time, and a wish to be called or to do something to one", vague pauses and forwarded schedules asked about first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { byEarTurn } from '../electron/wiring/reminder-ear-wiring';
import { speaksOfReminders } from '../electron/initiative/moments/by-ear/mention';
import { rig, json } from './helpers/reminder-ear-rig';

const KEPT = ['吃药', '健身'];
const settle = () => new Promise<void>(resolve => { let n = 0; const turn = (): void => { if (++n > 30) resolve(); else setImmediate(turn); }; turn(); });

test('an answer that stops the old one and cannot note the new does nothing, and asks', async t => {
  const r = await rig(t); r.daily('吃药', 8);
  await r.say('吃药的提醒不要了，换成提醒我喝水', json({ op: 'stop', id: 'R1' }, { op: 'add', what: '喝水', days: [1, 2, 3, 4, 5, 6, 7], date: null, time: '08:00' }));
  assert.equal(r.rules().length, 1); assert.equal(r.waiting().length, 1);
  assert.equal(r.s.notes.at(-1)!.ask, '没说几点'); assert.equal(r.s.notes.at(-1)!.undo, undefined);
});

test('other words at the same time are changed in place, and can be taken back', async t => {
  const r = await rig(t); r.daily('吃药', 8);
  await r.say('那个吃药的提醒改成量血压', json({ op: 'change', id: 'R1', what: '量血压', from: null, days: null, date: null, time: null }));
  assert.deepEqual(r.repeats.all().map(rule => [rule.what, rule.hour]), [['量血压', 8]]);
});

test('a timed call that could not be read is said so; a day merely mentioned is not', async t => {
  const r = await rig(t);
  await r.say('明天三点敲我一下', 'not an answer'); await settle();
  assert.equal(r.s.notes.at(-1)?.failed, true);
  await r.say('二十天后下午三点叫我交表', json({ op: 'add', what: '交表', days: null, date: '2027-01-17', time: '15:00' })); await settle();
  assert.equal(r.s.notes.length, 2);
});

test('a pause with no saying how long is asked about first', async t => {
  const r = await rig(t); r.daily('吃药', 8);
  await r.say('暂停一下吃药那个', json({ op: 'stop', id: 'R1', for: 'unsaid' })); await settle();
  assert.equal(r.rules().length, 1);
  assert.match(r.s.notes.at(-1)!.ask!, /停多久/u);
});

test('a passed-on timetable is not sent or noted; she asks whether to', async t => {
  const r = await rig(t);
  for (const text of ['【通知】周五下午三点全员开会', '王老师 14:05\n明天上午九点交材料', '周一 九点 例会\n周三 三点 评审']) {
    r.s.answers.length = 0;
    await r.say(text); await settle();
    assert.equal(r.s.notes.at(-1)?.quoted, true, text);
  }
  assert.equal(r.s.asked.length, 0); assert.deepEqual(r.waiting(), []);
  assert.equal((await byEarTurn('none'))?.line ?? null, null);
});

test('the door: a time and a wish, or a kept one', () => {
  for (const line of ['你小声一点', '过来一点嘛', '我一会儿就回来', '待会儿再说', '以后叫我阿宁', '把那段代码改一下', '帮我把这个文件删了', '我明天三点才能睡']) {
    assert.equal(speaksOfReminders(line, { kept: KEPT, recent: false }), false, line);
  }
  for (const line of ['一刻钟后叫我', '半个钟头以后吱一声', '只设了一次的那个不要了', '早上那个往后挪', '健身改到九点', '下午一点敲我一下', '待会儿叫我', '薬のやつは止めて', '周末换件衣服', '一小时一次叫我喝水']) {
    assert.ok(speaksOfReminders(line, { kept: ['薬', ...KEPT], recent: false }), line);
  }
});
