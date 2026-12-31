// I-317: a stop that never got to the model: she is given the fact that nothing was done. And two things that must not count as passed on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { byEarHeard, byEarSpoken } from '../electron/wiring/reminder-ear-wiring';
import { FORWARDED } from '../electron/initiative/moments/by-ear/mention';
import { orUnheard } from '../electron/initiative/moments/by-ear/words';
import { rig, json } from './helpers/reminder-ear-rig';

const settle = () => new Promise<void>(resolve => { let n = 0; const turn = (): void => { if (++n > 30) resolve(); else setImmediate(turn); }; turn(); });
const UNHEARD = /没有停、改或删掉任何提醒/u, WAITING = /还在等用户说停多久/u;

test('a short stop that did not get through the door: she is told nothing was done, at no cost', async t => {
  const r = await rig(t); r.daily('吃药', 8);
  for (const text of ['不要了', '关掉吧', '停掉吧', '算了不用了', '停了吧', 'stop it', 'turn it off', 'never mind', '止めて', 'やめて', '以后免了', '这个不需要了', '别喊我喂鱼了']) {
    const line = await r.say(text);
    assert.match(line, UNHEARD, text); assert.doesNotMatch(line, WAITING, text);
  }
  assert.equal(r.s.asked.length, 0); assert.equal(r.s.notes.length, 0); assert.equal(r.rules().length, 1);
});

test('not a word of it: nothing kept, plain talk, a long sentence, or the switch off', async t => {
  const r = await rig(t);
  assert.equal(await r.say('关掉吧'), '');
  r.daily('吃药', 8);
  for (const text of ['今天天气不错', '这部电影我看了一半就停下来去做别的事情了，后来也一直没有接着看']) assert.equal(await r.say(text), '', text);
  r.s.on = false; assert.equal(await r.say('关掉吧'), '');
});

test('asked how long and answered with something not recognised: still waiting, and said so', async t => {
  const r = await rig(t); r.daily('吃药', 8);
  await r.say('吃药那个先停一下', json({ op: 'stop', id: 'R1', for: 'unsaid' })); await settle();
  const line = await r.say('随便你');
  assert.match(line, UNHEARD); assert.match(line, WAITING);
  assert.equal(r.rules().length, 1);
});

test('in a call too', async t => {
  const r = await rig(t); r.daily('吃药', 8);
  assert.equal(byEarHeard('u', '关掉吧'), false);
  assert.match(byEarSpoken('u', '关掉吧'), UNHEARD);
});

test('two lines with 点 in them are talk, not a timetable', async t => {
  const r = await rig(t);
  for (const text of ['今天有点累\n想早点睡', '好累啊，有点困\n你也早点睡', '这个有点贵\n便宜点就好了']) assert.doesNotMatch(text, FORWARDED, text);
  for (const text of ['今天有点累\n想早点睡', '好累啊，有点困\n你也早点睡', '这个有点贵\n便宜点就好了']) await r.say(text);
  assert.equal(r.s.notes.length, 0);
  await r.say('周一 九点 例会\n周三 十一点 评审'); await settle();
  assert.equal(r.s.notes.at(-1)?.quoted, true);
});

test('a reminder of its own after a passed-on notice goes without the notice', async t => {
  for (const next of ['记一下八点交房租', '帮我记一下八点交房租']) {
    const r = await rig(t);
    await r.say('【通知】周二全员开会，工号尾号1234'); await settle();
    await r.say(next, json()); await settle();
    assert.equal(r.s.asked.length, 1, next); assert.doesNotMatch(r.s.asked[0]!, /1234/u, next);
  }
});

test('the fact goes in only when nothing else had anything to say', () => {
  assert.equal(orUnheard('', '', '（事实）'), '（事实）');
  assert.equal(orUnheard('（记下了）', '', '（事实）'), '（记下了）');
  assert.equal(orUnheard('', '（闹钟取消了）', '（事实）'), '');
  assert.equal(orUnheard('', '', undefined), '');
});
