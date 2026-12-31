// I-317: skipped and moved days of a repeating one stay so when another day is moved and that is taken back (independent check).
import test from 'node:test';
import assert from 'node:assert/strict';
import { byEarUndo } from '../electron/wiring/reminder-ear-wiring';
import { rig, json } from './helpers/reminder-ear-rig';
import { at, when } from './helpers/repeat-world';
const settle = () => new Promise<void>(resolve => { let n = 0; const turn = (): void => { if (++n > 30) resolve(); else setImmediate(turn); }; turn(); });
const move = (date: string, time: string) => json({ op: 'change', id: 'R1', from: date, days: null, date, time });

test('J1 today moved earlier on; move tomorrow and undo: today does not come back', async t => {
  const r = await rig(t); r.daily('吃药', 20);
  await r.say('今天的吃药挪到十点', move('2026-12-28', '22:00')); await settle();
  await r.say('明天的吃药挪到十点', move('2026-12-29', '10:00')); await settle();
  byEarUndo(r.s.notes.at(-1)!.undo!); r.repeats.tick(r.now);
  const said: string[] = [];
  while (r.now < at(28, 23, 30)) { r.now += 30 * 60_000; for (const w of r.speak()) said.push(`${when(r.now)} ${w}`); }
  assert.equal(said.length, 1);
});

for (const stopRestore of [false, true]) test(`J2 moved today, then tomorrow moved and undone (page stop+restore before: ${stopRestore})`, async t => {
  const r = await rig(t); r.daily('吃药', 20);
  await r.say('明天的吃药挪到十点', move('2026-12-29', '22:00')); await settle();
  r.now = at(29, 8); r.speak();
  if (stopRestore) { const id = r.repeats.all()[0]!.id; r.repeats.stop(id, r.now); r.repeats.restore(id, r.now); r.repeats.tick(r.now); }
  const before = r.waiting().sort();
  await r.say('明天的吃药挪到十点', move('2026-12-30', '10:00')); await settle();
  byEarUndo(r.s.notes.at(-1)!.undo!); r.repeats.tick(r.now);
  assert.deepEqual(r.waiting().sort(), before);
});

const day = async (t: import('node:test').TestContext, first: string, reply: string, today: number) => {
  const r = await rig(t); r.daily('吃药', 20);
  if (today === 29) { await r.say('明天的吃药挪到十点', reply); r.now = at(29, 8); r.speak(); await r.say('明天的吃药挪到早上', move('2026-12-30', '10:00')); }
  else { await r.say(first, reply); await r.say('明天的吃药挪到早上', move('2026-12-29', '10:00')); }
  await settle();
  const said: string[] = [];
  while (r.now < at(today, 23, 30)) { r.now += 30 * 60_000; for (const w of r.speak()) said.push(`${when(r.now)} ${w}`); }
  return said;
};
test('J3 today moved, then tomorrow moved: today rings once', async t => {
  const said = await day(t, '', move('2026-12-29', '22:00'), 29);
});
test('J4 today skipped, then tomorrow moved: today stays quiet', async t => {
  const said = await day(t, '今天不用提醒我吃药了', json({ op: 'skip', id: 'R1' }), 28);
});
test('J5 today moved (same day), then tomorrow moved', async t => {
  const said = await day(t, '今天的吃药挪到十点', move('2026-12-28', '22:00'), 28);
});
