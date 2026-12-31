// I-317: one day of a reminder, in each way it can stand, under each thing done to it (the table: docs/claude/2026-12-29-reminders-three.md).
// Today is Monday 28 December 2026, 7:00; 拉伸 comes every day at 9:00.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { byEarTurn, byEarUndo } from '../electron/wiring/reminder-ear-wiring';
import { characterFilePorts } from '../electron/memory/recycle/character-files';
import { dayMarks } from '../electron/initiative/moments/reminder-days';
import { rig, json } from './helpers/reminder-ear-rig';
import { at, when } from './helpers/repeat-world';

const settle = () => new Promise<void>(resolve => { let n = 0; const turn = (): void => { if (++n > 30) resolve(); else setImmediate(turn); }; turn(); });
type Rig = Awaited<ReturnType<typeof rig>>;
const ALL = [0, 1, 2, 3, 4, 5, 6], TOMORROW = '2026-12-29';
const say = async (r: Rig, said: string, op: object) => { r.who = r.s.character; const line = await r.say(said, json(op)); await settle(); return `${line}\n${(await byEarTurn('later'))!.owed}`; };
const skip = (date: string, id = 'R1') => ({ op: 'skip', id, for: 'day', date });
const back = (date: string, id = 'R1') => ({ op: 'unskip', id, date });
const move = (date: string, time: string) => ({ op: 'change', id: 'R1', what: null, from: date, days: null, date, time });
const again = { op: 'add', what: '拉伸', days: [1, 2, 3, 4, 5, 6, 7], date: null, time: '09:00' };
const world = async (t: import('node:test').TestContext) => { const r = await rig(t); r.daily('拉伸', 9); return r; };
/** When it is said, over the days 28..31, looked at every hour. */
const rung = (r: Rig) => { const out: string[] = []; for (let d = 28; d <= 31; d++) for (const h of [9, 21]) { r.now = at(d, h, 1); for (const _ of r.speak()) out.push(`${d}/${h}`); } return out; };
const EVERY = ['28/9', '29/9', '30/9', '31/9'];
const marks = (r: Rig) => r.repeats.all().flatMap(rule => dayMarks(rule, r.store, r.now).map(mark => mark.to ? `${mark.day}>${when(mark.to)}` : mark.day));

test('as it comes: 「恢复」 says it comes anyway, and nothing changes', async t => {
  const r = await world(t);
  assert.match(await say(r, '明天拉伸那个还是照响', back(TOMORROW)), /本来就照响/u);
  assert.deepEqual(rung(r), EVERY);
});

test('skipped: said again it does not come, asked for whole it is told so, 「照响」 brings it back', async t => {
  const r = await world(t);
  await say(r, '明天拉伸那次不用了', skip(TOMORROW));
  assert.match(await say(r, '明天拉伸那次不用了啊', skip(TOMORROW)), /本来就不响/u);
  assert.match(await say(r, '每天九点提醒我拉伸', again), /早就记着了.*12月29日（周二）那次跳过/u);
  assert.match(r.s.asked.at(-1)!, /R1：重复[^\n]*跳过：12月29日 周二/u);
  assert.match(await say(r, '明天拉伸那个还是照响', back(TOMORROW)), /12月29日（周二）.*照常响/u);
  assert.deepEqual(rung(r), EVERY);
});

test('skipped: 撤销 of the skip brings it back; 撤销 of bringing it back skips it again', async t => {
  const r = await world(t);
  await say(r, '明天拉伸那次不用了', skip(TOMORROW));
  await say(r, '明天拉伸那个还是照响', back(TOMORROW));
  assert.equal(byEarUndo(r.s.notes.at(-1)!.undo!), true);
  assert.deepEqual(marks(r), [TOMORROW]);
  assert.deepEqual(rung(r), ['28/9', '30/9', '31/9']);
});

test('today\'s skipped before its time: listed, and brought back comes today', async t => {
  const r = await world(t);
  await say(r, '今天拉伸那次不用了', { op: 'skip', id: 'R1' });
  assert.deepEqual(marks(r), ['2026-12-28']);
  assert.match(await say(r, '今天拉伸那个还是照响', back('2026-12-28')), /照常响/u);
  assert.deepEqual(rung(r), EVERY);
});

test('moved: listed as moved, not as not ringing; brought back it comes once, at its own time', async t => {
  const r = await world(t);
  await say(r, '明天拉伸那次挪到晚上九点提醒我', move(TOMORROW, '21:00'));
  assert.deepEqual(marks(r), [`${TOMORROW}>29日 21:00`]);
  assert.match(await say(r, '每天九点提醒我拉伸', again), /12月29日（周二）那次挪到 21:00/u);
  const rule = r.repeats.all()[0]!;
  assert.equal(r.repeats.unskipDay(rule.id, TOMORROW, r.now), true);
  assert.deepEqual(marks(r), []);
  assert.deepEqual(rung(r), EVERY);
});

test('moved and already said at the new time: not listed, and cannot ring again', async t => {
  const r = await world(t);
  await say(r, '明天拉伸那次挪到早上七点提醒我', move(TOMORROW, '07:30'));
  r.now = at(29, 7, 31); assert.deepEqual(r.speak(), ['拉伸']);
  assert.deepEqual(marks(r), []);
  assert.equal(r.repeats.unskipDay(r.repeats.all()[0]!.id, TOMORROW, r.now), false);
  r.now = at(29, 9, 1); assert.deepEqual(r.speak(), []);
});

test('after midnight and still up, 「明天早上」 is the morning about to come', async t => {
  const r = await world(t);
  r.now = at(29, 0, 30);
  const line = await say(r, '明天早上拉伸别叫我了', skip('2026-12-30')); // the model counts from the calendar's day
  assert.match(line, /12月29日（周二）/u);
  r.now = at(29, 9, 1); assert.deepEqual(r.speak(), []);
  r.now = at(30, 9, 1); assert.deepEqual(r.speak(), ['拉伸']);
});

test('after midnight, a date or a weekday said is that one', async t => {
  const r = await world(t);
  r.now = at(29, 0, 30);
  await say(r, '周三拉伸那次不用了', skip('2026-12-30'));
  assert.deepEqual(marks(r), ['2026-12-30']);
});

test('the same one asked for under another character: each keeps a copy, so deleting either loses nothing', async t => {
  const r = await world(t);
  r.s.character = 'one';
  assert.match(await say(r, '每天九点提醒我拉伸', again), /早就记着了/u);
  assert.deepEqual(r.repeats.all().map(rule => rule.characterId).sort(), ['gene', 'one']);
  r.deleted.add('gene'); r.repeats.tick(r.now);
  r.now = at(28, 9, 1); assert.deepEqual(r.speak(), ['拉伸']);
});

test('a single one asked for under another character is kept by both too', async t => {
  const r = await rig(t);
  const once = { op: 'add', what: '交房租', days: null, date: TOMORROW, time: '10:00' };
  await say(r, '记一下明天十点交房租', once); r.s.character = 'one';
  await say(r, '记一下明天十点交房租', once);
  assert.deepEqual(r.store.theUsers().map(item => item.characterId).sort(), ['gene', 'one']);
  assert.equal(r.waiting().length, 2);
});

test('one read by the app itself, asked for under another character, is kept by both', async t => {
  const r = await rig(t);
  await r.say('明天早上九点提醒我喝水'); r.s.character = 'one'; r.who = 'one';
  await r.say('明天早上9点提醒我喝水');
  assert.deepEqual(r.store.theUsers().map(item => item.characterId).sort(), ['gene', 'one']);
});

test('a copy made after a skip has the skip too', async t => {
  const r = await world(t);
  await say(r, '明天拉伸那次不用了', skip(TOMORROW));
  r.s.character = 'one';
  assert.match(await say(r, '每天九点提醒我拉伸', again), /12月29日（周二）那次跳过/u);
  r.deleted.add('gene'); r.repeats.tick(r.now);
  r.now = at(29, 9, 1); assert.deepEqual(r.speak(), []);
});

/** The first one's reminders go to the bin (the other has the same), something is said, and she is found back. */
async function awayAndBack(t: import('node:test').TestContext, before: (r: Rig) => Promise<unknown>, away: (r: Rig) => Promise<unknown>) {
  const r = await world(t);
  r.s.character = 'one'; await say(r, '每天九点提醒我拉伸', again); r.s.character = 'gene';
  await before(r); await r.flush();
  const port = () => characterFilePorts(() => r.dir, () => ({ reminders: r.store.recyclable, reminderRepeats: r.repeats.recyclable }), { ids: () => [], persona: () => null }).reminders;
  const kept = await port().capture('gene'); await port().remove('gene', kept!);
  r.s.character = 'one'; await away(r); await r.flush();
  await port().restore('gene', kept!); r.repeats.tick(r.now);
  return r;
}

test('away: a day skipped meanwhile stays skipped when she is found back', async t => {
  const r = await awayAndBack(t, async () => {}, r => say(r, '明天拉伸那次不用了', skip(TOMORROW)));
  assert.deepEqual(rung(r), ['28/9', '30/9', '31/9']);
});

test('away: a day brought back meanwhile comes, though she was deleted with it skipped', async t => {
  const r = await awayAndBack(t, r => say(r, '明天拉伸那次不用了', skip(TOMORROW)), r => say(r, '明天拉伸那个还是照响', back(TOMORROW)));
  assert.deepEqual(rung(r), EVERY);
});

test('away: a time moved and then taken back does not come a second time', async t => {
  const r = await awayAndBack(t, r => say(r, '明天拉伸那次挪到晚上九点提醒我', move(TOMORROW, '21:00')), r => say(r, '明天拉伸那个还是按原来的响', back(TOMORROW)));
  assert.deepEqual(rung(r), EVERY);
});

test('a reminder of the same words at another time keeps its own days', async t => {
  const r = await world(t);
  r.repeats.add('gene', { days: ALL, hour: 21, minute: 0, what: '拉伸', guessed: false, startTomorrow: false }, r.now);
  await say(r, '明天早上拉伸那次不用了', skip(TOMORROW));
  assert.deepEqual(rung(r), ['28/9', '28/21', '29/21', '30/9', '30/21', '31/9', '31/21']);
});

test('her alarms cancelled in words stay hers; with none, the user\'s repeating reminders are asked about', async t => {
  const r = await world(t);
  for (const text of ['明天的闹钟不用了', '取消明天的闹钟', '周五的闹钟取消']) {
    const before = r.s.asked.length; await r.say(text, json()); await settle();
    assert.equal(r.s.asked.length, before + 1, text);
  }
});

test('「那个还是要」「ring me for tomorrow after all」 are asked about only while a day of one is skipped', async t => {
  const r = await rig(t);
  await r.say('明天早上九点提醒我拉伸');
  const asks = async (said: string) => { const before = r.s.asked.length; await r.say(said, json()); await settle(); return r.s.asked.length - before; };
  r.repeats.add('gene', { days: [0, 1, 2, 3, 4, 5, 6], hour: 9, minute: 0, what: '拉伸', guessed: false, startTomorrow: false }, r.now);
  r.now += 3_600_000; // past the minutes in which short words are about the one just noted
  for (const said of ['那个还是要', '明天那次还是要', 'ring me for tomorrow after all']) assert.equal(await asks(said), 0, said);
  r.repeats.skipDay(r.repeats.all()[0]!.id, '2026-12-30', r.now);
  for (const said of ['那个还是要', '明天那次还是要', 'ring me for tomorrow after all']) assert.equal(await asks(said), 1, said);
});
