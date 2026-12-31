// The switch 「让她自己决定做什么」 off: a reminder the user set is still said at its hour, in words put together on this computer (Claude is not asked),
// and nothing else of hers gets out. And the clock set back while the line is already on the screen: it was said, so it counts and is not said again.
// The real moments host, store, inner loop host, opening choice and gate on a fake clock; every word here is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { MomentHost, type MomentHostPorts } from '../electron/initiative/moments/host';
import { MomentStateStore } from '../electron/initiative/moments/state-store';
import { AlarmStore } from '../electron/initiative/moments/alarm-store';
import { ProactiveSpeechGate } from '../electron/initiative/proactive-speech-gate';
import type { InnerLoopMessage } from '../electron/initiative/inner-loop/inner-loop';
import { createInnerLoopHost } from '../electron/initiative/inner-loop/host';
import { plainReminderLine } from '../shared/behaviors/moments/plain-reminder';
import { formatVisionPresentation } from '../shared/senses/vision-runtime';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';

const temps: string[] = [];
test.after(() => { for (const dir of temps) rmSync(dir, { recursive: true, force: true }); });
const MIN = 60_000, HOUR = 60 * MIN, NOW = new Date(2026, 10, 20, 14, 0).getTime();
const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
const PLAIN = '到点了，你让我提醒你：关火';

async function rig(over: { setting?: boolean; expressions?: boolean; folderReply?: boolean } = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-remind-off-')); temps.push(dir);
  const state = { now: NOW, setting: over.setting ?? false, expressions: over.expressions ?? true, painted: '', shows: true };
  const store = new AlarmStore(() => path.join(dir, 'reminders.json'));
  await store.load();
  const offered: InnerLoopMessage[] = [], cancelled: string[] = [], archived: string[] = [];
  let asked = 0, serial = 0;
  const judged: string[] = [];
  const gate = new ProactiveSpeechGate(() => state.now);
  gate.setScope('scope');
  const ports: MomentHostPorts = {
    clock: () => state.now, random: () => 0, createId: () => `m${++serial}`, characterId: () => 'gene', localMinute: ms => new Date(ms).getHours() * 60,
    enabled: () => state.setting && state.expressions, remindersEnabled: () => state.expressions, typing: () => false, call: () => false, asleep: () => false, visible: () => true, presence: () => null, idleSeconds: () => 5,
    lastInteractionAt: () => state.now - MIN, nightKey: () => 'n', restUsed: () => true, state: new MomentStateStore(() => null), reminders: store,
    askSpeech: () => {
      const cue = { id: `cue${++serial}`, kind: 'speech' as const, at: state.now, until: state.now + 1000 };
      inner.opening.claim(cue, { moment: value => host.claims(value) }, { characterId: 'gene', snapshot: { cue } as never, parameters: DEFAULT_MOOD_PARAMETERS });
      return true;
    },
    journal: () => {},
    // Something else that asks with no interval, waiting behind the switch (she only says it with the switch on).
    ...(over.folderReply ? { ownFolder: { ask: () => null, reply: () => ({}) as never, live: () => true, ended: () => {} } } : {}),
  };
  const host = new MomentHost(ports);
  const inner = createInnerLoopHost({
    gate, clock: () => state.now, setting: () => state.setting, expressions: () => state.expressions, current: () => true, canExpress: () => !gate.busy,
    characterId: () => 'gene', gateScope: () => 'scope', parameters: () => DEFAULT_MOOD_PARAMETERS,
    offer: message => { offered.push(message); if (state.shows) state.painted = formatVisionPresentation(message); }, cancelOffer: id => { cancelled.push(id); state.painted = ''; },
    surface: () => surface, presentationIdentity: () => 'p', archive: async message => { archived.push(message.text); },
    herLine: characterId => { judged.push(characterId); }, releaseSpeech: () => {}, realize: () => {}, developerMode: () => false, diagnosticsFile: () => null, diagnosticsChanged: () => {}, fatiguePhase: () => 'awake',
    context: { localMinute: () => 14 * 60, persona: () => '角色卡', language: () => '', mood: () => '', lastInteractionAt: () => state.now - 10 * MIN, profileEnabled: () => false,
      profilePoints: () => '', audioReading: () => false, ambientText: () => '' },
    moment: { current: id => host.current(id), promptLine: id => host.promptLine(id), goesOn: id => host.goesOn(id), stands: (id, shown) => host.stands(id, shown),
      done: (id, delivered, said, cut) => host.done(id, delivered, said, cut), silent: id => host.silent(id) },
    plainReminder: { clear: () => !gate.busy, out: () => false, line: id => plainReminderLine({ promptLine: host.promptLine(id), waiting: store.theUsers(), visitor: false, now: state.now }) },
    decide: async () => { asked++; return { text: '{"action":"speak","text":"该关火啦"}' }; },
  });
  const surface = { waitForPresentation: async (text: string) => state.painted === text, isPresentationCurrent: (text: string) => state.painted === text };
  const tick = async (ms = 1000) => { state.now += ms; host.tick(); inner.loop.sweep(); await flush(); };
  /** The computer's clock is moved: everyone is told, as the app does. */
  const move = (by: number) => { state.now += by; gate.clockMoved(by); inner.clockMoved(by); host.clockMoved(by); };
  const remind = () => store.add('gene', { dueAt: state.now + 10 * MIN, what: '关火', guessed: false }, state.now)!.id;
  const ack = async () => inner.loop.ack(offered.at(-1)!.id);
  return { state, store, inner, host, offered, cancelled, archived, judged, tick, move, remind, ack, asked: () => asked };
}

test('switch off: the user\'s reminder is said at its hour, worded here, and Claude is not asked', async () => {
  const r = await rig();
  const id = r.remind();
  await r.tick(10 * MIN - 2000);
  assert.equal(r.offered.length, 0, 'not early');
  await r.tick(2000);
  assert.deepEqual(r.offered.map(m => m.text), [PLAIN]);
  assert.equal(r.inner.unbilled(r.offered[0]!.id), true, 'no paid voice for it either');
  assert.equal(await r.ack(), true);
  assert.equal(r.inner.presentation.canSpeak(r.offered[0]!.id), true, 'and it may be read aloud');
  assert.equal(r.store.stateOf(id), 'fired');
  await r.tick(HOUR);
  assert.deepEqual([r.offered.length, r.archived, r.asked(), r.judged], [1, [PLAIN], 0, []], 'nothing that costs is told of it');
});

test('switch off: nothing else of hers gets out, by any way in', async () => {
  const r = await rig();
  const id = () => `x${Math.random().toString(36).slice(2)}`;
  for (const focus of [undefined, 'mood', 'play', 'rest', 'keepsake', 'give', 'touch', 'moment'] as const) {
    const cue = { id: id(), kind: 'speech' as const, at: r.state.now, until: r.state.now + 1000 };
    assert.equal(r.inner.loop.offerOpportunity(cue, focus), false, String(focus));
  }
  r.host.chatTurn('聊点别的');
  for (let i = 0; i < 10; i++) await r.tick(HOUR);
  assert.deepEqual([r.offered.length, r.asked()], [0, 0]);
});

test('switch off and her own alarm waiting: her alarm stays quiet and the user\'s reminder still comes', async () => {
  const r = await rig();
  r.store.addHer('gene', { at: r.state.now + 5 * MIN, on: null, talk: null, note: '问他吃了没' }, r.state.now);
  r.remind();
  await r.tick(5 * MIN);
  assert.equal(r.offered.length, 0);
  await r.tick(5 * MIN);
  await r.tick();
  assert.deepEqual(r.offered.map(m => m.text), [PLAIN]);
});

test('自动表现 paused is another switch: the reminder waits for it as before', async () => {
  const r = await rig({ expressions: false });
  const id = r.remind();
  await r.tick(10 * MIN);
  assert.equal(r.offered.length, 0);
  assert.equal(r.store.stateOf(id), 'due');
});

test('the switch turned off while her line is on its way does not take the reminder back', async () => {
  const r = await rig({ setting: true });
  const id = r.remind();
  await r.tick(10 * MIN);
  r.state.setting = false;
  await r.tick();
  assert.equal(await r.ack(), true);
  assert.equal(r.store.stateOf(id), 'fired');
});

test('the clock set back while the line is already on the screen: it was said, so it is kept and not said again', async () => {
  const r = await rig({ setting: true });
  const id = r.remind();
  await r.tick(10 * MIN);
  assert.equal(r.offered.length, 1);
  r.move(-HOUR);
  await r.tick();
  assert.deepEqual(r.cancelled, [], 'the bubble is not taken back');
  assert.equal(await r.ack(), true);
  assert.equal(r.store.stateOf(id), 'fired');
  assert.deepEqual(r.judged, ['gene'], 'with the switch on her line is heard as before');
  await r.tick(HOUR);
  await r.tick(HOUR);
  assert.equal(r.offered.length, 1);
});

test('the clock set back before her line reached the screen: it is taken back and comes at its hour', async () => {
  const r = await rig({ setting: true });
  r.state.shows = false;
  const id = r.remind();
  await r.tick(10 * MIN);
  r.move(-HOUR);
  await r.tick();
  assert.equal(r.cancelled.length, 1);
  assert.equal(r.store.stateOf(id), 'due');
  r.state.shows = true;
  await r.tick(HOUR - 2000);
  assert.equal(r.offered.length, 1, 'not before its hour');
  await r.tick(2000);
  assert.equal(r.offered.length, 2);
  assert.equal(await r.ack(), true);
});

test('where the waiting after a clock put ahead starts is kept in the file; a file without it reads as before', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-remind-late-')); temps.push(dir);
  const file = path.join(dir, 'reminders.json'), open = async () => { const store = new AlarmStore(() => file); await store.load(); return store; };
  const first = await open(), id = first.add('gene', { dueAt: NOW + 10 * MIN, what: '关火', guessed: false }, NOW)!.id;
  first.clockMoved(24 * HOUR, NOW + 24 * HOUR);
  first.clockMoved(HOUR, NOW + 25 * HOUR); // moved again: what was kept moves with it
  await first.flush();
  const second = await open();
  assert.equal(second.due('gene', NOW + 25 * HOUR + 11 * HOUR).item?.id, id);
  assert.equal(second.due('gene', NOW + 25 * HOUR + 12 * HOUR + 1000).item, null);
  const old = JSON.parse(readFileSync(file, 'utf8')) as { items: Record<string, unknown>[] };
  for (const item of old.items) { delete item.lateFrom; item.state = 'due'; delete item.endedAt; item.something = 'new'; }
  writeFileSync(file, JSON.stringify(old));
  const third = await open();
  assert.equal(third.due('gene', NOW + 10 * MIN + 12 * HOUR).item?.id, id);
  assert.equal(third.due('gene', NOW + 10 * MIN + 12 * HOUR + 1000).item, null);
});

test('switch off: something of hers already waiting in the slot steps aside for the reminder', async () => {
  const r = await rig({ folderReply: true });
  await r.tick();
  r.remind();
  await r.tick(10 * MIN);
  await r.tick();
  assert.deepEqual(r.offered.map(m => m.text), [PLAIN]);
});

test('the switch turned off while a line of her own is on its way takes it back', async () => {
  const r = await rig({ setting: true });
  assert.equal(r.inner.loop.offerOpportunity({ id: 'own', kind: 'speech', at: r.state.now, until: r.state.now + 1000 }, 'mood'), true);
  await flush();
  assert.equal(r.offered.length, 1);
  r.state.setting = false;
  assert.equal(await r.ack(), false);
});
