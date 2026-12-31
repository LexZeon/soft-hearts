// I-317: the same reminder kept under two characters (same words, same time) is one reminder of the user's: stopping, skipping and moving it take both,
// the small model is shown one line, and 「撤销」 brings both back. The same words at another time stay two. Today is Monday 28 December 2026, 7:00.
import test from 'node:test';
import assert from 'node:assert/strict';
import { byEarTurn, byEarUndo } from '../electron/wiring/reminder-ear-wiring';
import { rig, json } from './helpers/reminder-ear-rig';
import { at } from './helpers/repeat-world';

const settle = () => new Promise<void>(resolve => { let n = 0; const turn = (): void => { if (++n > 30) resolve(); else setImmediate(turn); }; turn(); });
type Rig = Awaited<ReturnType<typeof rig>>;
/** Both have it: a daily one, or one said once. */
const rules = (r: Rig, hour = 9) => { for (const who of ['gene', 'one']) r.repeats.add(who, { days: [0, 1, 2, 3, 4, 5, 6], hour, minute: 0, what: '喝水', guessed: false, startTomorrow: false }, r.now); };
const singles = (r: Rig) => { r.store.add('gene', { dueAt: at(28, 9), what: '喝水', guessed: false }, r.now); r.store.add('one', { dueAt: at(28, 9) + 20_000, what: '喝水', guessed: false }, r.now); };
/** The days of this week on which something is said at or after 9:00. */
const rung = (r: Rig, hour = 9) => { const out: number[] = []; for (let d = 28; d <= 31; d++) { r.now = at(d, hour, 1); if (r.speak().length) out.push(d); } return out; };
const say = async (r: Rig, said: string, op: object) => { await r.say(said, json(op)); await settle(); };
const listed = (r: Rig) => r.s.asked.at(-1)!.split('\n').filter(line => /^R\d+：/u.test(line));

for (const [kind, put] of [['daily', rules], ['said once', singles]] as const) {
  test(`${kind}, kept by two: one line for the small model, 「以后不用提醒我喝水了」 leaves neither, 撤销 brings both back`, async t => {
    const r = await rig(t); put(r);
    await say(r, '以后不用提醒我喝水了', { op: 'stop', id: 'R1' });
    assert.equal(listed(r).length, 1);
    assert.deepEqual([r.rules(), r.waiting()], [[], []]);
    const note = r.s.notes.at(-1)!;
    assert.equal(note.items.length, 1);
    assert.equal(byEarUndo(note.undo!), true);
    assert.equal(r.waiting().length, 2);
    assert.equal(r.rules().length, kind === 'daily' ? 2 : 0);
  });

  test(`${kind}, kept by two: moved to 21:00, nothing comes at 9:00 any more; 撤销 puts both back`, async t => {
    const r = await rig(t); put(r);
    await say(r, '喝水那条改成晚上九点提醒我', { op: 'change', id: 'R1', what: null, from: null, days: null, date: null, time: '21:00' });
    assert.ok(r.waiting().length >= 1 && r.waiting().every(line => line.includes('21:00')), r.waiting().join());
    assert.equal(byEarUndo(r.s.notes.at(-1)!.undo!), true);
    assert.equal(r.waiting().length, 2);
    assert.ok(r.waiting().every(line => line.includes(' 9:00')), r.waiting().join());
  });
}

test('daily, kept by two: 「今天那次不用了」 and 「明天那次不用了」 take that day from both', async t => {
  const r = await rig(t); rules(r);
  await say(r, '今天喝水那次不用了', { op: 'skip', id: 'R1' });
  await say(r, '明天喝水那次不用了', { op: 'skip', id: 'R1', for: 'day', date: '2026-12-29' });
  const line = (await byEarTurn('later'))!.owed;
  assert.doesNotMatch(line, /gene|one/u);
  assert.deepEqual(rung(r), [30, 31]);
});

test('said once, kept by two: 「今天那次不用了」 takes both', async t => {
  const r = await rig(t); singles(r);
  await say(r, '今天喝水那次不用了', { op: 'skip', id: 'R1' });
  assert.deepEqual(r.waiting(), []);
});

test('one of the two moved for one day only: neither comes at the old time that day', async t => {
  const r = await rig(t); rules(r);
  await say(r, '明天喝水那条挪到晚上九点提醒我', { op: 'change', id: 'R1', what: null, from: '2026-12-29', days: null, date: '2026-12-29', time: '21:00' });
  r.now = at(28, 9, 1); r.speak();
  r.now = at(29, 9, 1); assert.deepEqual(r.speak(), []);
  r.now = at(29, 21, 1); assert.deepEqual(r.speak(), ['喝水']);
});

test('the same words at another time are two, each by itself', async t => {
  const r = await rig(t); rules(r, 9); r.repeats.add('one', { days: [0, 1, 2, 3, 4, 5, 6], hour: 15, minute: 0, what: '喝水', guessed: false, startTomorrow: false }, r.now);
  await say(r, '下午三点喝水那条以后别提醒了', { op: 'stop', id: 'R2' });
  assert.equal(listed(r).length, 2);
  assert.deepEqual(r.repeats.all().map(rule => rule.hour), [9, 9]);
});

test('spoken to someone else on the stage: theirs and its twin go together', async t => {
  const r = await rig(t); rules(r);
  r.repeats.add('one', { days: [1], hour: 10, minute: 0, what: '浇花', guessed: false, startTomorrow: false, to: 'one' }, r.now);
  r.repeats.add('gene', { days: [1], hour: 10, minute: 0, what: '浇花', guessed: false, startTomorrow: false }, r.now);
  r.s.answers.push(json({ op: 'stop', id: 'R1' }));
  const { byEarHear } = await import('../electron/wiring/reminder-ear-wiring');
  byEarHear('x1', '以后不用提醒我浇花了', undefined, 'one', () => {}); await settle();
  assert.deepEqual(r.rules().sort(), ['喝水', '喝水']);
});
