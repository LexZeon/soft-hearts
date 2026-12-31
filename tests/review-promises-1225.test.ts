// The check before packaging, "promises" (2026-12-25): docs/claude/2026-12-25-review-promises.md.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withoutNaming } from '../shared/behaviors/moments/call-me';
import { parseReminderRequest } from '../shared/behaviors/moments/reminder-parse';
import { MOMENT_KNOBS } from '../shared/behaviors/moments/knobs';
import { AlarmStore } from '../electron/initiative/moments/alarm-store';
import { HerAlarms } from '../electron/initiative/moments/alarms';
import { ReminderChat, callNotTakenLine } from '../electron/initiative/moments/reminder-chat';
import { ReminderStore } from '../electron/initiative/moments/reminder-store';
import { StageAlarms } from '../electron/initiative/moments/stage-alarms';

const NOW = new Date(2026, 11, 25, 14, 0).getTime();
const at = (days: number, hour: number) => new Date(2026, 11, 25 + days, hour).getTime();

test('a thing whose words begin like a form of address is still a reminder', () => {
  for (const said of ['十分钟后叫我宝宝喂奶', '三点叫我小组开会', '八点叫我奶奶家吃饭', '五点叫我老师办公室集合', '九点叫我老公下班', '五点叫我弟弟接电话',
    '八点叫我老板开会', '五点叫我小狗喂食', '三点叫我爷爷吃药', '三点叫我阿姨家拿钥匙']) {
    assert.equal(parseReminderRequest(said, NOW)?.kind, 'set', said);
  }
});

test('a form of address that ends the phrase is still only that', () => {
  for (const said of ['八点叫我爸爸', '八点叫我老板哦', '晚上叫我宝贝儿', '明天叫我老板娘吧', '明天叫我小王同学', '八点叫我女王大人', '八点叫我亲爱的好不好', '八点叫我宝贝别忘了']) {
    assert.equal(parseReminderRequest(said, NOW), null, said);
    assert.equal(withoutNaming(said).includes('叫'), false, said);
  }
});

async function reminders() {
  const store = new ReminderStore(() => 'C:/nonexistent-review/r.json', async () => {});
  await store.load();
  for (const [dueAt, what] of [[at(1, 8), '起床'], [at(0, 21), '喝水'], [at(0, 18), '开会']] as const) store.add('a', { dueAt, what, guessed: false }, NOW);
  const chat = new ReminderChat({ reminders: () => store, characterId: () => 'a', now: () => NOW, knobs: MOMENT_KNOBS, beingSaid: () => null,
    lastSaid: () => null, saidAnswered() {}, cancelled() {}, noted() {} });
  return { store, chat, left: () => store.waiting('a').map(item => item.what).sort() };
}

test('pointing at one by its calling ("叫我起床那个取消") cancels that one and notes nothing', async () => {
  for (const said of ['叫我起床那个取消', '八点叫我起床的那个取消掉', '明天早上叫我起床的闹钟取消掉', '把叫我起床那个取消', '取消叫我起床那个', '取消叫我起床的那个', '叫我起床那个不要了']) {
    const { chat, left } = await reminders();
    const line = chat.turn(said, false, null);
    assert.deepEqual(left(), ['喝水', '开会'].sort(), said);
    assert.match(line, /取消了/u, said);
    assert.match(callNotTakenLine(said, NOW), /没有取消任何提醒/u, said);
  }
});

test('the same pointing words with a no in front take nothing away', async () => {
  for (const said of ['别把叫我起床那个取消', '别把叫我起床的那个取消掉', '那个叫我起床的人走了', '不要取消叫我起床那个', '提醒我把订单取消', '八点提醒我取消订阅']) {
    const { chat, store } = await reminders();
    chat.turn(said, false, null);
    assert.equal(store.waiting('a').filter(item => ['起床', '喝水', '开会'].includes(item.what)).length, 3, said);
  }
});

test('typed "把八点的闹钟取消": she is told the user\'s reminders are still there', async () => {
  const { chat, left } = await reminders();
  // 十点的：没有一条对得上。正好一条对得上时现在会取消（tests/alarm-word-cancel.test.ts）。
  for (const said of ['把十点的闹钟取消', '闹钟取消', '不用闹钟了']) {
    const line = chat.turn(said, false, null);
    assert.match(line, /没有按这句话取消/u, said);
    assert.match(line, /起床/u, said);
  }
  assert.equal(left().length, 3);
  assert.equal(chat.turn('取消你的闹钟', false, null), '', 'said of hers: the user\'s list is not brought up');
  assert.equal(chat.turn('把十点的闹钟取消', true, null), '', 'a visitor is shown nothing');
  assert.doesNotMatch(chat.turn('把十点的闹钟取消', false, 'b'), /起床|喝水|开会/u, 'someone else on stage is not given the words');
});

test('her switch on: the note stays away when one of hers goes, and stays when none of hers fits', async () => {
  const { store, alarms } = await her();
  store.addHer('gene', { at: at(1, 8), on: null, talk: null, note: '叫早' }, NOW);
  assert.equal(alarms.takes('把八点的闹钟取消'), true);
  assert.equal(alarms.takes('把十点的闹钟取消'), false);
  assert.equal(alarms.takes('今天天气不错'), false);
});

async function her(stage: readonly string[] = []) {
  const store = new AlarmStore(() => 'C:/nonexistent-review/a.json', async () => {});
  await store.load();
  return { store, alarms: new HerAlarms({ store, characterId: () => 'gene', stage: () => stage, on: () => true, clock: () => NOW }) };
}

test('an alarm woken by a word is only spent once her reply to that turn is out', async () => {
  const { store, alarms } = await her();
  store.addHer('gene', { at: null, on: null, talk: '考试', note: '问结果' }, NOW);
  assert.match(alarms.chatTurn('考试出分了', null, 't1'), /问结果/u);
  // That reply failed or was stopped: the same words again still wake it.
  assert.match(alarms.chatTurn('考试出分了', null, 't2'), /问结果/u);
  alarms.takeMarkers([], null, true, 't1'); // a late end of the first turn spends nothing
  assert.equal(store.views('gene', NOW).length, 1);
  alarms.takeMarkers([], null, true, 't2');
  assert.equal(store.views('gene', NOW).length, 0);
  assert.doesNotMatch(alarms.chatTurn('考试出分了', null, 't3'), /问结果/u);
});

test('the clock moved forward: a held line on stage is not asked again early', async () => {
  const { store, alarms } = await her(['gene', 'mumi']);
  store.addHer('mumi', { at: NOW, on: null, talk: null, note: '问结果' }, NOW - 60_000);
  let calls = 0, now = NOW + 1000;
  const stage = new StageAlarms(alarms, async () => { calls++; return 'busy'; });
  stage.tick(now, () => null);
  await new Promise(resolve => setImmediate(resolve));
  const jump = 3 * 3_600_000;
  stage.clockMoved(jump); now += jump;
  stage.tick(now + 1000, () => null);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 1);
});
