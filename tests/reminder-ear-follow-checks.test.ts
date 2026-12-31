// I-317: a second look at answering her question, and at deleting what was asked about (independent check).
import test from 'node:test';
import assert from 'node:assert/strict';
import { byEarHear, byEarHeard, byEarSpoken, byEarTurn, byEarAnswered } from '../electron/wiring/reminder-ear-wiring';
import { rig, json } from './helpers/reminder-ear-rig';

const settle = () => new Promise<void>(resolve => { let n = 0; const turn = (): void => { if (++n > 30) resolve(); else setImmediate(turn); }; turn(); });
const ASK = JSON.stringify({ do: [], ask: '没说几点' });
const OTHER = JSON.stringify({ do: [], ask: null, other: true });
const add = (what: string, time: string) => json({ op: 'add', what, days: null, date: '2026-12-29', time });
const asked = async (t: import('node:test').TestContext) => { const r = await rig(t); await r.say('明天提醒我交报告', ASK); await settle(); return r; };

test('F1 call: she answers, keeps talking in the same utterance: the noted one stays', async t => {
  const r = await rig(t);
  r.s.answers.push(ASK, add('交报告', '09:00'), json());
  byEarHeard('u1', '明天提醒我交报告'); await settle(); byEarSpoken('u2', undefined);
  byEarHeard('u2', '九点吧'); await settle();
  assert.equal(r.waiting().length, 1);
  byEarHeard('u2', '九点吧\n今天好累啊'); await settle();
  assert.equal(r.waiting().length, 1);
});

test('F2 one chatter read as no answer, then 「九点吧」', async t => {
  const r = await asked(t);
  await r.say('今天好累啊', OTHER); await settle();
  await r.say('九点吧', add('交报告', '09:00')); await settle();
  assert.equal(r.waiting().length, 1);
});

test('F3 after a passed-on notice, chatter does not send it', async t => {
  for (const chat of ['好累啊', '不要', '今天好热', '都行', '嗯']) {
    const r = await rig(t);
    await r.say('【通知】周二下午三点全员开会，工号尾号1234'); await settle();
    await r.say(chat); await settle();
    assert.equal(r.s.asked.length, 0, chat);
  }
});

test('F4 chatter with 「一点」 while a time is asked: the invented hour is refused', async t => {
  for (const chat of ['我好一点了', '早上好呀', '今天好累']) {
    const r = await asked(t);
    await r.say(chat, add('交报告', '09:00')); await settle();
    assert.equal(r.waiting().length, 0, chat);
  }
});

test('F5 late chatter: she is not told the app is listening to a reminder', async t => {
  const r = await asked(t);
  let give!: (v: string) => void;
  r.s.waitMs = 0; r.s.answers.push(() => new Promise<string>(res => { give = res; }));
  byEarHear('c', '晚上好', undefined, null, n => r.s.notes.push(n));
  const line = (await byEarTurn('c'))?.line; byEarAnswered('c'); give(OTHER); await settle();
  assert.ok(!line);
});

test('F8 stop on the list after one time was moved: nothing of it rings', async t => {
  const r = await rig(t); r.daily('吃药', 8);
  await r.say('明天的吃药挪到十点', json({ op: 'change', id: 'R1', from: '2026-12-29', days: null, date: '2026-12-29', time: '10:00' }));
  r.repeats.stop(r.rules()[0] ? r.repeats.all()[0]!.id : '', r.now);
  assert.deepEqual(r.waiting(), []);
});

test('F10 switch off: repeating ones stay, ring, and are listed', async t => {
  const r = await rig(t); r.daily('吃药', 8); r.s.on = false;
  await r.say('今天天气不错');
  const said: string[] = [];
  for (let i = 0; i < 100; i++) { r.now += 30 * 60_000; said.push(...r.speak()); }
  assert.equal(r.rules().length, 1); assert.ok(said.length >= 2);
});

test('F11 the gate: sentences with no time and no calling', async t => {
  const r = await rig(t); r.daily('吃药', 8);
  const sent: string[] = [];
  for (const s of ['算了，不说了', '这首歌停不下来', 'stop it, you are too much', '我们跳过这个话题吧', '别忘了我们的约定', 'my friend keeps pinging me', '快递终于不用等了', 'こんな生活もうやめたい']) {
    const before = r.s.asked.length; await r.say(s); await settle(); if (r.s.asked.length > before) sent.push(s);
  }
});

test('F12 「算了，不说了」 misread as stop', async t => {
  const r = await rig(t); r.daily('吃药', 8);
  await r.say('算了，不说了', json({ op: 'stop', id: 'R1' })); await settle();
});

test('more said in the same breath after a full sentence, read as nothing: what was noted stays', async t => {
  const r = await rig(t);
  r.s.answers.push(add('交报告', '15:00'), json());
  byEarHeard('u', '帮我记一下周二下午三点提醒我交报告'); await settle();
  byEarHeard('u', '帮我记一下周二下午三点提醒我交报告\n今天好累啊'); await settle();
  assert.deepEqual(r.waiting(), ['29日 15:00 交报告']);
});

test('an answer corrected in the same breath is read with the question still', async t => {
  const r = await rig(t);
  r.s.answers.push(ASK, add('交报告', '09:00'), add('交报告', '10:00'));
  byEarHeard('u1', '明天提醒我交报告'); await settle(); byEarSpoken('u2', undefined);
  byEarHeard('u2', '九点吧'); await settle();
  byEarHeard('u2', '九点吧\n还是十点'); await settle();
  assert.deepEqual(r.waiting(), ['29日 10:00 交报告']);
});
