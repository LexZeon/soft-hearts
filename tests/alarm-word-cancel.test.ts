// "把八点的闹钟取消" when none of her own alarms is at that time and exactly one of the user's reminders is: that one goes, and she is told which.
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AlarmStore } from '../electron/initiative/moments/alarm-store';
import { HerAlarms } from '../electron/initiative/moments/alarms';
import { MomentHost } from '../electron/initiative/moments/host';
import type { MomentHostPorts } from '../electron/initiative/moments/ports';
import { ReminderChat } from '../electron/initiative/moments/reminder-chat';
import { ReminderStore } from '../electron/initiative/moments/reminder-store';
import type { RecentlySaid } from '../electron/initiative/moments/cancel-target';
import { MomentStateStore } from '../electron/initiative/moments/state-store';
import { MOMENT_KNOBS } from '../shared/behaviors/moments/knobs';

const NOW = new Date(2026, 11, 25, 14, 0).getTime();
const at = (days: number, hour: number) => new Date(2026, 11, 25 + days, hour).getTime();
const nowhere = () => join(tmpdir(), randomUUID());
type Row = readonly [number, string];
const PLAIN: readonly Row[] = [[at(1, 8), '起床'], [at(0, 21), '喝水'], [at(0, 18), '开会']];
type Her = readonly number[];

async function room(rows: readonly Row[] = PLAIN, more: { her?: Her; herOn?: boolean; lastSaid?: RecentlySaid } = {}) {
  const store = new ReminderStore(nowhere, async () => {});
  await store.load();
  for (const [dueAt, what] of rows) store.add('a', { dueAt, what, guessed: false }, NOW - 60_000);
  const herStore = new AlarmStore(nowhere, async () => {});
  await herStore.load();
  for (const when of more.her ?? []) herStore.addHer('a', { at: when, on: null, talk: null, note: '叫早' }, NOW);
  const alarms = new HerAlarms({ store: herStore, characterId: () => 'a', on: () => more.herOn !== false, clock: () => NOW });
  const gone: string[] = [];
  const chat = new ReminderChat({ reminders: () => store, characterId: () => 'a', now: () => NOW, knobs: MOMENT_KNOBS, beingSaid: () => null,
    lastSaid: () => more.lastSaid ? { ...more.lastSaid, characterId: 'a' } : null, saidAnswered() {}, cancelled: (_, id) => { gone.push(id); }, noted() {},
    herTakes: (text, owner) => alarms.takes(text, owner), herNoneFits: (text, owner) => alarms.noneFits(text, owner), readAsUsers: text => alarms.readAsUsers(text) });
  const left = () => store.waiting('a').map(item => item.what).sort();
  return { store, herStore, alarms, chat, gone, left, say: (text: string, owner: string | null = null) => chat.turn(text, false, owner) };
}
const all = PLAIN.map(row => row[1]).sort();
const without = (what: string) => all.filter(item => item !== what);

test('the only one of the user\'s at that time goes, and she is told which', async () => {
  for (const said of ['把八点的闹钟取消', '八点的闹钟给我取消了', '八点那个闹钟帮我取消一下吧', '取消明天早上八点的闹钟', '把八点的闹钟给取消了', '取消八点起床的闹钟', '把八点的闹钟取消掉，谢谢']) {
    const r = await room();
    const line = r.say(said);
    assert.deepEqual(r.left(), without('起床'), said);
    assert.equal(line, '（应用提示：应用把用户这句话读作取消闹钟。你自己的闹钟里没有对得上的，用户记下的提醒里正好有一条对得上话里的时间，应用取消了明天 08:00的「起床」那条。还在等着的提醒：今天 21:00「喝水」、今天 18:00「开会」，应用没有动它们。）', said);
    assert.equal(r.gone.length, 1, said);
  }
});

test('two at that time, or none: nothing goes and she is told what is kept', async () => {
  for (const [rows, said] of [[[...PLAIN, [at(0, 20), '散步']], '把八点的闹钟取消'], [PLAIN, '把十点的闹钟取消']] as const) {
    const r = await room(rows);
    const line = r.say(said);
    assert.equal(r.left().length, rows.length, said);
    assert.match(line, /没有按这句话取消用户记下的任何提醒。用户记下的提醒还记着：明天 08:00「起床」/u, said);
  }
});

test('no time said: as before', async () => {
  // The last one says its time apart from the taking away: not read as which one.
  for (const said of ['闹钟取消', '不用闹钟了', '八点了，把闹钟取消', '取消闹钟，八点那个']) {
    const r = await room();
    assert.match(r.say(said), /没有按这句话取消/u, said);
    assert.deepEqual(r.left(), all, said);
  }
});

test('words that point somewhere else, or hold back, take nothing of the user\'s', async () => {
  for (const said of ['把八点喂猫的闹钟取消', '喝水那个，把八点的闹钟取消', '手机上八点的闹钟取消', '把八点的闹钟别取消', '除了八点的闹钟都取消', '取消八点以后的闹钟', '取消第2个八点的闹钟',
    '我把八点的闹钟取消了', '八点的闹钟取消了', '取消八点的闹钟，改成九点', '把八点的闹钟挪到九点', '把八点的闹钟取消，提醒还是要的']) {
    const r = await room();
    r.say(said);
    assert.deepEqual(r.left(), all, said);
  }
});

test('reports, another time and taking it back take nothing', async () => {
  for (const said of ['我取消了八点的闹钟', '八点的闹钟我取消了', '你把八点的闹钟取消了', '你已经把八点的闹钟取消了', '明天再把八点的闹钟取消', '到时候帮我取消八点的闹钟',
    '等我起床后取消八点的闹钟', '把八点的闹钟取消，还是算了', '把八点的闹钟取消，当我没说', '把八点的闹钟取消…开玩笑的']) {
    const r = await room();
    r.say(said);
    assert.deepEqual(r.left(), all, said);
  }
  for (const said of ['给我把八点的闹钟取消', '你帮我把八点的闹钟取消了', '请你把八点的闹钟取消了', '麻烦你把八点的闹钟取消了', '你把八点的闹钟取消了吧', '把八点的闹钟取消了，我想多睡会']) {
    const r = await room();
    r.say(said);
    assert.deepEqual(r.left(), without('起床'), said);
  }
});

test('her switch off: she is told nothing about alarms of her own', async () => {
  const r = await room(PLAIN, { her: [at(1, 8)], herOn: false });
  const line = r.say('把八点的闹钟取消');
  assert.match(line, /读作取消闹钟。用户记下的提醒里正好有一条/u);
  assert.doesNotMatch(line, /你自己的闹钟/u);
});

test('the user\'s went: her turn is not also told that one of hers was to go and did not', async () => {
  for (const her of [[] as number[], [at(1, 9)]]) {
    const r = await room(PLAIN, { her });
    r.say('把八点的闹钟取消');
    const hers = r.alarms.chatTurn('把八点的闹钟取消');
    assert.doesNotMatch(hers, /想取消|没有取消|这一次的/u, String(her.length));
  }
  // Nothing of the user's went: her own line says so as before, also in the turn after one that did.
  const r = await room(PLAIN, { her: [at(1, 9)] });
  r.say('把八点的闹钟取消');
  r.alarms.chatTurn('把八点的闹钟取消');
  r.say('把十点的闹钟取消');
  assert.match(r.alarms.chatTurn('把十点的闹钟取消'), /没有取消/u);
});

test('one of hers at that time comes first, however many of hers', async () => {
  for (const her of [[at(1, 8)], [at(1, 8), at(0, 20)]]) {
    const r = await room(PLAIN, { her });
    r.say('把八点的闹钟取消');
    assert.deepEqual(r.left(), all, `${her.length}`);
  }
  const other = await room(PLAIN, { her: [at(1, 9)] });
  assert.match(other.say('把八点的闹钟取消'), /取消了明天 08:00的「起床」那条/u);
  assert.deepEqual(other.left(), without('起床'));
});

test('hers not read this time: the user\'s stay', async () => {
  const r = await room();
  const unread = new HerAlarms({ store: new AlarmStore(() => null, async () => {}), characterId: () => 'a', on: () => true, clock: () => NOW });
  assert.equal(unread.noneFits('把八点的闹钟取消'), false);
  assert.equal(r.alarms.noneFits('把八点的闹钟取消'), true);
});

test('one said a moment ago at that time: not a second one', async () => {
  const r = await room(PLAIN, { lastSaid: { id: 's', what: '吃药', at: NOW - 60_000, dueAt: at(0, 8) } });
  r.say('把八点的闹钟取消');
  assert.deepEqual(r.left(), all);
});

test('a new one asked for in the same breath is not the one taken', async () => {
  const none = await room([[at(0, 21), '喝水']]);
  none.say('把九点的闹钟取消，明天八点提醒我开会');
  const fresh = await room([[at(0, 18), '开会']]);
  fresh.say('把八点的闹钟取消，明天八点提醒我交报告');
  assert.deepEqual(fresh.left(), ['交报告', '开会'].sort());
  const both = await room();
  both.say('把八点的闹钟取消，明天八点提醒我交报告');
  assert.deepEqual(both.left(), [...without('起床'), '交报告'].sort());
});

test('a visitor takes nothing; someone else on stage only what was asked of her', async () => {
  const r = await room();
  assert.equal(r.chat.turn('把八点的闹钟取消', true, null), '');
  assert.doesNotMatch(r.say('把八点的闹钟取消', 'b'), /起床|喝水|开会/u);
  assert.deepEqual(r.left(), all);
  const hers = await room([]);
  hers.say('明天八点提醒我起床', 'b');
  assert.equal(hers.say('把八点的闹钟取消', 'b'), '（应用提示：用户说不用提醒了，应用已经取消了「起床」那条提醒。）');
  assert.deepEqual(hers.left(), []);
});

test('the chat turn through the moments host: her alarms are asked before a reminder goes', async () => {
  const run = async (her: Her) => {
    const store = new ReminderStore(nowhere, async () => {}), herStore = new AlarmStore(nowhere, async () => {});
    await store.load(); await herStore.load();
    store.add('a', { dueAt: at(1, 8), what: '起床', guessed: false }, NOW);
    for (const when of her) herStore.addHer('a', { at: when, on: null, talk: null, note: '叫早' }, NOW);
    const alarms = new HerAlarms({ store: herStore, characterId: () => 'a', on: () => true, clock: () => NOW });
    const host = new MomentHost({ clock: () => NOW, characterId: () => 'a', reminders: store, alarms, state: new MomentStateStore(nowhere), journal() {} } as unknown as MomentHostPorts);
    host.chatTurn('把八点的闹钟取消');
    assert.equal(/没有取消/u.test(alarms.chatTurn('把八点的闹钟取消')), her.length > 0, String(her.length)); // hers missed (several) is said, hers not asked for is not
    return store.waiting('a').length;
  };
  assert.equal(await run([]), 0);
  assert.equal(await run([at(1, 8), at(0, 20)]), 1);
});
