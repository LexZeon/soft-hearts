// 2026-12-26 (docs/claude/2026-12-26-reminders.md): reminders noted wrong, not noted, or noted twice.
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AlarmStore } from '../electron/initiative/moments/alarm-store';
import { MomentHost } from '../electron/initiative/moments/host';
import { MomentStateStore } from '../electron/initiative/moments/state-store';
import { parseReminderRequest } from '../shared/behaviors/moments/reminder-parse';
import { boxHoldsDraft, giveWordsBack } from '../src/brain/send-guard';

const at = (h: number, m = 0, day = 26) => new Date(2026, 11, day, h, m, 0, 0).getTime();
const NOON = at(12);
const read = (text: string, now = NOON) => parseReminderRequest(text, now, 40) as
  { kind: 'set'; dueAt: number; what: string; guessed: boolean } | { kind: 'unclear'; why?: string; what: string } | null;
const due = (text: string, now = NOON) => { const r = read(text, now); assert.equal(r?.kind, 'set', `${text} => ${JSON.stringify(r)}`); return r as { dueAt: number; what: string; guessed: boolean }; };
const mins = (text: string, now = NOON) => (due(text, now).dueAt - now) / 60_000;

/** A host with its own reminders file, the clock under the test's hand. */
async function world() {
  const w = { now: NOON };
  const clock = () => w.now;
  const store = new AlarmStore(() => join(tmpdir(), randomUUID()), async () => {});
  await store.load();
  const host: MomentHost = new MomentHost({ clock, characterId: () => 's', localMinute: () => 720, state: new MomentStateStore(() => null), reminders: store,
    enabled: () => true, typing: () => false, call: () => false, asleep: () => false, visible: () => true, presence: () => null, idleSeconds: () => 5,
    lastInteractionAt: () => NOON, nightKey: () => '', restUsed: () => false, askSpeech: () => false });
  const whats = () => store.waiting('s').map(item => item.what);
  return { w, host, store, whats };
}

// ---------------------------------------------------------------- lengths of time (language-3)

test('a decimal or two-part length of time is read whole', () => {
  assert.equal(mins('1.5小时后提醒我关火'), 90);
  assert.equal(mins('一点五小时后提醒我关火'), 90);
  assert.equal(mins('1小时30分钟后提醒我关火'), 90);
  assert.equal(mins('两小时零5分钟后提醒我关火'), 125);
  assert.equal(mins('1个小时半后提醒我关火'), 90);
  assert.equal(mins('一个半小时后提醒我关火'), 90);
  assert.equal(mins('remind me in an hour and a half to take it out'), 90);
  assert.equal(mins('in 2 hours 30 minutes remind me to stir'), 150);
  assert.equal(mins('in 2 hours and 30 minutes remind me to stir'), 150);
  assert.equal(mins('remind me in 1.5 hours to stir'), 90);
  assert.equal(mins('remind me in half an hour to stir'), 30);
  assert.equal(due('1.5小时后提醒我关火').what, '关火');
  assert.equal(due('remind me in an hour and a half to take it out').what, 'take it out');
  assert.equal(due('两小时零5分钟后提醒我关火').what, '关火');
});

test('a length of time read only in part is not noted as that part', () => {
  for (const text of ['1小时30秒后提醒我关火', '再过一小时三十秒提醒我关火', '过两小时一刻钟提醒我收衣服', '1天2小时后提醒我关火', 'remind me in an hour and a quarter to stir', 'remind me in 2 hours and 30 seconds to stir']) {
    assert.equal(read(text)?.kind, 'unclear', `${text} => ${JSON.stringify(read(text))}`);
  }
});

test('the plain spans still read as before', () => {
  assert.equal(mins('十分钟后提醒我喝水'), 10);
  assert.equal(mins('过两个小时叫我'), 120);
  assert.equal(mins('两刻钟后提醒我'), 30);
  assert.equal(mins('半小时后提醒我喝水'), 30);
  assert.equal(mins('remind me in 20 minutes to drink'), 20);
  assert.equal(mins('remind me in an hour to drink'), 60);
});

// ---------------------------------------------------------------- "ten minutes before" (language-2)

test('"提前十分钟提醒我" is that long before the time, and marked as worked out', () => {
  const a = due('明天下午三点开会，提前十分钟提醒我', at(9));
  assert.equal(a.dueAt, at(14, 50, 27));
  assert.equal(a.guessed, true);
  assert.equal(a.what, '开会');
  assert.equal(due('今天下午三点开会，提前半小时叫我', at(9)).dueAt, at(14, 30));
  assert.equal(due('下午三点开会，开会前十分钟提醒我', at(9)).dueAt, at(14, 50));
  assert.equal(due('下午三点开会，十分钟前提醒我', at(9)).dueAt, at(14, 50));
  assert.equal(due('半小时后开会，提前十分钟提醒我', at(9)).dueAt, at(9, 20));
  assert.equal(due('下午三点开会，提醒我提前十分钟', at(9)).dueAt, at(14, 50));
  assert.equal(due('remind me 10 minutes before my meeting at 3pm', at(9)).dueAt, at(14, 50));
  assert.equal(due('my call is at 3pm, remind me 15 minutes early', at(9)).dueAt, at(14, 45));
});

test('taken off and already gone: said as it is; not readable: unclear, so she asks', () => {
  const past = read('下午三点开会，提前十分钟提醒我', at(14, 55));
  assert.equal(past?.kind, 'unclear');
  assert.equal((past as { why?: string }).why, 'past');
  for (const text of ['下午三点开会，提前一会儿提醒我', '下午三点开会，提前提醒我', '提前十分钟提醒我开会', 'remind me a bit early before my meeting at 3pm']) {
    assert.equal(read(text, at(9))?.kind, 'unclear', `${text} => ${JSON.stringify(read(text, at(9)))}`);
  }
});

test('an "early" that is part of what to do stays there', () => {
  assert.equal(due('八点提醒我提前十分钟出门', at(5)).dueAt, at(8));
  assert.equal(due('八点提醒我提前出发', at(5)).dueAt, at(8));
  assert.equal(due('remind me at 8 to leave 10 minutes early', at(5)).dueAt, at(8));
});

// ---------------------------------------------------------------- waking (typed-F4)

test('waking someone with no am/pm said is the next morning, still marked as a guess', () => {
  const a = due('八点叫我起床');
  assert.equal(a.dueAt, at(8, 0, 27));
  assert.equal(a.guessed, true);
  assert.equal(due('七点叫醒我', at(23)).dueAt, at(7, 0, 27));
  assert.equal(due('八点叫我起床', at(6)).dueAt, at(8));
  assert.equal(due('wake me up at 8', at(12)).dueAt, at(8, 0, 27));
});

test('an afternoon nap, a said period and a plain reminder keep the old reading', () => {
  assert.equal(due('我睡个午觉，三点叫醒我', at(13)).dueAt, at(15));
  assert.equal(due('我眯一会儿，五点叫醒我', at(14)).dueAt, at(17));
  assert.equal(due('晚上八点叫我起床', at(12)).dueAt, at(20));
  assert.equal(due('八点提醒我给妈打电话', at(12)).dueAt, at(20));
});

// ---------------------------------------------------------------- long English words (language-4)

test('an English errand is not cut at forty letters', () => {
  const r = due('remind me at 6pm to call the dentist and move my appointment to next week');
  assert.ok(r.what.endsWith('to next week'), r.what);
});

test('a long English errand is kept and handed back whole, noted and at its hour', async () => {
  const w = await world();
  const line = w.host.chatTurn('remind me at 6pm to call the dentist and move my appointment to next week');
  assert.match(line, /to next week/u);
  assert.ok(w.whats()[0]!.endsWith('to next week'), w.whats()[0]);
});

// ---------------------------------------------------------------- "算了，不用提醒了" (the only one, or the one she just agreed to)

test('a throwaway word before the take-back does not turn it into words that match nothing', async () => {
  for (const words of ['算了，不用提醒了', '算了吧，不用提醒我了', '好了不用提醒了', '那个算了，不用提醒了', 'ok, cancel the reminder', 'never mind, cancel my reminder']) {
    const w = await world();
    w.host.chatTurn('十分钟后提醒我喝水');
    const line = w.host.chatTurn(words);
    assert.deepEqual(w.whats(), [], `${words} => ${line}`);
  }
});

test('spoken: the take-back of a reminder made by typing is read too', async () => {
  const w = await world();
  w.host.chatTurn('十分钟后提醒我喝水');
  w.host.spoken.take('u1', '算了，不用提醒了');
  assert.deepEqual(w.whats(), [], w.host.spoken.line('u1'));
  assert.match(w.host.spoken.line('u1'), /取消了/u);
});

test('several waiting and none just agreed to: nothing goes, and she is told what is still noted', async () => {
  const w = await world();
  w.host.chatTurn('两个小时后提醒我喝水');
  w.host.chatTurn('三个小时后提醒我开窗');
  w.w.now += 15 * 60_000;
  const line = w.host.chatTurn('算了，不用提醒了');
  assert.equal(w.whats().length, 2, line);
  assert.match(line, /一条都没有取消/u);
  assert.match(line, /喝水[^]*开窗/u);
});

test('several waiting, one of them agreed to a moment ago: that one goes', async () => {
  const w = await world();
  w.host.chatTurn('两个小时后提醒我喝水');
  w.w.now += 15 * 60_000;
  w.host.chatTurn('三个小时后提醒我开窗');
  w.w.now += 60_000;
  w.host.chatTurn('算了，不用提醒了');
  assert.deepEqual(w.whats(), ['喝水']);
});

// ---------------------------------------------------------------- take-backs the rules do not read (language-1)

test('a take-back said another way cancels nothing, and she is told so with what is still noted', async () => {
  for (const words of ['取消开会的提醒', '把开会提醒删掉', '取消所有提醒', 'cancel the meeting reminder', 'delete my reminders', 'please remove all the reminders']) {
    const w = await world();
    w.host.chatTurn('两个小时后提醒我开会');
    const line = w.host.chatTurn(words);
    assert.equal(w.whats().length, 1, words);
    assert.match(line, /应用没有按这句话取消任何提醒，还记着：[^）]*开会/u, `${words} => ${line}`);
  }
});

test('words that take nothing away, or nothing waiting, add no line', async () => {
  const w = await world();
  w.host.chatTurn('两个小时后提醒我开会');
  for (const words of ['提醒你一下，我把文件删了', '今天把缓存清掉了', 'I cancelled my subscription', '这个提醒功能挺好用']) assert.equal(w.host.chatTurn(words), '', words);
  const none = await world();
  assert.equal(none.host.chatTurn('取消开会的提醒'), '');
});

// ---------------------------------------------------------------- sent again after a failed reply (weak-3)

test('the same words sent again after a reply that never came leave one reminder, at the new time', async () => {
  const w = await world();
  w.host.chatTurn('十分钟后提醒我喝水');
  w.w.now += 3 * 60_000; // no reply: the words came back and were sent again
  const line = w.host.chatTurn('十分钟后提醒我喝水');
  assert.equal(w.whats().length, 1, line);
  assert.equal(w.store.waiting('s')[0]!.dueAt, NOON + 13 * 60_000);
  assert.match(line, /应用已经记下/u);
});

test('after she answered, the same words again are a second reminder; at the same time they are not', async () => {
  const w = await world();
  w.host.chatTurn('十分钟后提醒我喝水');
  w.host.remind.reply(undefined, null);
  w.w.now += 3 * 60_000;
  w.host.chatTurn('十分钟后提醒我喝水');
  assert.equal(w.whats().length, 2);
  w.host.chatTurn('八点提醒我给妈打电话');
  w.host.remind.reply(undefined, null);
  const line = w.host.chatTurn('八点提醒我给妈打电话');
  assert.equal(w.whats().filter(what => what === '给妈打电话').length, 1);
  assert.match(line, /早就记着/u);
});

test('a reply to a later message does not forget that an earlier one went unanswered', async () => {
  const w = await world();
  w.host.chatTurn('十分钟后提醒我喝水'); // fails
  w.host.chatTurn('今天天气真好');
  w.host.remind.reply(undefined, null);
  w.w.now += 60_000;
  w.host.chatTurn('十分钟后提醒我喝水');
  assert.equal(w.whats().length, 1);
});

// ---------------------------------------------------------------- what "noted" promises (night-2)

test('the line that says it is noted also says when it cannot sound at its hour', async () => {
  const w = await world();
  const line = w.host.chatTurn('明早八点叫我起床');
  assert.match(line, /到点时用户不在电脑前、电脑睡眠或应用没开的话，当时响不了，要等用户回来（晚了超过 12 小时就不再提醒）/u);
  assert.doesNotMatch(line, /之后说"不用提醒了"就会取消/u);
});

test('every day asked for: one is kept, and she is told it is this one time', async () => {
  const w = await world();
  const line = w.host.chatTurn('每天早上八点提醒我吃药');
  assert.equal(w.whats().length, 1);
  assert.match(line, /08:00 提醒用户「吃药」，只记了这一次，/u);
});

// ---------------------------------------------------------------- words handed back are not typing (typed-F1)

test('words handed back into an empty box do not count as typing; typing over them does', () => {
  const box = { value: '' };
  assert.equal(boxHoldsDraft(box), false);
  giveWordsBack(box, '在吗');
  assert.equal(box.value, '在吗');
  assert.equal(boxHoldsDraft(box), false);
  box.value = '在吗？';
  assert.equal(boxHoldsDraft(box), true);
  box.value = '';
  assert.equal(boxHoldsDraft(box), false);
});

test("the user's own draft still counts, also with handed-back words above it, or a line that never left the box", () => {
  const draft = { value: '我刚打的' };
  giveWordsBack(draft, '在吗');
  assert.equal(boxHoldsDraft(draft), true);
  const stayed = { value: '在吗' };
  giveWordsBack(stayed, '在吗');
  assert.equal(boxHoldsDraft(stayed), true);
});

test('someone else on the stage, or at the computer, is not given what is noted by a take-back that is not read', async () => {
  const w = await world();
  w.host.chatTurn('两个小时后提醒我开会');
  const stage = w.host.chatTurn('取消开会的提醒', false, 'guest');
  assert.match(stage, /应用没有按这句话取消任何提醒。/u);
  assert.doesNotMatch(stage, /开会」/u);
  assert.doesNotMatch(w.host.chatTurn('取消开会的提醒', true), /开会/u);
  assert.equal(w.whats().length, 1);
});
