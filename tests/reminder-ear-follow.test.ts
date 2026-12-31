// I-317: she asked something (what time, for how long, whether to note a passed-on notice) and the user answers in a few words: the answer is read with
// the thing asked about, for ten minutes, by the same character, nothing else noted in between. Kept in memory only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { byEarHeard, byEarSpoken } from '../electron/wiring/reminder-ear-wiring';
import { rig, json } from './helpers/reminder-ear-rig';
import { at } from './helpers/repeat-world';

const settle = () => new Promise<void>(resolve => { let n = 0; const turn = (): void => { if (++n > 30) resolve(); else setImmediate(turn); }; turn(); });
const ASK = JSON.stringify({ do: [], ask: '没说几点' });
const report = (time: string) => json({ op: 'add', what: '交报告', days: null, date: '2026-12-29', time });

async function asked(t: import('node:test').TestContext) {
  const r = await rig(t);
  await r.say('明天提醒我交报告', ASK); await settle();
  return r;
}

test('no hour said: the few words that answer it are read with what was asked about, and nothing of hers', async t => {
  const r = await asked(t);
  await r.say('九点吧', report('09:00')); await settle();
  assert.deepEqual(r.waiting(), ['29日 9:00 交报告']);
  const sent = r.s.asked.at(-1)!;
  assert.match(sent, /明天提醒我交报告/u); assert.match(sent, /没说几点/u); assert.match(sent, /九点吧/u);
  assert.ok(r.s.notes.at(-1)!.undo);
});

test('still no hour: asked again, and the next answer still goes with it', async t => {
  const r = await asked(t);
  const notes = r.s.notes.length;
  await r.say('早上', report('08:00')); await settle();
  assert.deepEqual(r.waiting(), []);
  assert.equal(r.s.notes.length, notes, 'no hour in it: no line saying not noted');
  await r.say('八点', report('08:00')); await settle();
  assert.deepEqual(r.waiting(), ['29日 8:00 交报告']);
});

test('how long to pause: 「就今天」 skips today only', async t => {
  const r = await rig(t); r.daily('吃药', 8);
  await r.say('暂停一下吃药那个', json({ op: 'stop', id: 'R1', for: 'unsaid' })); await settle();
  await r.say('就今天', json({ op: 'skip', id: 'R1' })); await settle();
  assert.equal(r.rules().length, 1);
  assert.equal(r.s.notes.at(-1)!.items[0]!.action, 'skipped');
});

test('a passed-on notice: 「记吧」 notes it', async t => {
  const r = await rig(t);
  await r.say('【通知】周二下午三点全员开会'); await settle();
  assert.equal(r.s.asked.length, 0);
  await r.say('记吧', json({ op: 'add', what: '全员开会', days: null, date: '2026-12-29', time: '15:00' })); await settle();
  assert.deepEqual(r.waiting(), ['29日 15:00 全员开会']);
});

test('without a question, a few words are not asked about', async t => {
  const r = await rig(t);
  for (const text of ['九点吧', '记吧', '早上', '就今天']) await r.say(text);
  assert.equal(r.s.asked.length, 0);
});

test('something else said, or read as no answer: put down, and not picked up again', async t => {
  const r = await asked(t);
  await r.say('好累啊'); await r.say('九点我还没下班呢，好累', JSON.stringify({ do: [], ask: null, other: true })); await settle();
  const before = r.s.asked.length, notes = r.s.notes.length;
  await r.say('九点吧'); await settle();
  assert.deepEqual([r.s.asked.length, r.s.notes.length, r.waiting()], [before, notes, []]);
});

test('put down: 「算了」, another character, 「允许记录」 off, ten minutes, another reminder made', async t => {
  let now = Date.now(); t.mock.method(Date, 'now', () => now);
  const cases: [string, (r: Awaited<ReturnType<typeof rig>>) => Promise<void> | void][] = [
    ['算了', async r => { await r.say('算了'); }],
    ['character', async r => { r.s.character = 'one'; await r.say('嗯'); r.s.character = 'gene'; }],
    ['recording', async r => { r.s.recording = false; await r.say('嗯'); r.s.recording = true; }],
    ['time', () => { now += 11 * 60_000; }],
    ['another', r => { r.daily('浇花', 18); }],
  ];
  for (const [name, between] of cases) {
    const r = await asked(t);
    await between(r);
    await r.say('九点吧', report('09:00')); await settle();
    assert.equal(r.s.asked.length, 1, name);
  }
});

test('in a call: asked with the next turn, answered in a few words', async t => {
  const r = await rig(t);
  r.s.answers.push(ASK, report('09:00'));
  byEarHeard('u1', '明天提醒我交报告'); await settle();
  assert.match(byEarSpoken('u2', undefined), /没说几点/u);
  assert.equal(byEarHeard('u2', '九点吧'), true); await settle();
  assert.deepEqual(r.waiting(), ['29日 9:00 交报告']);
  assert.equal(at(29, 9) > r.now, true);
});

test('a long sentence of its own is read by itself, without the thing asked about', async t => {
  const r = await asked(t);
  await r.say('周末记得叫我去一趟超市，把过年要用的东西都买回来'); await settle();
  assert.equal(r.s.asked.length, 2);
  assert.doesNotMatch(r.s.asked.at(-1)!, /交报告/u);
});
