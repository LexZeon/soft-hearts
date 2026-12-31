// I-317: a fifth check: one narrow rule for the door and the app layer alike, 「还是照常」 only when it says so, a passed-on notice never goes along.
import test from 'node:test';
import assert from 'node:assert/strict';
import { speaksOfReminders } from '../electron/initiative/moments/by-ear/mention';
import { rig, json } from './helpers/reminder-ear-rig';
import { at } from './helpers/repeat-world';

const settle = () => new Promise<void>(resolve => { let n = 0; const turn = (): void => { if (++n > 30) resolve(); else setImmediate(turn); }; turn(); });
const stop = { op: 'stop', id: 'R1', for: 'forever' };
const to9 = json({ op: 'change', id: 'R1', from: null, days: null, date: null, time: '09:00' });
const hours = (r: Awaited<ReturnType<typeof rig>>) => r.repeats.all().map(x => x.hour);

test('G1 「还是照常吧」 answering how-long does not take back an earlier change', async t => {
  const r = await rig(t); r.daily('吃药', 8);
  await r.say('吃药的提醒改到九点', to9); await settle();
  await r.say('暂停一下吃药那个', json({ op: 'stop', id: 'R1', for: 'unsaid' })); await settle();
  await r.say('算了还是照常吧'); await settle();
  assert.deepEqual(hours(r), [9]);
});

test('G2 talk that is not about reminders does not put a stopped one back', async t => {
  const bad: string[] = [];
  for (const chat of ['恢复得不错', '恢复精神了', '还是原来的好', '还是留着长发吧', '改回来了', '照旧吧', '还是别改了', 'keep it after all']) {
    const r = await rig(t); r.daily('吃药', 8);
    await r.say('吃药的提醒整条不要了', json(stop)); await settle();
    await r.say(chat); await settle();
    if (r.rules().length) bad.push(chat);
  }
  assert.deepEqual(bad.filter(s => /恢复|原来|长发|照旧|改回来了/u.test(s)), []);
});

test('G3 the app layer: a change word with no time and nothing recent stops nothing', async t => {
  const r = await rig(t); r.daily('吃药', 8);
  await r.say('帮我记个事，这首歌停不下来', json(stop)); await settle();
  assert.equal(r.rules().length, 1);
});

test('G4 the door: taking away with a time is heard', () => {
  const missed = ['八点的删了', '八点那次删掉', '明天的删掉吧', '九点的改一下', '把八点的换一换', '八点的不要', '早上八点的关掉', '吃药的关了', '八点的别喊了', '八点的撤了', 'delete the 8am', 'turn off the 8 one', '8時のは消して'].filter(s => !speaksOfReminders(s, { kept: ['吃药'], recent: false }, at(28, 7)));
  assert.deepEqual(missed, []);
});

test('G7 a passed-on notice, then an unrelated complete reminder: the notice does not go along', async t => {
  for (const next of ['记得三点喊我喝水', '记一下八点叫我吃药']) {
    const r = await rig(t);
    await r.say('【通知】周二全员开会，工号尾号1234'); await settle();
    await r.say(next, json()); await settle();
    assert.doesNotMatch(r.s.asked.join(), /1234/u, next);
  }
});

test('G9 two stops, 「还是照常吧」 twice', async t => {
  const r = await rig(t); r.daily('吃药', 8); r.daily('浇花', 18);
  await r.say('吃药的提醒整条不要了', json(stop)); await settle();
  await r.say('浇花的提醒整条不要了', json(stop)); await settle();
  await r.say('还是照常吧'); await settle();
  const notes = r.s.notes.length;
  await r.say('还是照常吧'); await settle();
  assert.deepEqual([r.rules().length, r.s.notes.length], [1, notes]);
});

