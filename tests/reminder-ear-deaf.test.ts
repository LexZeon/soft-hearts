// I-317: 「允许记录」 off (a new install): the small model does not listen. A sentence about a kept reminder that the app does nothing with gives her
// turn what is true, so she does not agree to what was not done; and the user is told what to say.
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate } from './helpers/chat-world';
import { wiringFunction } from './helpers/wiring-source';
import { rig, json } from './helpers/reminder-ear-rig';
import { at } from './helpers/repeat-world';
import { SEVENTY } from './helpers/plain-talk-seventy';
import { byEarDeaf, byEarSpoken } from '../electron/wiring/reminder-ear-wiring';
import { aboutAReminder } from '../electron/initiative/moments/by-ear/deaf';
import { orUnheard } from '../electron/initiative/moments/by-ear/words';

/** The twenty most ordinary ways, said just after one was noted. The last two name no wish about the reminder: they are a known gap. */
const TWENTY = ['不用了', '今天不用了', '算了别提醒了', '不用提醒我了', '别提醒了', '取消吧', '帮我取消那个提醒', '不用叫我了', '今天别叫我了', '算了', '改成九点',
  '改到九点吧', '推迟半小时', '晚半小时再提醒', '提前十分钟', '今天跳过', '这次算了', '先停一下'];
const NOT_ABOUT = ['我已经吃过了', '不吃了'];
const UNCHANGED = /应用没有取消、改动或跳过任何提醒。还会照旧响的：今天 08:00「吃药」/u;

async function off(t: import('node:test').TestContext) {
  const r = await rig(t); r.s.recording = false;
  await r.say('每天早上八点提醒我吃药');
  assert.deepEqual(r.waiting(), ['28日 8:00 吃药']);
  return r;
}

test('「今天不用了」 with recording off: the reminder stays, her turn is told so and how to cancel', async t => {
  const r = await off(t);
  const line = await r.say('今天不用了');
  assert.deepEqual(r.waiting(), ['28日 8:00 吃药']);
  assert.match(line, UNCHANGED);
  assert.match(line, /「不用提醒我吃药了」/u);
  assert.equal(r.s.asked.length, 0); // nothing went to the small model
  // The way it gives for another time works: cancel, then say the new one.
  await r.say('不用提醒我吃药了'); assert.deepEqual(r.waiting(), []);
  await r.say('八点半提醒我吃药'); assert.deepEqual(r.waiting(), ['28日 8:30 吃药']);
});

test('each of the ordinary sentences either does it or says it did not', async t => {
  for (const text of TWENTY) {
    const r = await off(t), line = await r.say(text);
    assert.ok(line, text);
    if (r.waiting().length) assert.match(line, /应用没有|一条都没有取消/u, text); else assert.match(line, /取消了/u, text);
  }
  for (const text of NOT_ABOUT) { const r = await off(t); assert.equal(await r.say(text), '', text); }
});

test('the sentence it suggests does cancel, whatever the thing is called', async t => {
  for (const what of ['吃药', '给妈妈打电话', '交报告', '浇花']) {
    const r = await rig(t); r.s.recording = false;
    await r.say(`每天早上八点提醒我${what}`); await r.say('晚上九点提醒我收衣服');
    const line = await r.say('算了');
    const suggested = /照这样说：「([^」]+)」/u.exec(line)![1]!;
    const named = what;
    assert.ok(line.includes(`「${named}」`), line);
    await r.say(suggested);
    assert.equal(r.waiting().length, 1, `${suggested} -> ${r.waiting().join()}`);
  }
});

test('seventy ordinary sentences get no line, just after noting one and long after', async t => {
  const r = await off(t);
  for (const minutes of [0, 40]) {
    r.now = at(28, 7, minutes);
    for (const text of SEVENTY) assert.equal(byEarDeaf(text), '', `${minutes} ${text}`);
  }
});

test('long after, only a sentence that says what it is about gets the line', async t => {
  const r = await off(t);
  r.now = at(28, 7, 40);
  assert.equal(byEarDeaf('今天不用了'), '');
  for (const text of ['吃药那个算了', '那个取消掉', '今天不用叫我了', '帮我把提醒停了']) assert.match(byEarDeaf(text), UNCHANGED, text);
});

test('recording on, a danger sign, nothing kept, passed-on text: no line', async t => {
  const r = await off(t);
  assert.ok(byEarDeaf('今天不用了'));
  r.s.recording = true; assert.equal(byEarDeaf('今天不用了'), '');
  r.s.recording = false; r.s.danger = true; assert.equal(byEarDeaf('今天不用了'), '');
  r.s.danger = false;
  assert.equal(byEarDeaf('【通知】\n明天的提醒取消'), '');
  assert.equal(byEarDeaf('别人的提醒停掉', 'someone-else'), ''); // that one has nothing kept
  await r.say('不用提醒我吃药了'); assert.equal(byEarDeaf('今天不用了'), '');
  assert.equal(aboutAReminder('今天不用了', ['吃药'], false, r.now), false);
});

test('a repeating one says where it can be stopped', async t => {
  const r = await rig(t); r.daily('吃药', 8); r.s.recording = false;
  assert.match(byEarDeaf('吃药那个算了'), /每天 8:00「吃药」|每天 08:00「吃药」/u);
  assert.match(byEarDeaf('吃药那个算了'), /重复的提醒/u);
});

test('in a call the same fact comes, unless the app already acted on the words', async t => {
  await off(t);
  assert.match(byEarSpoken('c1', '今天不用了'), UNCHANGED);
  assert.equal(byEarSpoken('c2', '今天不用了', true), '');
});

test('the chat turn hands it to her only when nothing else did', () => {
  const run = (reminder: string, alarm: string) => evaluate<{ momentsChatTurn(text: string): string }>(`${wiringFunction('momentsChatTurn')}\nreturn { momentsChatTurn };`.replace(/^export /gmu, ''), {
    moments: { chatTurn: () => reminder }, herAlarms: { chatTurn: () => alarm }, orUnheard, byEarDeaf: () => '（没动）', waits: null, watchContinuity: null, secretSignals: null,
    saidTurn: () => '', poseUsesChatTurn: () => '',
  }).momentsChatTurn('算了');
  assert.equal(run('', ''), '（没动）');
  assert.equal(run('（记下了）', ''), '（记下了）');
  assert.equal(run('', '（她的闹钟）'), '（她的闹钟）');
});

test('with recording on the ear still hears every one of them', async t => {
  for (const text of TWENTY) {
    const r = await rig(t); r.daily('吃药', 8);
    const line = await r.say(text, json()); assert.doesNotMatch(line, /应用没有取消、改动或跳过任何提醒/u, text);
  }
});
