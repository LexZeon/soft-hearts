// c646-648 group "cancel": the user's words that take her alarms or a reminder away. Behaviour over the real store, hosts and the call's line;
// made-up words only. The sentences (tests/fixtures/alarm-cancel-exam.json: [words, which of hers a person would mean, or null for "leave
// them for her to read"]) are also the questions for a later small-model trial.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AlarmStore } from '../electron/initiative/moments/alarm-store';
import { HerAlarms } from '../electron/initiative/moments/alarms';
import { MomentHost, type MomentHostPorts } from '../electron/initiative/moments/host';
import { MomentStateStore } from '../electron/initiative/moments/state-store';
import { callNotTakenLine } from '../electron/initiative/moments/reminder-chat';
import { CallBeats } from '../electron/voice/voice-call/beats';
import { Unheard } from '../electron/brain/turn-owner/unheard';
import { parseAlarmCancel } from '../shared/behaviors/alarms/prompt';
import { CALL_TEST, callWorld, until } from './helpers/call-add-on-harness';
import { steadyClock } from './helpers/steady-clock';

steadyClock(); // the steps of a call belong to one moment, however busy the machine is

const temps: string[] = [], writes: (() => Promise<unknown>)[] = []; // what is on its way to the disk arrives before its folder goes
test.after(async () => { for (const arrived of writes) await arrived(); for (const dir of temps) rmSync(dir, { recursive: true, force: true }); });
const NOW = new Date(2026, 11, 24, 14, 0).getTime(), MINUTE = 60_000;

async function rig(file?: string) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-c646-cancel-')); temps.push(dir);
  if (file !== undefined) writeFileSync(path.join(dir, 'reminders.json'), file);
  const w = { now: NOW }; let serial = 0;
  const store = new AlarmStore(() => path.join(dir, 'reminders.json'), undefined, undefined, () => `r${++serial}`);
  await store.load();
  const alarms = new HerAlarms({ store, characterId: () => 'gene', on: () => true, clock: () => w.now });
  const host = new MomentHost({ clock: () => w.now, characterId: () => 'gene', reminders: store, alarms, state: new MomentStateStore(() => null) } as unknown as MomentHostPorts);
  writes.push(() => store.settled());
  const set = (...notes: string[]) => { for (const note of notes) { w.now += 1000; alarms.takeMarkers([`alarm|in=3h|note=${note}`]); } };
  const hers = () => store.views('gene', w.now).map(view => view.note);
  const user = () => store.waiting('gene').map(item => item.what);
  const remind = (what: string) => { w.now += 1000; store.add('gene', { what, dueAt: NOW + 60 * MINUTE, guessed: false }, w.now); };
  return { w, store, alarms, host, set, hers, user, remind };
}

test('her alarms go only on words that plainly say so', () => {
  const exam = JSON.parse(readFileSync(new URL('./fixtures/alarm-cancel-exam.json', import.meta.url), 'utf8')) as [string, number | 'all' | 'any' | null][];
  assert.ok(exam.length >= 60);
  assert.deepEqual(exam.map(([say]) => [say, parseAlarmCancel(say)?.which ?? null]), exam);
});

test('a reminder to buy an alarm clock keeps her one alarm, and is noted', async () => {
  const r = await rig();
  r.set('看看汤');
  r.host.chatTurn('十分钟后提醒我买个闹钟，不要忘了');
  r.alarms.chatTurn('十分钟后提醒我买个闹钟，不要忘了');
  assert.deepEqual(r.hers(), ['看看汤']);
  assert.equal(r.user().length, 1);
});

test('"the first one … every day from now on" takes the first one only', async () => {
  const r = await rig();
  r.set('第一件', '第二件');
  r.alarms.chatTurn('取消她第一个闹钟，以后每天都提醒我喝水');
  assert.deepEqual(r.hers(), ['第二件']);
});

test('the twelfth is a number', () => assert.deepEqual(parseAlarmCancel('取消第十二个闹钟'), { which: 12 }));

test('beside taking hers away, the reminder the user names goes too; a bare one does not', async () => {
  const named = await rig();
  named.remind('取快递'); named.remind('交报告');
  assert.match(named.host.chatTurn('她的闹钟取消，取快递也不用提醒了'), /取消了用户点名的「取快递」/u);
  assert.deepEqual(named.user(), ['交报告']);
  const bare = await rig();
  bare.remind('取快递');
  assert.equal(bare.host.chatTurn('取消她的闹钟，别提醒了'), '');
  assert.deepEqual(bare.user(), ['取快递']);
});

test('"remind me to cancel the alarm" is a reminder of the user\'s', async () => {
  const r = await rig();
  r.set('看看汤');
  assert.match(r.host.chatTurn('明天八点提醒我取消闹钟'), /提醒用户「取消闹钟」/u);
  r.alarms.chatTurn('明天八点提醒我取消闹钟');
  assert.deepEqual(r.hers(), ['看看汤']);
});

test('a record that was not read is not told as empty', async () => {
  const r = await rig('{ not json');
  const hers = r.alarms.chatTurn('取消她的闹钟');
  assert.match(hers, /没读到记录/u);
  assert.doesNotMatch(hers, /现在没有留着的/u);
  const mine = r.host.chatTurn('不用提醒了');
  assert.match(mine, /没读到提醒记录/u);
  assert.doesNotMatch(mine, /没有等着的提醒/u);
});

test('said to someone else on stage: a bare "no need" takes nothing of the other\'s and shows none of its words', async () => {
  const r = await rig();
  r.remind('体检报告');
  const line = r.host.chatTurn('不用提醒了', false, 'mumu');
  assert.deepEqual(r.user(), ['体检报告']);
  assert.match(line, /一条都没有取消/u);
  assert.doesNotMatch(line, /体检/u);
  const other = r.host.chatTurn('喝水那个不用提醒了', false, 'mumu'); // names none of them
  assert.doesNotMatch(other, /体检/u);
  assert.deepEqual(r.user(), ['体检报告']);
});

test('said to someone else on stage: one the message names goes, and one asked of her goes on a bare word', async () => {
  const r = await rig();
  r.remind('体检报告'); r.remind('取快递');
  const named = r.host.chatTurn('取快递不用提醒了', false, 'mumu');
  assert.deepEqual(r.user(), ['体检报告']);
  assert.match(named, /点了名的那一条/u);
  r.host.chatTurn('十分钟后提醒我关火', false, 'mumu');
  const bare = r.host.chatTurn('不用提醒了', false, 'mumu');
  assert.deepEqual(r.user(), ['体检报告']);
  assert.match(bare, /「关火」/u);
  assert.doesNotMatch(bare, /体检/u);
});

test('said to someone else: asked again later, the words she was not told stay out of her line', async () => {
  const r = await rig();
  r.remind('体检报告');
  const line = r.host.chatTurn('体检报告不用提醒了，不用提醒我，十分钟后再提醒我', false, 'mumu');
  assert.doesNotMatch(line, /体检/u);
});

test('a call taken for someone else: she is told nothing was cancelled', () => {
  const lines = (said: string) => new CallBeats({ begin: () => ({ sentence: () => '' }) as never, enabled: () => false, record() {}, agreements: () => null,
    notTaken: (words: string) => callNotTakenLine(words, NOW) }, false, () => {}, { id: 'g', scope: {} as never, said }).sentence();
  assert.match(lines('不用提醒了'), /没有取消任何提醒/u);
  assert.match(lines('取消闹钟'), /没有取消任何提醒/u);
  assert.equal(lines('今天天气不错'), '');
});

test('what a call was given to tell her waits until a reply of hers finishes', () => {
  const kept = new Unheard();
  kept.dropped('a', ['alarm|明早']);
  const say = () => kept.spoken({ scope: 'a', visitor: false, note: '' });
  assert.match(say(), /「alarm\|明早」/u);
  assert.match(say(), /「alarm\|明早」/u); // that leg failed: nothing was told
  kept.heard();
  assert.equal(say(), '');
});

test('a call: the note goes with the next leg too when the first one was dropped for an add-on', CALL_TEST, async () => {
  let pending = '\n\n（私有：记号没有生效。）';
  await callWorld(async w => {
    await w.say('#hold:g 讲个故事吧');
    await until(() => w.starts().length === 1 && w.text(w.starts()[0]).length > 0, 'first text');
    w.advance(1700);
    await w.say('要短一点', { seconds: 0.3 });
    await until(() => w.starts().length === 2 && w.completed.includes(w.starts()[1]), 'the reply that answers both');
    const prompts = (await w.claude.inputs()).filter(row => row.user !== undefined).map(row => row.prompt ?? '');
    assert.equal(prompts.length, 2);
    assert.ok(prompts[1]!.includes('记号没有生效'));
  }, { turnNote: () => { const note = pending; pending = ''; return note; } });
});

test('review: plain ways of taking hers away that name no reminder of the user\'s leave the user\'s ones and add none', async () => {
  for (const say of ['取消喝水闹钟', '闹钟不用叫我了', '不用闹钟叫我了', '闹钟别响了，取消吧']) {
    const r = await rig();
    r.set('看看汤'); r.remind('喝水'); r.remind('交报告');
    const line = r.host.chatTurn(say);
    r.alarms.chatTurn(say);
    assert.deepEqual(r.hers(), [], say);
    assert.deepEqual(r.user(), ['喝水', '交报告'], say);
    assert.equal(line, '', say);
  }
});
