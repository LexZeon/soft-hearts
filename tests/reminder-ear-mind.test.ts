// I-317: a long answer is not met with silence; a stop or a skip that says nothing of how long does nothing; 「还是照常」 takes the step back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { byEarTurn, byEarUndo } from '../electron/wiring/reminder-ear-wiring';
import { speaksOfReminders } from '../electron/initiative/moments/by-ear/mention';
import { rig, json } from './helpers/reminder-ear-rig';

const settle = () => new Promise<void>(resolve => { let n = 0; const turn = (): void => { if (++n > 30) resolve(); else setImmediate(turn); }; turn(); });
const ASK = JSON.stringify({ do: [], ask: '没说几点' });

test('an answer is as long as its width: a short English sentence fits, a longer one is said to be unread', async t => {
  const r = await rig(t);
  await r.say('remind me to hand in the report tomorrow', ASK); await settle();
  await r.say('quarter to nine this evening, please', json({ op: 'add', what: 'report', days: null, date: '2026-12-28', time: '20:45' })); await settle();
  assert.deepEqual(r.waiting(), ['28日 20:45 report']);
  await r.say('明天提醒我交报告', ASK); await settle();
  const asked = r.s.asked.length;
  await r.say('那就定在晚上九点好了因为那时候我应该已经吃完饭洗完澡了'); await settle();
  assert.equal(r.s.asked.length, asked);
  assert.equal(r.s.notes.at(-1)!.failed, true);
});

test('a stop or a skip with no saying how long does nothing and asks, whatever the words', async t => {
  const r = await rig(t); r.daily('吃药', 8);
  for (const [text, op] of [['吃药那个先停一停', { op: 'stop', id: 'R1', for: 'unsaid' }], ['吃药缓一缓', { op: 'skip', id: 'R1', for: '' }], ['薬のそれ、ちょっと休みたい', { op: 'stop', id: 'R1', for: 'until' }]] as const) {
    await r.say(text, json(op)); await settle();
    assert.equal(r.rules().length, 1, text); assert.deepEqual(r.waiting(), ['28日 8:00 吃药'], text);
    assert.match(r.s.notes.at(-1)!.ask!, /停多久/u, text);
  }
});

test('「算了还是照常」 takes the step back by the same way as the button', async t => {
  const r = await rig(t); r.daily('吃药', 8);
  await r.say('吃药的提醒不要了', json({ op: 'stop', id: 'R1' })); await settle();
  assert.equal(r.rules().length, 0);
  const token = r.s.notes.at(-1)!.undo!, asked = r.s.asked.length;
  await r.say('算了，还是照常吧'); await settle();
  assert.equal(r.rules().length, 1); assert.equal(r.s.asked.length, asked);
  assert.equal(r.s.notes.at(-1)!.reverted, true);
  assert.equal(byEarUndo(token), false);
  await r.say('还是留着吧'); await settle();
  assert.equal(r.rules().length, 1);
  assert.equal((await byEarTurn('x'))?.line ?? null, null);
});

test('after something was only noted, 「还是照常」 takes nothing back', async t => {
  const r = await rig(t);
  await r.say('每天八点提醒我吃药', json({ op: 'add', what: '吃药', days: [1, 2, 3, 4, 5, 6, 7], date: null, time: '08:00' })); await settle();
  await r.say('还是照常吧'); await settle();
  assert.equal(r.rules().length, 1);
});

test('pointing at one is asked, in Chinese, Japanese and English', () => {
  for (const line of ['那声别再喊了', '那个铃明天不用了', '那条往后挪', 'それ止めて', 'あれは今日は休み', 'その名前を変えて', 'that one can go']) {
    assert.ok(speaksOfReminders(line, { kept: ['吃药'], recent: false }), line);
    assert.equal(speaksOfReminders(line, { kept: [], recent: false }), false, line);
  }
  assert.equal(speaksOfReminders('那个，我想说个事', { kept: ['吃药'], recent: false }), false);
});
