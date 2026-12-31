// I-317: what keeps and takes away the repeating reminders, with lost saves, restarts and changes taken back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { at, world } from './helpers/repeat-world';

const set = async (t: import('node:test').TestContext) => { const w = await world(t); w.daily('吃药', 8); return w; };

test('"not today" keeps the rule, and taken back gives today back', async t => {
  const w = await set(t), mark = w.repeats.mark();
  assert.equal(w.repeats.skip(w.id('吃药'), w.now), 'skipped');
  assert.deepEqual([w.rules(), w.waiting()], [['吃药'], ['29日 8:00 吃药']]);
  assert.equal(w.repeats.skip(w.id('吃药'), w.now), 'already');
  for (const undo of w.repeats.since(mark)) undo();
  w.repeats.tick(w.now);
  assert.deepEqual([w.rules(), w.waiting()], [['吃药'], ['28日 8:00 吃药']]);
});

test('a new rule taken back goes, with what waits of it', async t => {
  const w = await world(t), mark = w.repeats.mark();
  w.daily('吃药', 8);
  for (const undo of w.repeats.since(mark)) undo();
  w.repeats.tick(w.now);
  assert.deepEqual([w.rules(), w.waiting()], [[], []]);
});

test('a lost save of the rules does not say the next one twice', async t => {
  const w = await set(t); await w.flush();
  w.lose.rules = true; w.now = at(28, 8); assert.deepEqual(w.speak(), ['吃药']); await w.flush();
  w.lose.rules = false; await w.boot(); w.now = at(28, 8, 5);
  assert.deepEqual([w.speak(), w.waiting()], [[], ['29日 8:00 吃药']]);
  await w.restart(); w.now = at(29, 8); assert.deepEqual(w.speak(), ['吃药']);
});

test('a stop whose reminders file save was lost does not ring after a restart', async t => {
  const w = await set(t); await w.flush();
  w.lose.items = true; w.repeats.stop(w.id('吃药'), w.now); await w.flush();
  w.lose.items = false; await w.boot(); w.now = at(28, 8);
  assert.deepEqual(w.speak(), []);
});

test('what rules put in takes none of the room for reminders said once', async t => {
  const w = await world(t);
  for (let i = 0; i < 12; i++) w.repeats.add('gene', { days: [1], hour: i + 1, minute: 0, what: `r${i}`, guessed: false, startTomorrow: false }, w.now);
  let n = 0; for (let i = 0; i < 20; i++) if (w.store.add('gene', { dueAt: w.now + 3_600_000 + i * 60_000, what: `s${i}`, guessed: false }, w.now)) n++;
  assert.equal(n, 20);
});

test('one deleted by an earlier version is not said by another, and her rule stays in the file', async t => {
  const w = await set(t);
  w.deleted.add('gene'); w.now = at(29, 8);
  assert.deepEqual([w.speak(), w.rules()], [[], []]);
  await w.restart(); w.deleted.delete('gene'); w.now = at(30, 7); w.speak();
  assert.deepEqual(w.rules(), ['吃药']);
});

test('stopped from the page, then restored: it is there again with the same next time', async t => {
  const w = await set(t);
  const id = w.repeats.all()[0]!.id;
  w.repeats.stop(id, w.now);
  assert.deepEqual([w.rules(), w.waiting()], [[], []]);
  assert.equal(w.repeats.restore(id, w.now), true);
  assert.deepEqual([w.rules(), w.waiting()], [['吃药'], ['28日 8:00 吃药']]);
  await w.restart(); w.now = at(28, 8); assert.deepEqual(w.speak(), ['吃药']);
});

test('random walks with lost saves, restarts and changes taken back', async t => {
  const problems: string[] = [];
  const names = ['吃药', '浇花', '喂猫', '喝水', '遛狗'];
  for (let seed = 1; seed <= 6; seed++) {
    let state = seed * 7919;
    const rnd = () => (state = (state * 48271) % 2147483647) / 2147483647, pick = <T>(list: readonly T[]) => list[Math.floor(rnd() * list.length)]!;
    const w = await world(t), alive = new Set<string>(), trail: string[] = [];
    let undo: (() => void)[] = [];
    for (let step = 0; step < 60; step++) {
      const op = pick(['add', 'stop', 'skip', 'hours', 'hours', 'speak', 'back', 'back', 'disk', 'restart']);
      trail.push(op);
      const known = [...alive], mark = w.repeats.mark();
      if (op === 'add') { const name = pick(names); w.daily(name, pick([8, 12, 21])); if (w.rules().includes(name)) alive.add(name); }
      else if (op === 'stop' && known.length) { const name = pick(known); w.repeats.stop(w.id(name), w.now); if (!w.rules().includes(name)) alive.delete(name); }
      else if (op === 'skip' && known.length) w.repeats.skip(w.id(pick(known)), w.now);
      else if (op === 'back') { for (const one of undo) one(); undo = []; alive.clear(); for (const name of w.rules()) alive.add(name); }
      else if (op === 'hours') { w.now += Math.floor(rnd() * 20 * 3_600_000); undo = []; }
      else if (op === 'disk') { if (w.lose.items || w.lose.rules) { w.lose.items = w.lose.rules = false; await w.restart(); } else w.lose[pick(['items', 'rules'] as const)] = true; }
      else if (op === 'restart') { await w.restart(); undo = []; }
      if (op === 'add' || op === 'stop' || op === 'skip') undo = w.repeats.since(mark);
      // A rule whose save was lost is as the file has it.
      if (op === 'disk' || op === 'restart') { alive.clear(); for (const name of w.rules()) alive.add(name); }
      w.speak();
      for (const name of alive) if (!w.rules().includes(name)) { problems.push(`seed ${seed} lost ${name}: ${trail.slice(-8).join(' ')}`); alive.delete(name); }
      const items = w.store.theUsers(), rules = w.repeats.all();
      for (const rule of rules) if (items.filter(item => item.again && item.what === rule.what && item.dueAt === items.find(x => x.id === rule.itemId)?.dueAt).length > 1) problems.push(`seed ${seed} twice ${rule.what}: ${trail.slice(-8).join(' ')}`);
      for (const item of items) if (item.again && !rules.some(rule => rule.itemId === item.id) && !w.lose.rules && !w.lose.items) problems.push(`seed ${seed} orphan ${item.what}: ${trail.slice(-8).join(' ')}`);
    }
  }
  assert.deepEqual(problems.slice(0, 5), []);
});
