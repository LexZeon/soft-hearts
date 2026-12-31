// I-317: three things a real walk through the app found (docs/claude/2026-12-29-reminders-three.md). Today is Monday 28 December 2026, 7:00.
// 1. A reminder that is kept already, asked for again: she is told it is kept, and there is no second one.
// 2. "Not tomorrow's one": that once is stopped at once, the others come as before, and the list shows it and gives it back.
// 3. A new reminder said while the app's question is still open is noted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rig, json } from './helpers/reminder-ear-rig';
import { at, when } from './helpers/repeat-world';
import { byEarTurn } from '../electron/wiring/reminder-ear-wiring';
import { EAR_ASK_HOW_LONG } from '../electron/initiative/moments/by-ear/justified';

const settle = () => new Promise<void>(resolve => { let n = 0; const turn = (): void => { if (++n > 30) resolve(); else setImmediate(turn); }; turn(); });
/** What her next turn is given of a sentence that was read after her reply had begun. */
const owed = async () => (await byEarTurn('later'))!.owed;
const ALL = [1, 2, 3, 4, 5, 6, 7];
const daily = { op: 'add', what: '喝热水', days: ALL, date: null, time: '13:18' };
const once = { op: 'add', what: '喝水', days: null, date: '2026-12-29', time: '09:00' };
const weekly = { op: 'add', what: '倒垃圾', days: [1], date: null, time: '09:00' };

for (const [name, said, op] of [['daily', '每天13点18分提醒我喝热水', daily], ['once', '明天早上九点提醒我喝水', once], ['weekly', '每周一早上九点提醒我倒垃圾', weekly]] as const) {
  test(`kept already (${name}), asked for again with another character on the stage: said to be kept, nothing second`, async t => {
    const r = await rig(t);
    await r.say(said, json(op)); await settle();
    const before = [r.rules().length, r.waiting().length];
    r.s.character = 'one'; r.who = 'one';
    const line = await r.say(name === 'once' ? '明天早上9点提醒我喝水' : said, json(op)); await settle();
    // Each keeps a copy (one reminder of the user's, shown and acted on as one); a single one read by the app itself the same.
    assert.deepEqual([r.rules().length, r.waiting().length], before.map(n => n * 2));
    assert.match(line, /早就记着了|记下/u); // a single one is read by the app itself, as before
    assert.doesNotMatch(line, /什么都没有记下|gene|one/u);
  });
}

test('a rule of a character who is deleted does not count as kept: it would not ring', async t => {
  const r = await rig(t);
  r.daily('喝热水', 13, undefined); r.deleted.add('gene'); r.repeats.tick(r.now); r.s.character = 'one';
  await r.say('每天13点提醒我喝热水', json({ ...daily, time: '13:00' })); await settle();
  assert.deepEqual(r.rules(), ['喝热水']);
  assert.deepEqual(r.waiting(), ['28日 13:00 喝热水']);
});

const skipOn = (date: string, id = 'R1') => json({ op: 'skip', id, for: 'day', date });

for (const [said, date, day] of [['明天拉伸那次不用了', '2026-12-29', 29], ['后天拉伸那次不用了', '2026-12-30', 30], ['周五拉伸那次不用了', '2027-01-01', 32]] as const) {
  test(`${said}: that once only, at once`, async t => {
    const r = await rig(t); r.daily('拉伸', 9);
    await r.say(said, skipOn(date)); await settle();
    const line = await owed();
    assert.match(line, /只跳过了.*那一次「拉伸」/u);
    assert.doesNotMatch(line, /缺信息/u);
    const rung: number[] = [];
    for (let d = 28; d <= 33; d++) { r.now = at(d, 9, 0); if (r.speak().length) rung.push(d); }
    assert.deepEqual(rung, [28, 29, 30, 31, 32, 33].filter(d => d !== day));
    assert.equal(r.s.notes.at(-1)!.items[0]!.action, 'skipped');
    assert.equal(when(r.s.notes.at(-1)!.items[0]!.on!), when(at(day, 9)));
  });
}

test('the day that waits is the one skipped: the list shows it and gives it back; 撤销 gives it back too', async t => {
  const r = await rig(t); r.daily('拉伸', 9);
  r.now = at(28, 9, 0); r.speak(); // today's has rung: tomorrow's waits
  await r.say('明天拉伸那次不用了', skipOn('2026-12-29')); await settle();
  assert.deepEqual(r.waiting(), ['30日 9:00 拉伸']);
  const rule = r.repeats.all()[0]!;
  assert.deepEqual(rule.skips, ['2026-12-29']);
  assert.equal(r.repeats.unskipDay(rule.id, '2026-12-29', r.now), true);
  assert.deepEqual(r.waiting(), ['29日 9:00 拉伸']);
  assert.equal(r.repeats.unskipDay(rule.id, '2026-12-29', r.now), false);
  await r.say('后天拉伸那次不用了', skipOn('2026-12-30')); await settle();
  assert.equal(r.s.notes.at(-1)!.undo !== undefined, true);
});

test('a day it does not come anyway: said so, nothing changed', async t => {
  const r = await rig(t); r.daily('倒垃圾', 9, [1]);
  await r.say('周五倒垃圾那次不用了', skipOn('2027-01-01')); await settle();
  const line = await owed();
  assert.match(line, /什么都没有改：那一天它本来就不响/u);
  assert.equal(r.repeats.all()[0]!.skips, undefined);
});

test('a single one, "not tomorrow\'s": cancelled when it is that day\'s, left when it is not', async t => {
  const r = await rig(t);
  await r.say('明天早上九点提醒我喝水'); await settle(); // the app reads this one itself
  await r.say('后天喝水那次不用了', skipOn('2026-12-30')); await settle();
  assert.deepEqual(r.waiting(), ['29日 9:00 喝水']);
  await r.say('明天喝水那次不用了', skipOn('2026-12-29')); await settle();
  assert.deepEqual(r.waiting(), []);
});

test('the three said before are as they were: today only, for a while (asked), for good', async t => {
  const r = await rig(t); r.daily('拉伸', 9);
  await r.say('拉伸先停到下周一', json({ op: 'stop', id: 'R1', for: 'until', date: '2027-01-04' })); await settle();
  assert.equal(r.s.notes.at(-1)!.ask, EAR_ASK_HOW_LONG);
  await r.say('今天拉伸那次不用了', json({ op: 'skip', id: 'R1' })); await settle();
  assert.deepEqual(r.waiting(), ['29日 9:00 拉伸']);
  await r.say('以后别提醒我拉伸了', json({ op: 'stop', id: 'R1' })); await settle();
  assert.deepEqual(r.rules(), []);
});

test('a whole new reminder said while the app is still asking is noted, and the question is put down by it', async t => {
  const r = await rig(t); r.daily('拉伸', 9);
  await r.say('拉伸先停一下', json({ op: 'stop', id: 'R1', for: 'unsaid' })); await settle();
  r.s.answers.push(JSON.stringify({ do: [], ask: null, other: true }));
  await r.say('每天晚上11点提醒我关灯', json({ op: 'add', what: '关灯', days: ALL, date: null, time: '23:00' })); await settle();
  assert.deepEqual(r.rules().sort(), ['关灯', '拉伸']);
  assert.doesNotMatch(r.s.asked.at(-1)!, /拉伸先停一下/u, 'the second read is of the new sentence alone');
});

test('an answer that is another matter costs no second read', async t => {
  const r = await rig(t); r.daily('拉伸', 9);
  await r.say('拉伸先停一下', json({ op: 'stop', id: 'R1', for: 'unsaid' })); await settle();
  const before = r.s.asked.length;
  await r.say('今天都好累', JSON.stringify({ do: [], ask: null, other: true })); await settle();
  assert.equal(r.s.asked.length - before, 1);
});
