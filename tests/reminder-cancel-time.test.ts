// 话里说了钟点或日子时，取消的是那个时间的那一条，不是「最近记下的」。考题：tests/fixtures/cancel-time-exam.ts（写在动代码之前）。
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AlarmStore } from '../electron/initiative/moments/alarm-store';
import { HerAlarms } from '../electron/initiative/moments/alarms';
import { ReminderChat } from '../electron/initiative/moments/reminder-chat';
import { ReminderStore } from '../electron/initiative/moments/reminder-store';
import type { RecentlySaid } from '../electron/initiative/moments/cancel-target';
import { MOMENT_KNOBS } from '../shared/behaviors/moments/knobs';
import { EXAM, EXAM_NOW, SETS } from './fixtures/cancel-time-exam';

const at = (days: number, h: number, m = 0) => { const d = new Date(EXAM_NOW); d.setDate(d.getDate() + days); d.setHours(h, m, 0, 0); return d.getTime(); };
type Row = readonly [string, number, number, number, string];

async function room(rows: readonly Row[], more: { beingSaid?: string; lastSaid?: RecentlySaid } = {}, now = EXAM_NOW) {
  let next = 0;
  const store = new ReminderStore(() => join(tmpdir(), randomUUID()), async () => {}, MOMENT_KNOBS, () => rows[next++]?.[0] ?? 'new' + next++);
  await store.load();
  rows.forEach(([, days, h, m, what], n) => { store.add('c', { dueAt: at(days, h, m), what, guessed: false }, EXAM_NOW - 60_000 + n); });
  const chat = new ReminderChat({ reminders: () => store, characterId: () => 'c', now: () => now, knobs: MOMENT_KNOBS, beingSaid: () => more.beingSaid ?? null,
    lastSaid: () => more.lastSaid ? { ...more.lastSaid, characterId: 'c' } : null, saidAnswered() {}, cancelled() {}, noted() {} });
  const left = () => store.waiting('c').map(item => item.id);
  return { chat, left, say: (text: string, owner: string | null = null) => chat.turn(text, false, owner) };
}
const goneOf = (rows: readonly Row[], left: readonly string[]) => rows.map(row => row[0]).filter(id => !left.includes(id));

test('the exam: every sentence cancels the one it points at, or nothing', async () => {
  const wrong: string[] = [];
  for (const [set, say, expect] of EXAM) {
    const r = await room(SETS[set]!);
    r.say(say);
    const got = goneOf(SETS[set]!, r.left()).join('+') || 'keep';
    const added = r.left().some(id => id.startsWith('new'));
    if (got + (added ? '+新记' : '') !== expect) wrong.push(`[${set}] ${say}: ${expect} -> ${got}${added ? '+新记' : ''}`);
  }
  assert.deepEqual(wrong, []);
  assert.ok(EXAM.length >= 80);
});

test('the lines say which one and when, or why none went, and never what she should do', async () => {
  const cancelled = (await room(SETS.one!)).say('不用八点叫我了');
  assert.equal(cancelled, '（应用提示：应用把用户这句话读作取消提醒，按话里说的时间，取消了今天 08:00的「起床」那条。还在等着的提醒：今天 09:30「开会」、今天 15:00「交报告」，应用没有动它们。）');
  const many = (await room(SETS.two!)).say('八点那个不用提醒了');
  assert.equal(many, '（应用提示：应用把用户这句话读作取消提醒。话里说的时间对得上不止一条：今天 08:00「起床」、今天 20:00「喝水」。应用分不清是哪一条，所以一条都没有取消。等着的提醒：今天 08:00「起床」、今天 20:00「喝水」、今天 09:30「开会」。）');
  const none = (await room(SETS.one!)).say('十点那个别提醒了');
  assert.equal(none, '（应用提示：应用把用户这句话读作取消提醒。等着的提醒里没有这个时间的，所以一条都没有取消。等着的提醒：今天 08:00「起床」、今天 09:30「开会」、今天 15:00「交报告」。）');
  const clash = (await room(SETS.same!)).say('八点起床那个别提醒了');
  assert.match(clash, /没找到唯一对得上的，所以一条都没有取消。等着的提醒：今天 08:30「起床」、今天 08:00「喝水」、今天 12:00「吃饭」/u);
  const other = (await room(SETS.one!)).say('买菜不用提醒了');
  assert.equal(other, '（应用提示：用户说不用提醒了，还说了别的话，但应用在等着的提醒里没找到对得上的，所以一条都没有取消。还在等着的提醒：今天 08:00「起床」、今天 09:30「开会」、今天 15:00「交报告」，应用没有动它们。）');
  const just = (await room(SETS.one!, { lastSaid: { id: 's', what: '喝水', at: EXAM_NOW - 60_000 } })).say('不用提醒了');
  assert.equal(just, '（应用提示：用户说不用提醒了。「喝水」那条刚刚才提醒过，已经结束，应用没有取消别的。还在等着的提醒：今天 08:00「起床」、今天 09:30「开会」、今天 15:00「交报告」，应用没有动它们。）');
  for (const line of [cancelled, many, none, clash, other, just]) assert.doesNotMatch(line, /请你|请问|问问|问清楚|你可以/u);
});

test('the one being said and the one just said are read by their own time', async () => {
  const rows = SETS.one!;
  const live = await room(rows, { beingSaid: 'w' });
  live.say('好的知道啦，九点半那个不用提醒了');
  assert.deepEqual(goneOf(rows, live.left()), ['k'], 'the time said wins over the one being said');
  const said = await room(rows, { lastSaid: { id: 's', what: '喝水', at: EXAM_NOW - 60_000, dueAt: at(0, 6) } });
  assert.match(said.say('六点那个不用提醒了'), /「喝水」那条刚刚才提醒过/u);
  assert.equal(said.left().length, 3);
  const both = await room(rows, { lastSaid: { id: 's', what: '喝水', at: EXAM_NOW - 60_000, dueAt: at(0, 8) } });
  assert.match(both.say('八点那个不用提醒了'), /刚刚提醒过，已经结束.*应用分不清/u);
  assert.equal(both.left().length, 3);
});

test('a time-pointed cancel with nothing waiting and no word of reminding says nothing', async () => {
  assert.equal((await room([])).say('明天那个不用了'), '');
  assert.match((await room([])).say('不用八点叫我了'), /现在没有等着的提醒/u);
});

test('someone else on stage: a time picks only among the ones asked of her', async () => {
  const r = await room(SETS.one!);
  r.say('十点提醒我喝水', 'guest');
  r.say('十一点提醒我关窗', 'guest');
  assert.match(r.say('八点那个不用提醒了', 'guest'), /定不下是哪一件，所以一条都没有取消/u);
  assert.equal(r.left().length, 5);
  r.say('十点那个不用提醒了', 'guest');
  assert.equal(r.left().length, 4);
  r.say('取消她的闹钟，三点提醒我交周报'); // not 交报告: the same words at the same time are the reminder already noted (2026-12-26)
  assert.equal(r.left().length, 5);
});

async function herRoom(rows: readonly (readonly [number, number, number, string])[]) {
  const store = new AlarmStore(() => join(tmpdir(), randomUUID()), async () => {});
  await store.load();
  rows.forEach(([days, h, m, note], n) => { store.addHer('c', { at: at(days, h, m), on: null, talk: null, note }, EXAM_NOW - 60_000 + n); });
  const alarms = new HerAlarms({ store, characterId: () => 'c', clock: () => EXAM_NOW, on: () => true });
  return { say: (text: string) => alarms.chatTurn(text), left: () => store.views('c', EXAM_NOW).map(view => view.note) };
}

test('her own alarms: the time said picks which one goes, and no other', async () => {
  const two = [[0, 9, 0, '喝水'], [1, 8, 0, '面试']] as const;
  const one = [[0, 9, 0, '喝水']] as const;
  const cases: readonly (readonly [typeof two | typeof one, string, string[]])[] = [
    [one, '取消她八点的闹钟', ['喝水']], [one, '她九点那个闹钟不要了', []], [one, '把她明天的闹钟取消', ['喝水']], [one, '把她明天的闹钟都取消', ['喝水']],
    [two, '取消她八点的闹钟', ['喝水']], [two, '把她明天的闹钟取消', ['喝水']], [two, '她明天的闹钟都取消', ['喝水']], [two, '取消她今天的闹钟', ['面试']],
    [two, '取消她十点的闹钟', ['喝水', '面试']], [two, '取消她的闹钟', ['喝水', '面试']], [one, '取消她的闹钟', []], [two, '把她的闹钟都取消', []],
  ];
  for (const [rows, text, left] of cases) {
    const r = await herRoom(rows);
    r.say(text);
    assert.deepEqual(r.left().sort(), [...left].sort(), `${rows.length} ${text}`);
  }
});

test('her own alarms: why none went is told as it is', async () => {
  const r = await herRoom([[0, 9, 0, '喝水']]);
  const line = r.say('取消她八点的闹钟');
  assert.match(line, /话里说了时间，单子上没有对得上这个时间的；应用没有取消/u);
  assert.match(line, /今天 09:00|09:00/u);
  const many = await herRoom([[0, 8, 0, '喝水'], [1, 8, 0, '面试']]);
  assert.match(many.say('取消她八点的闹钟'), /对得上这个时间的不止一个；应用没有取消/u);
  assert.deepEqual(many.left().length, 2);
});

test('a weekday prefix belongs to the time between a refusal and a reminder', async () => {
  const sunday = new Date(2026, 10, 22, 6).getTime();
  for (const words of [
    '别在下周三上午八点提醒我开会', '不用下个星期一晚上九点喊我吃药', '请勿在下一个礼拜二早上七点叫醒我',
    '不要在这周日下午两点提醒我交表', '不必在本星期日晚上八点提醒我收衣服', '别在下礼拜四15:20提醒我浇花',
    '别在下周三八点提醒我开会', '千万别在下周一八点提醒我', '别在周五十点提醒我', '别在这个星期五八点提醒我', // the day's own number is not the clock's
  ]) {
    const r = await room([], {}, sunday);
    r.say(words);
    assert.deepEqual(r.left(), [], words);
  }
  for (const words of [
    '下周三上午八点提醒我开会', '下个星期一晚上九点喊我吃药', '这周日下午两点提醒我交表',
    '分别在下周三上午八点提醒我开会', '特别在下礼拜四15:20提醒我浇花',
    '同事送别下周五晚上八点提醒我', '欢送别下周五下午三点提醒我', '人脸识别下周五下午三点提醒我交', // 送别, 识别 are words of their own
  ]) {
    const r = await room([], {}, sunday);
    r.say(words);
    assert.equal(r.left().length, 1, words);
  }
});
