// Codex T-1965 / T-1973 (docs/claude/2026-12-26-codex-red-a.md): a reminder put a week away, the wrong one cancelled, or one more made
// by words that ask for one less.
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AlarmStore } from '../electron/initiative/moments/alarm-store';
import { MomentHost } from '../electron/initiative/moments/host';
import { MomentStateStore } from '../electron/initiative/moments/state-store';
import { parseReminderRequest } from '../shared/behaviors/moments/reminder-parse';

// Monday 2026-12-28.
const at = (h: number, m = 0, day = 28) => new Date(2026, 11, day, h, m, 0, 0).getTime();
const NOON = at(12);
const due = (text: string, now = NOON) => {
  const read = parseReminderRequest(text, now, 40);
  assert.equal(read?.kind, 'set', `${text} => ${JSON.stringify(read)}`);
  return read as { dueAt: number; what: string; guessed: boolean };
};
const when = (text: string, now = NOON) => new Date(due(text, now).dueAt).toString().slice(0, 21);
const expect = (text: string, time: number, now = NOON) => assert.equal(when(text, now), new Date(time).toString().slice(0, 21), text);

/** A host whose reminders file already holds these, made five minutes ago in this order. */
async function world(now: number, kept: readonly (readonly [number, string])[]) {
  const store = new AlarmStore(() => join(tmpdir(), randomUUID()), async () => {});
  await store.load();
  for (const [dueAt, what] of kept) store.add('s', { dueAt, what, guessed: false }, now - 5 * 60_000);
  const host: MomentHost = new MomentHost({ clock: () => now, characterId: () => 's', localMinute: () => 720, state: new MomentStateStore(() => null), reminders: store,
    enabled: () => true, typing: () => false, call: () => false, asleep: () => false, visible: () => true, presence: () => null, idleSeconds: () => 5,
    lastInteractionAt: () => now, nightKey: () => '', restUsed: () => false, askSpeech: () => false });
  const list = () => store.waiting('s').map(item => `${new Date(item.dueAt).toTimeString().slice(0, 5)} ${item.what}`).sort();
  return { host, list };
}

// ---------------------------------------------------------------- T-1965: a part of the day beside an English clock

test('a part of the day says which half a bare English hour is, weekday or not', () => {
  expect('Remind me on Monday afternoon at 3 to call Sam', at(15));
  expect('Remind me on Monday at 3 in the afternoon to call Sam', at(15));
  expect('Remind me at 3 in the afternoon on Monday to call Sam', at(15));
  expect('Remind me at 3 on Monday afternoon to call Sam', at(15));
  expect('Remind me Monday evening at 8 to call Sam', at(20));
  expect('Remind me Monday night at 11 to call Sam', at(23));
  expect('Remind me Tuesday morning at 9 to call Sam', at(9, 0, 29));
  expect('Remind me Monday morning at 9 to call Sam', at(9, 0, 4 + 31)); // gone today: next week, not nine tonight
  expect('Remind me tomorrow afternoon at 3 to call Sam', at(15, 0, 29));
  expect('Remind me tomorrow at 7 in the evening to call Sam', at(19, 0, 29));
  expect('Remind me this afternoon at 3 to call Sam', at(15));
  expect('Remind me at 3 this afternoon to call Sam', at(15));
  expect('Remind me in the evening at 8 to call Sam', at(20));
  expect('Remind me at 11 at night to lock up', at(23));
  expect('Remind me tonight at 9 to lock up', at(21));
});

test('a part of the day with no clock is read as that part, weekday or not', () => {
  assert.equal(new Date(due('Remind me on Monday afternoon to call Sam').dueAt).getHours(), 15);
  assert.equal(new Date(due('Remind me on Monday evening to call Sam').dueAt).getHours(), 18);
});

test('a part of the day inside what is to be done does not move the clock', () => {
  expect('Remind me at 8 to send the morning report', at(20));
  expect('Remind me at 3 to prepare for the afternoon meeting', at(15));
});

test('this afternoon once it has gone is not moved to another day', () => {
  assert.equal(parseReminderRequest('Remind me this afternoon at 3 to call Sam', at(16), 40)?.kind, 'unclear');
});

test('a Chinese weekday with a part of the day is that afternoon', () => {
  expect('周一下午三点提醒我给小王打电话', at(15));
  expect('星期一下午三点提醒我打电话', at(15));
  expect('周一晚上八点提醒我打电话', at(20));
  expect('周二早上九点提醒我打电话', at(9, 0, 29));
});

// ---------------------------------------------------------------- T-1973 (1): a new one first, then another taken back

const DESK: readonly [number, string] = [at(20), 'wipe the desk'];

test('setting one and cancelling another in one sentence cancels the one named', async () => {
  const now = at(10);
  for (const text of [
    'Remind me at 13:35 today to close the window and cancel the 11:15 reminder to close the window.',
    'Remind me at 13:35 today to close the window and then cancel my 11:15 reminder.',
    'Remind me at 13:35 to close the window, cancel the 11:15 reminder to close the window.',
    'Cancel the 11:15 reminder to close the window and remind me at 13:35 to close the window.',
    'Cancel the 11:15 reminder to close the window, then at 13:35 remind me to close the window.',
  ]) {
    const w = await world(now, [[at(11, 15), 'close the window'], DESK]);
    w.host.chatTurn(text);
    assert.deepEqual(w.list(), ['13:35 close the window', '20:00 wipe the desk'], text);
  }
});

test('the same in Chinese with no comma between the two', async () => {
  const now = at(10);
  for (const text of ['13:35提醒我关窗然后取消11:15的关窗提醒', '取消11:15的关窗提醒然后13:35提醒我关窗']) {
    const w = await world(now, [[at(11, 15), '关窗'], [at(20), '擦桌子']]);
    w.host.chatTurn(text);
    assert.deepEqual(w.list(), ['13:35 关窗', '20:00 擦桌子'], text);
  }
});

// ---------------------------------------------------------------- T-1973 (2): told not to remind

test('told not to remind at a time, none is made and that one goes', async () => {
  const now = at(10);
  for (const [text, minute] of [['别在11:15提醒我关窗了。', 15], ['不要在11:15提醒我关窗了', 15], ['别在11点15分提醒我关窗了', 15], ['不用在今天11：15提醒我关窗了', 15],
    ['别再在上午11点一刻叫我关窗了', 15], ['不用11:15提醒我关窗', 15], ['别11:15提醒我关窗了', 15]] as const) {
    const w = await world(now, [[at(11, minute), '关窗'], [at(20), '擦桌子']]);
    w.host.chatTurn(text);
    assert.deepEqual(w.list(), ['20:00 擦桌子'], text);
  }
});

test('refused with a length of time in between, nothing is made', () => {
  assert.deepEqual(parseReminderRequest('别十分钟后提醒我喝水', at(10), 40), { kind: 'cancel' });
});

test('words with 别 that are no refusal still ask for a reminder', () => {
  for (const text of ['分别在11:15和12:00提醒我喝水', '别忘了11:15提醒我关窗', '别睡过头，11:15提醒我', '特别要紧，11:15提醒我关窗', '要不要11:15提醒我一下']) {
    const read = parseReminderRequest(text, at(10), 40);
    assert.notEqual(read?.kind, 'cancel', `${text} => ${JSON.stringify(read)}`);
  }
});

// ---------------------------------------------------------------- T-1973, the rest: cancels named by time and words, clock words, moving one

test('a cancel that names one by its time and words takes that one', async () => {
  const now = at(10);
  for (const text of ['取消11:15的关窗提醒。', '删掉今天11:15的关窗提醒。', '可以帮我取消今天11:15的关窗提醒吗？', '只取消11:15的关窗提醒，20:00那条保留。']) {
    const w = await world(now, [[at(11, 15), '关窗'], [at(20), '擦桌子']]);
    w.host.chatTurn(text);
    assert.deepEqual(w.list(), ['20:00 擦桌子'], text);
  }
});

test('noon and quarter past are clocks', () => {
  expect('Remind me at noon today to pick up lunch', at(12), at(10));
  expect('Remind me at a quarter past seven tomorrow morning to leave home', at(7, 15, 29), at(10));
  expect('Remind me at half past seven in the evening to leave', at(19, 30), at(10));
  expect('Remind me at a quarter to eight tomorrow to leave', at(7, 45, 29), at(10));
  assert.equal(due('Remind me at noon today to pick up lunch', at(10)).what, 'pick up lunch');
});

test('asked to move one, she is told that nothing was moved', async () => {
  const now = at(10);
  for (const text of ['把11:15关窗的提醒改到今天13:35。', '关窗的提醒从今天11:15改成今天13:35。', 'Move my 11:15 reminder to close the window to 13:35 today.', 'Reschedule my reminder for tomorrow.']) {
    const w = await world(now, [[at(11, 15), '关窗']]);
    assert.match(w.host.chatTurn(text), /应用没有按这句话改动任何提醒，还记着：.*11:15.*关窗/u, text);
    assert.deepEqual(w.list(), ['11:15 关窗'], text);
  }
});
