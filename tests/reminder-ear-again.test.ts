// I-317: what a second check found: moving one time and then changing again, taking back by number, a call's sentence that grows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { byEarHear, byEarHeard, byEarSpoken, byEarUndo, byEarTurn } from '../electron/wiring/reminder-ear-wiring';
import { rig, json } from './helpers/reminder-ear-rig';
import { at, when } from './helpers/repeat-world';

const all = [1,2,3,4,5,6,7];
const change = (id: string, time: string, date: string | null = null, from: string | null = null) => ({ op: 'change', id, from, days: null, date, time });
const tickAll = (r: Awaited<ReturnType<typeof rig>>, until: number) => { const said: string[] = []; while (r.now < until) { r.now += 30 * 60_000; for (const w of r.speak()) said.push(`${when(r.now)} ${w}`); } return said; };
const answered = (r: Awaited<ReturnType<typeof rig>>) => new Promise(res => setTimeout(res, 60));

test('M0 move one time: across a month, to earlier the same day, then undone', async t => {
  const r = await rig(t); r.daily('吃药', 8);
  r.now = at(31, 9); r.speak();
  await r.say('元旦那次挪到早上七点', json(change('R1', '07:00', '2027-01-01', '2027-01-01')));
  assert.deepEqual(tickAll(r, at(33, 12)), ['1日 7:00 吃药', '2日 8:00 吃药']);
  const q = await rig(t); q.daily('吃药', 8); q.now = at(31, 9); q.speak();
  await q.say('元旦那次挪到十点', json(change('R1', '10:00', '2027-01-01', '2027-01-01')));
  assert.equal(byEarUndo(q.s.notes.at(-1)!.undo!), true); q.repeats.tick(q.now);
  assert.deepEqual(tickAll(q, at(33, 12)), ['1日 8:00 吃药', '2日 8:00 吃药']);
});

test('M1 the same time moved twice: it rings once', async t => {
  const r = await rig(t); r.daily('吃药', 8); r.now = at(28, 9); r.speak();
  await r.say('明天的吃药挪到十点', json(change('R1', '10:00', '2026-12-29', '2026-12-29')));
  // the model names the repeating one again (the list holds both R1 and the moved single)
  await r.say('明天的吃药还是改到十一点吧', json(change('R1', '11:00', '2026-12-29', '2026-12-29')));
  assert.equal(tickAll(r, at(29, 23)).length, 1);
});

test('M2 skipped today, then the rule changed: today stays skipped', async t => {
  const r = await rig(t); r.daily('吃药', 8);
  await r.say('今天不用提醒吃药了', json({ op: 'skip', id: 'R1' }));
  await r.say('吃药的提醒以后改到九点', json(change('R1', '09:00')));
  assert.deepEqual(tickAll(r, at(28, 23)), []);
});

test('M3 tomorrow moved, then the rule changed: tomorrow rings once', async t => {
  const r = await rig(t); r.daily('吃药', 8); r.now = at(28, 9); r.speak();
  await r.say('明天的吃药挪到十点', json(change('R1', '10:00', '2026-12-29', '2026-12-29')));
  await r.say('吃药的提醒以后改到九点半', json(change('R1', '09:30')));
  r.now = at(29, 0);
  const said = tickAll(r, at(29, 23));
  assert.equal(said.length, 1);
});

test('U1 stop one of two singles with the same words: it can be taken back', async t => {
  const r = await rig(t);
  r.store.add('gene', { dueAt: at(28, 15), what: '到点了', guessed: false }, r.now);
  r.store.add('gene', { dueAt: at(29, 7), what: '到点了', guessed: false }, r.now);
  await r.say('下午三点那个提醒不要了', json({ op: 'stop', id: 'R1' }));
  assert.equal(byEarUndo(r.s.notes.at(-1)!.undo!), true);
});

test('U2 stop a rule while a single with the same words waits: it can be taken back', async t => {
  const r = await rig(t); r.daily('吃药', 8);
  r.store.add('gene', { dueAt: at(28, 21), what: '吃药', guessed: false }, r.now);
  await r.say('每天早上那个吃药提醒不要了', json({ op: 'stop', id: 'R1' }));
  assert.equal(byEarUndo(r.s.notes.at(-1)!.undo!), true);
});

test('U3 two noted at once, one has already rung: the other can still be taken back', async t => {
  const r = await rig(t);
  await r.say('八点叫我吃药，晚上九点提醒我关灯', json({ op: 'add', what: '吃药', days: null, date: '2026-12-28', time: '08:00' }, { op: 'add', what: '关灯', days: null, date: '2026-12-28', time: '21:00' }));
  r.now = at(28, 8); r.speak();
  assert.equal(byEarUndo(r.s.notes.at(-1)!.undo!), true);
  assert.deepEqual(r.waiting(), []);
});

test('U4 change, ask for the old one again, undo the change: not two at eight', async t => {
  const r = await rig(t); r.daily('吃药', 8);
  await r.say('吃药的提醒改到九点', json(change('R1', '09:00')));
  await r.say('还是每天八点提醒我吃药', json({ op: 'add', what: '吃药', days: all, date: null, time: '08:00' }));
  byEarUndo(r.s.notes[0]!.undo!); r.repeats.tick(r.now);
  assert.equal(r.rules().length, 1);
});

test('D1 an everyday sentence with a time, misread as stop, in the companion window (log only)', async t => {
  const r = await rig(t); r.daily('吃药', 8);
  r.s.answers.push(json({ op: 'stop', id: 'R1' }));
  byEarHear('w1', '我明天三点才能睡', undefined, null, () => assert.fail('no line in that window'), {}, 7);
  const first = await byEarTurn('w1'); await answered(r);
});

test('D2 the same, a plain sentence with no word of reminding or changing stops nothing', async t => {
  const r = await rig(t); r.daily('吃药', 8);
  await r.say('我明天三点才能睡', json({ op: 'stop', id: 'R1' }));
  await answered(r);
  assert.equal(r.rules().length, 1);
});

test('C1 call: a sentence that grows and cannot be read the second time keeps what the first part noted', async t => {
  const r = await rig(t);
  r.s.answers.push(json({ op: 'add', what: '交报告', days: null, date: '2026-12-31', time: '15:00' }), () => Promise.reject(new Error('offline')) as never);
  byEarHeard('u', '帮我记一下周四下午三点提醒我交报告'); await answered(r);
  assert.equal(r.waiting().length, 1);
  byEarHeard('u', '帮我记一下周四下午三点提醒我交报告\n今天好累啊'); await answered(r);
  assert.equal(r.waiting().length, 1);
});

test('C2 call: hung up, then 「允许记录」 off before the answer: she had said next turn, and nothing comes', async t => {
  const r = await rig(t);
  let give!: (v: string) => void;
  r.s.answers.push(() => new Promise<string>(res => { give = res; }));
  byEarHeard('u', '帮我记一下周四下午三点提醒我交报告');
  assert.match(byEarSpoken('u', '帮我记一下周四下午三点提醒我交报告'), /下一轮/u);
  await answered(r); r.s.recording = false; give(json({ op: 'add', what: '交报告', days: null, date: '2026-12-31', time: '15:00' })); await answered(r);
  r.s.recording = true; const next = byEarSpoken('v', undefined);
  assert.ok(next || r.waiting().length, 'neither done nor told');
});

test('C3 call: the character changes while the read is away: filed and told only with the one spoken to', async t => {
  const r = await rig(t);
  let give!: (v: string) => void;
  r.s.answers.push(() => new Promise<string>(res => { give = res; }));
  byEarHeard('u', '帮我记一下周四下午三点提醒我交报告'); await answered(r);
  r.s.character = 'one'; give(json({ op: 'add', what: '交报告', days: null, date: '2026-12-31', time: '15:00' })); await answered(r);
  assert.deepEqual(r.store.theUsers().map(i => i.characterId), ['gene']);
  assert.equal(byEarSpoken('v', undefined), '');
  r.s.character = 'gene'; assert.match(byEarSpoken('v2', undefined), /交报告/u);
});

test('C4 call: what the app already noted by itself is not sent again when she answers', async t => {
  const r = await rig(t);
  r.host.spoken.take('u', '十分钟后提醒我喝水');
  r.host.spoken.take('u', '十分钟后提醒我喝水\n好热啊');
  r.s.answers.push(json({ op: 'add', what: '喝水', days: null, date: '2026-12-28', time: '07:12' }));
  byEarSpoken('u', '十分钟后提醒我喝水\n好热啊'); await answered(r);
  assert.equal(r.waiting().length, 1);
});

test('U5 noted a rule, it rang once, then undo', async t => {
  const r = await rig(t);
  await r.say('每天八点提醒我吃药', json({ op: 'add', what: '吃药', days: all, date: null, time: '08:00' }));
  r.now = at(28, 8); r.speak();
  assert.equal(byEarUndo(r.s.notes.at(-1)!.undo!), true);
});

test('D3 a sentence that is read but has no word of changing and names nothing stops nothing', async t => {
  const r = await rig(t); r.daily('吃药', 8);
  await r.say('明天三点记得叫我', json({ op: 'stop', id: 'R1' }));
  assert.equal(r.s.asked.length, 1);
  assert.equal(r.rules().length, 1);
});
