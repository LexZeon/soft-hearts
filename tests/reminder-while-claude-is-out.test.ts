/**
 * 2026-12-25 (docs/claude/2026-12-25-night-limit.md): a reminder the user asked for is said at its hour whether or not Claude can be asked. The
 * real moments host, reminder store, inner loop, gate and availability on a fake clock; every word here is made up.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ReminderAnyway } from '../electron/initiative/inner-loop/reminder-anyway';
import { plainReminderLine } from '../shared/behaviors/moments/plain-reminder';
import { momentPromptLine } from '../shared/behaviors/moments/prompt';

import { MIN, NOW, reminderRig as rig } from './helpers/reminder-rig';

const OUT = {
  'the allowance is used up': "You've hit your weekly limit", 'signed out': 'Not logged in · Please run /login', 'offline': "Can't reach the API server", 'the program is gone': '未找到 Claude Code',
} as const;

for (const [name, text] of Object.entries(OUT)) {
  test(`${name}: the reminder is said at its hour all the same, with the user's own words`, async () => {
    const r = await rig(async () => { throw new Error(text); });
    r.remind('关火');
    r.availability.failure(new Error(text));
    const mayTry = r.availability.isAvailable(NOW + 10 * MIN); // the wait of that cause is over: she is asked once more, as any background call
    await r.tick(10 * MIN);
    assert.deepEqual(r.offered.map(m => m.text), ['到点了，你让我提醒你：关火']);
    assert.equal(r.asked(), mayTry ? 1 : 0);
  });
}

test('Claude is back and no chat has said so yet: once the wait is over she is asked for her own words again', async () => {
  const r = await rig();
  r.remind('关火', 40);
  r.availability.failure(new Error(OUT['the allowance is used up']));
  await r.tick(40 * MIN);
  assert.deepEqual([r.asked(), r.offered.map(m => m.text)], [1, ['该关火啦']]);
});

test('one ask that found nobody does not make every later reminder a plain one', async () => {
  let down = true;
  const r = await rig(async () => { if (down) throw new Error(OUT.offline); return { text: '{"action":"speak","text":"该收衣服啦"}' }; });
  const first = r.remind('关火');
  await r.tick(10 * MIN);
  r.loop.cancel(); // her line has been seen
  r.store.fired(first, r.state.now);
  down = false;
  r.availability.success();
  r.remind('收衣服');
  await r.tick(10 * MIN);
  await r.tick(); // the first tick only ends what was still on the table
  assert.deepEqual([r.asked(), r.offered.map(m => m.text)], [2, ['到点了，你让我提醒你：关火', '该收衣服啦']]);
});

test('nobody knew yet that Claude was out: asked, no answer, and it is still said there and then', async () => {
  const r = await rig(async () => { throw new Error("Can't reach the API server"); });
  r.remind('关火');
  await r.tick(10 * MIN);
  assert.equal(r.asked(), 1);
  assert.deepEqual(r.offered.map(m => m.text), ['到点了，你让我提醒你：关火']);
  assert.equal(r.availability.view().state, 'unavailable', 'and the outage is known');
});

test('words too long for an answer of the small model: said at the next try, whole', async () => {
  const long = '给楼下快递柜里那个写着我名字的大箱子拍张照发给房东确认一下再搬上来';
  const r = await rig(async () => { throw new Error('whatever'); });
  r.remind(long);
  await r.tick(10 * MIN);
  assert.equal(r.offered.length, 0);
  for (let i = 0; i < 12 && !r.offered.length; i++) await r.tick(MIN);
  assert.equal(r.offered.length, 1);
  assert.ok(r.offered[0]!.text.endsWith(long));
  assert.equal(r.asked(), 1, 'one ask in all');
});

test('someone else at the computer: it rings, what it is about is not said, and the user still hears it when back', async () => {
  const r = await rig(async () => { throw new Error(OUT.offline); });
  const id = r.remind('给医生回电话');
  r.availability.failure(new Error(OUT.offline));
  r.state.visitor = true;
  await r.tick(10 * MIN);
  assert.deepEqual(r.offered.map(m => m.text), ['有个提醒到点了。']);
  assert.doesNotMatch(JSON.stringify(r.offered), /医生/u);
  assert.equal(r.store.stateOf(id), 'due');
});

test('Claude works: she is asked for her own words, exactly as before', async () => {
  const r = await rig();
  r.remind('关火');
  await r.tick(10 * MIN);
  assert.deepEqual([r.asked(), r.offered.map(m => m.text)], [1, ['该关火啦']]);
});

test('only the user\'s reminder: her own openings still wait while Claude is out', async () => {
  const r = await rig();
  r.availability.failure(new Error(OUT.offline));
  for (const focus of [undefined, 'mood', 'moment'] as const) assert.equal(r.loop.offerOpportunity({ id: `x-${focus}`, kind: 'speech', at: r.state.now, until: r.state.now + 1000 }, focus), false);
  assert.equal(r.asked(), 0);
});

test('no answer in time: the plain line, the ask is stopped, and a line the user spoke over is not said', async () => {
  let stopped = false;
  const never = (signal: AbortSignal) => new Promise<{ text: string }>((_, reject) => signal.addEventListener('abort', () => { stopped = true; reject(new Error('aborted')); }));
  const words = { clear: () => true, out: () => false, line: () => '到点了，你让我提醒你：关火' };
  const slow = new ReminderAnyway(words, () => true, 20);
  assert.equal(slow.own('gene'), null, 'she is asked first');
  slow.prepare('gene');
  assert.deepEqual(JSON.parse((await slow.answer(never, new AbortController().signal)).text), { action: 'speak', text: words.line() });
  assert.equal(stopped, true);
  assert.equal(slow.own('gene'), null, 'it was said there and then: the next one is asked for again');
  const over = new AbortController();
  slow.prepare('gene');
  const waiting = slow.answer(never, over.signal);
  over.abort();
  await assert.rejects(waiting);
});

test('the line: how late it is, which one it is, and nothing when that is not certain', () => {
  const dueAt = NOW, line = (what: string) => momentPromptLine({ kind: 'reminder', facts: { what, dueAt, lateMinutes: 0 } });
  const at = (minutes: number, over: object = {}) => plainReminderLine({ promptLine: line('交<报告>'), waiting: [{ what: '别的事', dueAt: dueAt - 1 }, { what: '交<报告>', dueAt }], visitor: false, now: NOW + minutes * MIN, ...over });
  assert.equal(at(0), '到点了，你让我提醒你：交＜报告＞');
  assert.equal(at(23), '晚了 23 分钟，你让我提醒你：交＜报告＞');
  assert.equal(at(150), '晚了约 3 小时，你让我提醒你：交＜报告＞');
  assert.equal(at(0, { language: 'en' }), "It's time — as you asked me: 交＜报告＞");
  assert.equal(at(0, { waiting: [{ what: '别的事', dueAt }] }), null);
  assert.equal(at(0, { promptLine: '' }), null);
  assert.equal(at(0, { visitor: true, language: 'en' }), 'A reminder is due.');
});
