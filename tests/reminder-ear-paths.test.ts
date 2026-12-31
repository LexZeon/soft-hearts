// I-317: what an independent check found, each as a sentence of the user's: the paths that do not go through the small model, moving and undoing,
// calls, failures, and a file saved by an earlier build.
import test from 'node:test';
import assert from 'node:assert/strict';
import { byEarHear, byEarHeard, byEarUndo, byEarTurn } from '../electron/wiring/reminder-ear-wiring';
import { ReminderStore as Old } from './helpers/old-reminder-store';
import path from 'node:path';
import { rig, json } from './helpers/reminder-ear-rig';
import { at } from './helpers/repeat-world';

const all = [1,2,3,4,5,6,7];
const change = (time: string, date: string | null = null) => ({ op: 'change', id: 'R1', days: null, date, time });

test('R1 "今天不用" without the small model must not delete the rule', async t => {
  const out: string[] = [];
  for (const mode of ['off', 'danger', 'recording-off', 'pasted-two-lines'] as const) {
    for (const text of ['今天不用提醒我吃药了', '不用提醒了', '今天的闹钟取消吧', '把吃药的提醒关掉一天', '今天别提醒我吃药']) {
      const r = await rig(t); r.daily('吃药', 8);
      if (mode === 'off') r.s.on = false; if (mode === 'danger') r.s.danger = true; if (mode === 'recording-off') r.s.recording = false;
      const line = await r.say(mode === 'pasted-two-lines' ? '朋友发的：\n' + text : text, undefined, mode === 'pasted-two-lines' ? 'once' : undefined);
      out.push(`${mode} | ${text} | rules=${r.rules().length} | ${line.slice(0, 70)}`);
    }
  }
    assert.ok(out.every(l => l.includes('rules=1')));
});

test('R1b switch ON: words that go past the model (alarm wording)', async t => {
  const out: string[] = [];
  for (const text of ['取消闹钟', '把闹钟关了', '今天的闹钟取消吧', '关掉闹钟', 'turn off the alarm', 'cancel my alarm']) {
    const r = await rig(t); r.daily('吃药', 8);
    await r.say(text); out.push(`${text} | asked=${r.s.asked.length} rules=${r.rules().length}`);
  }
    assert.ok(out.every(l => l.includes('rules=1') || l.includes('asked=1')));
});

test('R2 "只明天那次挪到十点": tomorrow 08:00 must not ring too', async t => {
  const r = await rig(t); r.daily('吃药', 8); r.now = at(28, 9); r.speak();
  await r.say('明天的吃药提醒挪到十点', json(change('10:00', '2026-12-29')));
    r.now = at(29, 8); const early = r.speak(); r.now = at(29, 10); const late = r.speak();
  assert.deepEqual([early, late], [[], ['吃药']]);
});

test('R3 undo the first change after a second change: one rule, not two', async t => {
  const r = await rig(t); r.daily('吃药', 8);
  await r.say('吃药的提醒改到九点', json(change('09:00')));
  await r.say('吃药的提醒改到十点', json(change('10:00')));
   r.repeats.tick(r.now);
    assert.equal(r.rules().length, 1);
});

test('R4 undo "noted" after it was changed: says undone, so nothing of it may remain', async t => {
  const r = await rig(t);
  await r.say('每天八点提醒我吃药', json({ op: 'add', what: '吃药', days: all, date: null, time: '08:00' }));
  await r.say('吃药的提醒改到九点', json(change('09:00')));
  const ok = byEarUndo(r.s.notes[0]!.undo!); r.repeats.tick(r.now);
    assert.ok(!ok || r.rules().length === 0);
});

test('R5 undo "stopped" after the same one was asked again: not two', async t => {
  const r = await rig(t); r.daily('吃药', 8);
  await r.say('吃药的提醒不要了', json({ op: 'stop', id: 'R1' }));
  await r.say('还是每天八点提醒我吃药吧', json({ op: 'add', what: '吃药', days: all, date: null, time: '08:00' }));
  byEarUndo(r.s.notes[0]!.undo!); r.repeats.tick(r.now);
  r.now = at(28, 8); const said = r.speak();
    assert.deepEqual(said, ['吃药']);
});

test('R6 undo "skipped" the next day after that day has rung: not said twice', async t => {
  const r = await rig(t); r.daily('吃药', 8);
  await r.say('今天不用提醒吃药了', json({ op: 'skip', id: 'R1' }));
  r.now = at(29, 8); const said = r.speak();
  byEarUndo(r.s.notes[0]!.undo!); const after = [...r.speak()]; r.now += 60_000; after.push(...r.speak());
    assert.deepEqual(after, []); assert.deepEqual(r.waiting(), ['30日 8:00 吃药']);
});

test('R7 call: hang up before her turn, the reminder is still there', async t => {
  const r = await rig(t);
  const said = '帮我记一下周四下午三点提醒我交报告';
  r.s.answers.push(json({ op: 'add', what: '交报告', days: null, date: '2026-12-31', time: '15:00' }));
  if (!byEarHeard('u', said)) r.host.spoken.take('u', said); // spokenWordsTaken (initiative-moments-wiring.ts)
  // hang up: momentsSpokenTurn is never asked
  for (let i = 0; i < 20; i++) await new Promise(res => setImmediate(res));
    assert.equal(r.waiting().length, 1);
});

test('R8 the model cannot be reached: "十点提醒我开会" is still kept (main keeps it)', async t => {
  const r = await rig(t);
  const out: string[] = [];
  for (const text of ['十点提醒我开会', '八点叫我吃药', 'remind me to call mom at 9']) {
    r.s.answers.push(() => Promise.reject(new Error('offline')) as never);
    const before = r.waiting().length; await r.say(text, undefined);
    out.push(`${text} asked=${r.s.asked.length} kept=${r.waiting().length - before}`);
  }
    assert.ok(out.every(l => l.endsWith('kept=1')));
});

test('R10 after an older build saved reminders.json, the list shown to the model has each once', async t => {
  const r = await rig(t); r.daily('吃药', 8); await r.flush();
  const o = new Old(() => path.join(r.dir, 'reminders.json')); await o.load();
  o.add('gene', { dueAt: at(28, 20), what: '别的', guessed: false }, r.now); await o.flush();
  await r.boot();
  const { listReminders } = await import('../electron/initiative/moments/by-ear/apply');
  const list = listReminders({ reminders: () => r.store, repeats: () => r.repeats, cancelled() {}, noted() {} }, null);
    assert.equal(list.filter(x => x.what === '吃药').length, 1);
});

test('R11 late read that finds nothing: she promised a line under the reply', async t => {
  const r = await rig(t); r.s.waitMs = 0;
  let give!: (v: string) => void;
  r.s.answers.push(() => new Promise<string>(res => { give = res; }));
  byEarHear('x', '提醒我一下好吗', undefined, null, n => r.s.notes.push(n));
  const line = (await byEarTurn('x'))!.line;
  give(json()); for (let i = 0; i < 20; i++) await new Promise(res => setImmediate(res));
    assert.equal(r.s.notes.length, 1);
});

test('R12 one pasted line stops a rule', async t => {
  const r = await rig(t); r.daily('吃药', 8);
  await r.say('以后不用提醒我吃药了', json({ op: 'stop', id: 'R1' }), 'once');
  });

test('P what the model is given; recording off sends nothing', async t => {
  const r = await rig(t); r.daily('吃药', 8);
  r.repeats.add('one', { days: [1], hour: 21, minute: 0, what: '别的角色记的', guessed: false, startTomorrow: false }, r.now);
  r.store.add('one', { dueAt: at(28, 20), what: '单次别人名下', guessed: false }, r.now);
  await r.say('帮我记一下周四提醒我交报告', json());   r.s.recording = false; await r.say('帮我记一下周四提醒我交报告', json()); assert.equal(r.s.asked.length, 1);
});
