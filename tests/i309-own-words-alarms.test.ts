/**
 * I-309, the alarms and reminders: the word lists and the agreed-quiet special cases go; taking a reminder or an alarm away runs old and new side
 * by side (the old way still does it; the new way only records which numbers she means). The user's own reminders are never missed. Made-up words.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MomentHost, type MomentHostPorts, type MomentJournalRow } from '../electron/initiative/moments/host';
import { AlarmStore } from '../electron/initiative/moments/alarm-store';
import { HerAlarms } from '../electron/initiative/moments/alarms';
import { MomentStateStore } from '../electron/initiative/moments/state-store';
import type { CancelCompareRow } from '../shared/behaviors/alarms/interface';
import { eveningNightKey } from '../shared/behaviors/moments/bedtime';
import { buildJournalEntry, describeJournalEntry } from '../shared/memory/journal';

const MINUTE = 60_000, NOW = new Date(2026, 11, 24, 14, 0).getTime();
const temps: string[] = [], writes: (() => Promise<unknown>)[] = []; // what is on its way to the disk arrives before its folder goes
test.after(async () => { for (const arrived of writes) await arrived(); for (const dir of temps) rmSync(dir, { recursive: true, force: true }); });
const minuteOf = (ms: number) => new Date(ms).getHours() * 60 + new Date(ms).getMinutes();

async function rig(extra: Partial<MomentHostPorts> & Record<string, unknown> = {}, english = false) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-i309-alarm-')); temps.push(dir);
  const w = { now: NOW, id: 'gene' }, asks: string[] = [], journal: MomentJournalRow[] = [], compared: CancelCompareRow[] = []; let serial = 0;
  const store = new AlarmStore(() => path.join(dir, 'reminders.json'), undefined, undefined, () => `r${++serial}`);
  const alarms = new HerAlarms({ store, characterId: () => w.id, on: () => true, clock: () => w.now, journal: row => { journal.push(row); }, compare: row => { compared.push(row); } });
  const ports = { clock: () => w.now, random: () => 0, createId: () => `m${++serial}`, characterId: () => w.id, localMinute: minuteOf, enabled: () => true, typing: () => false, call: () => false, asleep: () => false,
    visible: () => true, presence: () => null, idleSeconds: () => 5, lastInteractionAt: () => w.now - 60 * MINUTE, nightKey: (n: number) => eveningNightKey(n, minuteOf(n)), restUsed: () => true,
    state: new MomentStateStore(() => path.join(dir, 'moments-state.json')), reminders: store, alarms,
    askSpeech: (mode: string) => { asks.push(mode); host.claims({ id: `cue${asks.length}`, kind: 'speech' })?.put('inner'); return true; },
    watching: () => false, screen: () => null, unbound: () => null, drowsy: () => false, journal: (row: MomentJournalRow) => { journal.push(row); },
    compare: (row: CancelCompareRow) => { compared.push(row); }, english: () => english, ...extra } as unknown as MomentHostPorts;
  const host = new MomentHost(ports);
  writes.push(() => store.settled()); writes.push(() => host.flushNight());
  await ports.state.load(); await store.load();
  /** The chat turn as the wiring runs it (initiative-moments-wiring.ts momentsChatTurn's reminder part). */
  const chat = (text: string, owner: string | null = null, hers = false) => host.remind.turn(owner, () => hers ? '' : host.chatTurn(text));
  const add = (what: string, minutes: number) => { w.now += 1000; assert.ok(store.add('gene', { what, dueAt: w.now + minutes * MINUTE, guessed: false }, w.now)); };
  const set = (body: string) => { w.now += 1000; alarms.takeMarkers([body]); };
  const waiting = () => store.waiting('gene').map(item => item.what);
  const notes = () => store.views('gene', w.now).map(view => view.note);
  const go = (minutes: number) => { for (let i = 0; i < minutes * 4; i++) { w.now += 15_000; host.tick(); } };
  return { w, host, alarms, store, asks, journal, compared, chat, add, set, waiting, notes, go };
}

// ---------------------------------------------------------------- A4: "晚安、我睡了" is read by her, not by a word list

test('no word list reads "I am going to sleep": her alarm for it stays listed, she takes it herself; a word of her own choosing still wakes', async () => {
  const r = await rig();
  r.set('alarm|on=user-sleep|note=说句晚安'); r.set('alarm|talk=考试|note=问问考得怎样');
  for (const words of ['晚安', '我睡了', '要睡了', 'good night']) {
    const turn = r.alarms.chatTurn(words);
    assert.doesNotMatch(turn, /现在/u, words);
    assert.match(turn, /说句晚安/u);
  }
  assert.deepEqual(r.notes(), ['说句晚安', '问问考得怎样']);
  assert.match(r.alarms.chatTurn('明天考试'), /问问考得怎样」），现在用户说到了你等的那个词/u);
  r.alarms.takeMarkers(['alarm|done=1']);
  assert.deepEqual(r.notes(), []);
});

test('what she is told about it stays true: the app does not recognise that they are going to sleep', async () => {
  const r = await rig();
  assert.match(r.alarms.chatTurn('你好'), /应用会告诉你（user-sleep 除外）/u);
});

// ---------------------------------------------------------------- A1 in the moments: no agreed quiet of their own

test('the moments host keeps no agreed quiet: whatever is claimed about one, what it recognises is asked, and your reminder rings', async () => {
  const r = await rig({ agreedQuiet: () => true, quietSince: () => NOW });
  r.set('alarm|in=20m|note=自己的小事');
  r.go(21);
  assert.equal(r.asks.length, 1, 'an alarm of hers, set "before" the quiet');
  r.host.done('cue1', true);
  r.add('取快递', 5); r.go(6);
  assert.equal(r.host.view()?.kind, 'reminder'); assert.equal(r.asks.at(-1), 'promise');
});

// ---------------------------------------------------------------- A3: reminders, old and new side by side

test('her turn lists the reminders waiting as they were before the words were read; the old way still does the taking away', async () => {
  const r = await rig();
  assert.equal(r.chat('你好'), '', 'nothing waits: not a word of it');
  r.add('取快递', 60); r.add('交报告', 120);
  const turn = r.chat('取快递不用提醒了');
  assert.match(turn, /应用已经取消了用户点名的「取快递」/u);
  assert.match(turn, /1）今天 15:00「取快递」；2）今天 16:00「交报告」/u);
  assert.match(turn, /⟪remind\|done=编号⟫/u); assert.match(turn, /现在还不按它取消/u);
  assert.deepEqual(r.waiting(), ['交报告']);
  r.host.remind.reply(['remind|done=1'], null);
  assert.deepEqual(r.compared, [{ characterId: 'gene', what: 'reminder', old: [1], hers: [1], same: true }]);
});

test('her mark alone takes nothing away: the reminder still rings; the difference is kept as numbers, never words', async () => {
  const r = await rig();
  r.add('取快递', 5);
  assert.match(r.chat('那个快递我已经拿过啦'), /1）/u);
  r.host.remind.reply(['remind|done=1', 'remind|done=7', 'remind|done=x'], null);
  assert.deepEqual(r.waiting(), ['取快递']);
  assert.deepEqual(r.compared, [{ characterId: 'gene', what: 'reminder', old: [], hers: [1], same: false }]);
  assert.doesNotMatch(JSON.stringify(r.compared), /快递/u);
  r.go(6);
  assert.equal(r.host.view()?.kind, 'reminder');
});

test('the old way took one away and she named none: kept as different; neither did anything: nothing kept', async () => {
  const r = await rig();
  r.add('取快递', 60);
  r.chat('你好'); r.host.remind.reply([], null);
  assert.deepEqual(r.compared, []);
  r.chat('取快递不用提醒了'); r.host.remind.reply(undefined, null);
  assert.deepEqual(r.compared, [{ characterId: 'gene', what: 'reminder', old: [1], hers: [], same: false }]);
  r.host.remind.reply(['remind|done=1'], null);
  assert.equal(r.compared.length, 1, 'one reply per list');
});

test('a list is hers who was shown it: someone else on the stage is not shown it, and their marks are not read against it', async () => {
  const r = await rig();
  r.add('取快递', 60);
  assert.equal(r.chat('你好', 'mumi'), '');
  r.chat('你好'); r.host.remind.reply(['remind|done=1'], 'mumi');
  assert.deepEqual(r.compared, []);
  r.host.remind.reply(['remind|done=1'], 'gene');
  assert.equal(r.compared.length, 1);
});

test('the turn that only takes her alarms away still lists the reminders, and a later turn never reads an older list', async () => {
  const r = await rig();
  r.add('取快递', 60);
  assert.match(r.chat('取消她的闹钟', null, true), /「取快递」/u);
  assert.deepEqual(r.waiting(), ['取快递']);
  r.store.cancel('gene', r.store.waiting('gene')[0]!.id, r.w.now);
  assert.equal(r.chat('你好'), '');
  r.host.remind.reply(['remind|done=1'], null);
  assert.deepEqual(r.compared, []);
});

test('an English card reads the reminder list in English', async () => {
  const r = await rig({}, true);
  r.add('parcel', 60);
  const turn = r.chat('hello');
  assert.match(turn, /⟪remind\|done=number⟫/u); assert.match(turn, /「parcel」|“parcel”/u);
  assert.doesNotMatch(turn.replace(/今天/gu, ''), /[\u4e00-\u9fff]/u);
});

// ---------------------------------------------------------------- A3: her own alarms

test('taking her alarms away: she is shown the list as it was, her numbers are read against that list, and never take a neighbour', async () => {
  const r = await rig();
  r.set('alarm|in=60m|note=第一件'); r.set('alarm|in=90m|note=第二件'); r.set('alarm|in=120m|note=第三件');
  const turn = r.alarms.chatTurn('取消第一个闹钟');
  assert.match(turn, /已经取消了 1 个/u);
  assert.match(turn, /⟪alarm\|done=编号⟫照旧会取消那一条/u, 'the mark still takes away here: she is not told it is only compared');
  assert.match(turn, /1）[^；]*第一件[^；]*；2）[^；]*第二件[^；]*；3）[^；]*第三件/u);
  r.alarms.takeMarkers(['alarm|done=1']);
  assert.deepEqual(r.notes(), ['第二件', '第三件'], 'the one already gone: nothing else goes');
  assert.deepEqual(r.compared, [{ characterId: 'gene', what: 'alarm', old: [1], hers: [1], same: true }]);
});

test('her two done marks in one reply take the two she read, not whatever moved up', async () => {
  const r = await rig();
  r.set('alarm|in=60m|note=第一件'); r.set('alarm|in=90m|note=第二件'); r.set('alarm|in=120m|note=第三件');
  r.alarms.chatTurn('你好');
  r.alarms.takeMarkers(['alarm|done=1', 'alarm|done=2']);
  assert.deepEqual(r.notes(), ['第三件']);
  assert.deepEqual(r.compared, [{ characterId: 'gene', what: 'alarm', old: [], hers: [1, 2], same: false }]);
});

test('a done for something that is no cancelling (they went to sleep) is not compared; a turn with nothing to compare leaves nothing', async () => {
  const r = await rig();
  r.set('alarm|on=user-sleep|note=说句晚安');
  r.alarms.chatTurn('晚安'); r.alarms.takeMarkers(['alarm|done=1']);
  r.alarms.chatTurn('你好'); r.alarms.takeMarkers([]);
  assert.deepEqual(r.notes(), []); assert.deepEqual(r.compared, []);
});

// ---------------------------------------------------------------- found on review

test('the number she is told was cancelled is the number in the list under it, also when another one woke in the same turn', async () => {
  const r = await rig();
  r.set('alarm|talk=考试|note=第一件'); r.set('alarm|in=60m|note=第二件');
  const turn = r.alarms.chatTurn('考试完了，取消她的闹钟第2个');
  assert.match(turn, /下面单子上的第 1 个/u);
  assert.match(turn, /单子[^\n]*：1）[^；\n]*第二件/u);
});

test('a spoken reply had no list: an older typed list (its turn was stopped) is not what its numbers mean', async () => {
  const r = await rig();
  r.alarms.chatTurn('你好'); r.add('取快递', 60); r.chat('你好'); // a typed turn she never finished
  r.alarms.takeMarkers(['alarm|in=20m|note=通话里记的'], null, false);
  r.alarms.takeMarkers(['alarm|done=1'], null, false);
  assert.deepEqual(r.notes(), []);
  assert.deepEqual(r.compared, []);
  assert.match(readFileSync(new URL('../electron/wiring/senses-voice-input-wiring.ts', import.meta.url), 'utf8'), /marked: \(bodies, reply\) => momentsReplyDone\(bodies, null, reply, false\)/u);
});

// ---------------------------------------------------------------- the journal

test('the journal line holds numbers only', () => {
  const entry = buildJournalEntry({ type: 'cancel-compare', characterId: 'gene', what: 'reminder', old: [1], hers: [2], same: false }, NOW);
  assert.ok(entry);
  assert.ok(describeJournalEntry(entry!, text => text).length > 0);
  for (const bad of [{ old: ['取快递'] }, { hers: [0] }, { hers: [1.5] }, { what: '取快递' }, { same: 'yes' }])
    assert.equal(buildJournalEntry({ type: 'cancel-compare', characterId: 'gene', what: 'reminder', old: [1], hers: [2], same: false, ...bad }, NOW), null, JSON.stringify(bad));
  assert.doesNotMatch(JSON.stringify(buildJournalEntry({ type: 'cancel-compare', characterId: 'gene', what: 'alarm', old: [], hers: [1], same: false, note: '取快递' }, NOW)), /快递/u);
});
