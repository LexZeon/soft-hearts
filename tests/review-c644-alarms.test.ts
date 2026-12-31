// DeepSeek c644 1, 7-10: her alarms and the user's reminders. Behaviour over the real store and hosts; made-up words only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AlarmStore } from '../electron/initiative/moments/alarm-store';
import { HerAlarms } from '../electron/initiative/moments/alarms';
import { MomentHost, type MomentHostPorts } from '../electron/initiative/moments/host';
import { MomentStateStore } from '../electron/initiative/moments/state-store';
import { alarmWokeLine } from '../shared/behaviors/alarms/prompt';
import { momentPromptLine } from '../shared/behaviors/moments/prompt';

const temps: string[] = [], writes: (() => Promise<unknown>)[] = []; // what is on its way to the disk arrives before its folder goes
test.after(async () => { for (const arrived of writes) await arrived(); for (const dir of temps) rmSync(dir, { recursive: true, force: true }); });
const NOW = new Date(2026, 11, 24, 14, 0).getTime(), MINUTE = 60_000;

async function rig() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-c644-alarm-')); temps.push(dir);
  const w = { now: NOW }; let serial = 0;
  const store = new AlarmStore(() => path.join(dir, 'reminders.json'), undefined, undefined, () => `r${++serial}`);
  await store.load();
  const alarms = new HerAlarms({ store, characterId: () => 'gene', on: () => true, clock: () => w.now });
  const host = new MomentHost({ clock: () => w.now, characterId: () => 'gene', reminders: store, alarms, state: new MomentStateStore(() => null) } as unknown as MomentHostPorts);
  writes.push(() => store.settled());
  const set = (body: string) => { w.now += 1000; alarms.takeMarkers([body]); };
  const user = () => store.waiting('gene').map(item => item.what);
  return { w, store, alarms, host, set, user };
}

test('a new reminder asked for beside taking her alarms away is noted', async () => {
  for (const [words, what] of [
    ['取消她的闹钟，明天下午三点提醒我交报告', ['交报告']],
    ['明天下午三点提醒我交报告，把她的闹钟都取消', ['交报告']],
    ['取消她的闹钟 明天下午三点提醒我交报告', ['交报告']],
    ['取消她的闹钟明天下午三点提醒我交报告', ['交报告']],
    ['不用闹钟了，明天八点叫我', ['到点了']],
    ['她的提醒不用了，明天八点提醒我带伞', ['带伞']],
  ] as const) {
    const r = await rig();
    r.host.chatTurn(words);
    assert.deepEqual(r.user(), what, words);
  }
});

test('words that only take hers away note nothing and take nothing of the user\'s', async () => {
  for (const words of ['取消她的闹钟', '取消她明天八点叫我的闹钟', '把她的闹钟取消，别提醒了', '她的提醒不用了',
    '他说：取消她的闹钟，明天三点提醒我交报告', '请把「取消她的闹钟，明天三点提醒我」翻译成英文']) {
    const r = await rig();
    r.store.add('gene', { what: '取快递', dueAt: NOW + 60 * MINUTE, guessed: false }, NOW);
    assert.equal(r.host.chatTurn(words), '', words);
    assert.deepEqual(r.user(), ['取快递'], words);
  }
});

test('a late alarm or reminder says how late, and nothing about where the user was', () => {
  const lines = [alarmWokeLine('喝水', 'time', 21), momentPromptLine({ kind: 'reminder', facts: { what: '交报告', dueAt: NOW, lateMinutes: 21 } })];
  for (const line of lines) {
    assert.match(line, /过了约 21 分钟/u);
    assert.doesNotMatch(line, /不在/u);
  }
});

test('a number that is not on the list is not told as "none are kept"', async () => {
  const r = await rig();
  r.set('alarm|in=60m|note=第一件'); r.set('alarm|in=2h|note=第二件');
  const line = r.alarms.chatTurn('取消她的第5个闹钟');
  assert.equal(r.store.views('gene', r.w.now).length, 2);
  assert.doesNotMatch(line, /没有留着的/u);
  assert.match(line, /单子上没有第 5 个/u);
});

test('the count beside an unnamed cancel is the count of the list under it', async () => {
  const r = await rig();
  r.set('alarm|talk=考试|note=第一件'); r.set('alarm|in=60m|note=第二件');
  const out = r.alarms.chatTurn('考试完了，取消她的闹钟');
  assert.match(out, /单子上现在还有 1 个/u);
  assert.doesNotMatch(out, /留着 2 个|这句话之前的单子/u);
  r.set('alarm|talk=面试|note=第三件'); r.set('alarm|talk=面试|note=第四件');
  r.alarms.cancel(r.store.views('gene', r.w.now)[0]!.id);
  const none = r.alarms.chatTurn('面试完了，取消她的闹钟');
  assert.match(none, /现在单子上没有还留着的了/u);
});

test('the list does not say a passed alarm has not come yet', async () => {
  const r = await rig();
  r.set('alarm|in=60m|note=喝水');
  r.w.now += 61 * MINUTE;
  const out = r.alarms.chatTurn('你好');
  assert.match(out, /喝水/u);
  assert.doesNotMatch(out, /还没到/u);
});

// Second look at 1: the order turned round without a comma, and a new reminder whose own words name an alarm clock.
test('a new reminder said first with no comma, or naming an alarm clock itself, is noted too', async () => {
  for (const [words, what] of [
    ['明天下午三点提醒我交报告顺便取消她的闹钟', '交报告'],
    ['明天下午三点提醒我交报告顺便把她的闹钟都取消', '交报告'],
    ['明天下午三点提醒我交报告取消她的闹钟', '交报告'],
    ['取消她的闹钟，明天下午三点提醒我带上闹钟', '带上闹钟'],
    ['明天下午三点提醒我买个闹钟，不要忘了', '买个闹钟，不要忘了'],
  ] as const) {
    const r = await rig();
    r.host.chatTurn(words);
    assert.deepEqual(r.user(), [what], words);
  }
});

test('words that only say which of hers to take away are not a reminder', async () => {
  for (const words of ['把她的闹钟里明天八点叫我那个删掉', '删掉她的闹钟里叫我起床那条', '她的闹钟，明天八点叫我的那个，取消',
    '她叫我起床的闹钟，取消掉', '不要她的闹钟叫我']) {
    const r = await rig();
    assert.equal(r.host.chatTurn(words), '', words);
    assert.deepEqual(r.user(), [], words);
  }
});
