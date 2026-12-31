// 第二个人来弄坏按时间取消时抓到的：取消错的、把取消记成新提醒的。每一句要么取消用户指的那条，要么一条都不动。
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pickHerByTime } from '../electron/initiative/moments/alarm-by-time';
import { ReminderChat } from '../electron/initiative/moments/reminder-chat';
import { ReminderStore } from '../electron/initiative/moments/reminder-store';
import type { AlarmView } from '../shared/behaviors/alarms/interface';
import { MOMENT_KNOBS } from '../shared/behaviors/moments/knobs';

const at = (days: number, h: number, m = 0) => new Date(2026, 11, 25 + days, h, m).getTime();
type Row = readonly [string, number, number];
const THREE: readonly Row[] = [['起床', 8, 0], ['开会', 9, 30], ['交报告', 15, 0]];

/** What went, what was newly noted, and the line, of one message. */
async function say(text: string, more: { rows?: readonly Row[]; ringing?: number; now?: number } = {}) {
  const now = more.now ?? at(0, 7), rows = more.rows ?? THREE;
  const store = new ReminderStore(() => join(tmpdir(), randomUUID()), async () => {});
  await store.load();
  rows.forEach(([what, h, m], n) => { store.add('c', { dueAt: at(0, h, m), what, guessed: false }, at(-1, 0) + n); });
  const before = store.waiting('c');
  const chat = new ReminderChat({ reminders: () => store, characterId: () => 'c', now: () => now, knobs: MOMENT_KNOBS,
    beingSaid: () => more.ringing === undefined ? null : before[more.ringing]!.id, lastSaid: () => null, saidAnswered() {}, cancelled() {}, noted() {} });
  const line = chat.turn(text, false, null), after = store.waiting('c');
  return { gone: before.filter(item => !after.some(left => left.id === item.id)).map(item => item.what).join('+'),
    added: after.filter(item => !before.some(old => old.id === item.id)).length, line };
}
async function keeps(texts: readonly string[], more: Parameters<typeof say>[1] = {}) {
  const wrong: string[] = [];
  for (const text of texts) { const got = await say(text, more); if (got.gone || got.added) wrong.push(`${text}: -${got.gone} +${got.added}`); }
  assert.deepEqual(wrong, []);
}

test('"all but this one" takes nothing: the one named is the one to keep', () =>
  keeps(['除了开会，别的提醒都取消', '除了八点那个别的提醒取消', 'cancel all reminders except the meeting one']));

test('told not to after all, or asking whether it went, takes nothing', () =>
  keeps(['不要把八点的提醒取消了', '帮我取消八点的提醒，算了还是别取消了', '八点那条提醒取消了吗', '那条提醒取消了吗']));

test('asking whether it went takes nothing, also with one waiting and the reminder named in between', async () => {
  const rows: readonly Row[] = [['起床', 8, 0]];
  await keeps(['你取消提醒了吗', '取消提醒了吗', '八点那条提醒取消了吗', '八点的提醒删掉了吗', '取消八点的提醒了没', '起床的提醒取消了吗', '你把起床的提醒取消了吗'], { rows });
  assert.equal((await say('取消八点的提醒吧', { rows })).gone, '起床', 'the asking for it still does');
});

test('a time the app cannot read is never answered with the newest one', async () => {
  await keeps(['两小时后那个别提醒了', '8.00的提醒取消', '八九点那个提醒取消', '九点以后的不用提醒了', '八点了，别提醒了', "don't remind me in 30 minutes", 'cancel the reminder at 8h']);
  await keeps(['两小时后那个不用提醒了'], { ringing: 0 });
  assert.equal((await say('现在八点了，别叫了', { ringing: 0 })).gone, '起床');
  assert.match((await say('两小时后那个别提醒了')).line, /读不出指的是哪一条，所以一条都没有取消。等着的提醒：今天 08:00「起床」/u);
  // 2026-12-26: several waiting and none agreed to a moment ago (these were noted the day before): nothing is guessed.
  const bare = await say('不用提醒了');
  assert.equal(bare.gone, '');
  assert.match(bare.line, /一条都没有取消/u);
});

test('half past twelve in the small hours is not the one at noon', async () => {
  await keeps(['凌晨十二点半那个不用提醒了'], { rows: [['午饭', 12, 30]], now: at(0, 10) });
  assert.equal((await say('凌晨十二点半那个不用提醒了', { rows: [['吃药', 0, 30]], now: at(-1, 23) })).gone, '吃药');
});

test('taking a calling back is never noted as a new one', async () => {
  for (const text of ['不用八点叫我起床了', '八点叫我起床就不用了']) {
    const got = await say(text);
    assert.deepEqual([got.gone, got.added], ['起床', 0], text);
  }
  for (const text of ['不用五分钟后提醒我了', '别半小时后提醒我喝水', '不用半小时后叫我起床了', '不用一刻钟后提醒我关火']) assert.equal((await say(text)).added, 0, text);
});

test('her alarm: a time said of the user\'s reminder is not hers, and an unread one takes nothing', () => {
  const hers = [{ id: 'h8', at: at(0, 8), note: '看你睡没睡' }, { id: 'h930', at: at(0, 9, 30), note: '问你开完会没' }] as unknown as AlarmView[];
  const pick = (text: string) => pickHerByTime(text, hers, 'any', at(0, 7));
  assert.deepEqual(pick('取消你八点的闹钟，九点半的提醒也取消'), { ids: ['h8'] });
  assert.deepEqual(pick('八点那个，把你的闹钟取消'), { ids: ['h8'] });
  assert.deepEqual(pick('取消你两小时后的闹钟'), { ids: [], miss: 'unread' });
  assert.deepEqual(pick('除了八点那个，你的闹钟都取消'), { ids: [], miss: 'unread' });
  assert.equal(pick('取消你的闹钟'), null);
});
