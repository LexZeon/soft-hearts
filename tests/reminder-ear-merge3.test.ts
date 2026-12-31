// I-317, before the merge: a skip taken back in the usual words, 「明天别响了」 with several kept, and two days in one sentence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { byEarTurn, byEarUndo } from '../electron/wiring/reminder-ear-wiring';
import { rig, json } from './helpers/reminder-ear-rig';
import { at } from './helpers/repeat-world';

const settle = () => new Promise<void>(resolve => { let n = 0; const turn = (): void => { if (++n > 30) resolve(); else setImmediate(turn); }; turn(); });
type Rig = Awaited<ReturnType<typeof rig>>;
const say = async (r: Rig, said: string, ...ops: object[]) => { const line = await r.say(said, json(...ops)); await settle(); return `${line}\n${(await byEarTurn('later'))!.owed}`; };
const skip = (date: string, id = 'R1') => ({ op: 'skip', id, for: 'day', date });
const world = async (t: import('node:test').TestContext) => { const r = await rig(t); r.daily('拉伸', 9); r.now += 3_600_000; return r; };
const two = async (t: import('node:test').TestContext) => { const r = await world(t); r.daily('吃药', 8); return r; };
const skips = (r: Rig) => r.repeats.all().flatMap(rule => (rule.skips ?? []).map(day => `${rule.what} ${day}`)).sort();
const BACK = ['当我没说', '撤销吧', '把那次恢复', '我改主意了', '恢复吧', 'Undo that', 'Never mind', 'i changed my mind'];

test('just skipped: each usual way of taking it back brings that day back, with no request', async t => {
  for (const said of BACK) {
    const r = await world(t);
    await say(r, '明天拉伸那次不用了', skip('2026-12-29'));
    assert.deepEqual(skips(r), ['拉伸 2026-12-29'], said);
    const asked = r.s.asked.length;
    assert.match(await say(r, said), /收回来了/u, said);
    assert.deepEqual([skips(r), r.s.asked.length - asked], [[], 0], said);
  }
});

test('skipped a while ago: the model is asked, and if nothing is done she is told which day is still off', async t => {
  const r = await world(t);
  r.repeats.skipDay(r.repeats.all()[0]!.id, '2026-12-29', r.now); // from the page, or before a restart: no step here to take back
  const asked = r.s.asked.length;
  assert.match(await say(r, '当我没说'), /12月29日（周二）/u);
  assert.equal(r.s.asked.length - asked, 1);
  await say(r, '把那次恢复', { op: 'unskip', id: 'R1', date: '2026-12-29' });
  assert.deepEqual(skips(r), []);
});

test('no day is off: none of those words is sent', async t => {
  const r = await world(t);
  for (const said of BACK) { const asked = r.s.asked.length; await say(r, said); assert.equal(r.s.asked.length - asked, 0, said); }
});

test('「明天别响了」 with two kept and neither named: asked, nothing stopped', async t => {
  for (const ops of [[skip('2026-12-29'), skip('2026-12-29', 'R2')], [skip('2026-12-29')]]) {
    const r = await two(t);
    assert.match(await say(r, '明天别响了', ...ops), /全部.*哪一条/u);
    assert.deepEqual(skips(r), []);
    await say(r, '全部', skip('2026-12-29'), skip('2026-12-29', 'R2'));
    assert.deepEqual(skips(r), ['吃药 2026-12-29', '拉伸 2026-12-29']);
  }
});

test('the answer may name one', async t => {
  const r = await two(t);
  await say(r, '明天别响了', skip('2026-12-29'), skip('2026-12-29', 'R2'));
  const listed = r.s.asked.at(-1)!, id = /(R\d)：重复[^\n]*「吃药」/u.exec(listed)![1]!;
  await say(r, '吃药那个', skip('2026-12-29', id));
  assert.deepEqual(skips(r), ['吃药 2026-12-29']);
});

test('「都」, a name, or only one kept: stopped without asking', async t => {
  const all = await two(t);
  await say(all, '明天都别响了', skip('2026-12-29'), skip('2026-12-29', 'R2'));
  assert.equal(skips(all).length, 2);
  const named = await two(t);
  await say(named, '明天吃药别响了', skip('2026-12-29'));
  assert.deepEqual(skips(named), ['吃药 2026-12-29']); // R1 is the one at 8:00
  const one = await world(t);
  await say(one, '明天别响了', skip('2026-12-29'));
  assert.equal(skips(one).length, 1, 'one');
});

test('two days in one sentence: both done, told as one thing, and taken back together', async t => {
  const r = await world(t);
  const line = await say(r, '明后天拉伸都不用叫我', skip('2026-12-29'), skip('2026-12-30'));
  assert.match(line, /12月29日（周二）、12月30日（周三）/u);
  assert.equal(line.match(/只跳过了/gu)!.length, 1);
  assert.deepEqual(skips(r), ['拉伸 2026-12-29', '拉伸 2026-12-30']);
  await say(r, '还是照常');
  assert.deepEqual(skips(r), []);
  r.now = at(29, 9, 1); assert.equal(r.speak().length, 1);
});

test('today and tomorrow in one sentence, the button takes both back', async t => {
  const r = await world(t);
  r.now = at(28, 8);
  await say(r, '今天和明天拉伸都不用', { op: 'skip', id: 'R1', for: 'today' }, skip('2026-12-29'));
  assert.deepEqual(skips(r), ['拉伸 2026-12-29']);
  const token = r.s.notes.at(-1)!.undo!;
  assert.equal(byEarUndo(token), true);
  assert.deepEqual(skips(r), []);
  r.now = at(28, 9, 1); assert.equal(r.speak().length, 1);
});

test('the same day twice over is still a bad answer', async t => {
  const r = await world(t);
  await say(r, '明天拉伸不用了', skip('2026-12-29'), skip('2026-12-29'));
  assert.deepEqual(skips(r), []);
});
