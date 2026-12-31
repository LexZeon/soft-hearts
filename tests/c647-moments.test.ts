/**
 * DeepSeek audit c647, the "moments" group (docs/claude/2026-12-25-audit-c646-648-moments.md). The real moments host, stores, inner loop and
 * gate on a fake clock; every word here is made up.
 *  - a reminder or her alarm taken away while she thinks of it is not said (nor is one already offered to the window kept there);
 *  - a line the user talked over is not a try of hers;
 *  - what she is told about "now" is now; a guest's turn says nothing of how long since the user talked to her;
 *  - the sentences she is told about her marks and about a time already gone are true.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { MomentHost, type MomentHostPorts, type MomentJournalRow } from '../electron/initiative/moments/host';
import { DUE, SEC, waiting } from './helpers/i304-rig';
import { MomentStateStore } from '../electron/initiative/moments/state-store';
import { AlarmStore } from '../electron/initiative/moments/alarm-store';
import { HerAlarms } from '../electron/initiative/moments/alarms';
import { StageAlarms } from '../electron/initiative/moments/stage-alarms';
import { ProactiveSpeechGate } from '../electron/initiative/proactive-speech-gate';
import { InnerLoop, type InnerLoopMessage } from '../electron/initiative/inner-loop/inner-loop';
import { createInnerLoopHost } from '../electron/initiative/inner-loop/host';
import { innerLoopPrompt, type InnerLoopContextSources } from '../electron/initiative/inner-loop/context';
import { eveningNightKey } from '../shared/behaviors/moments/bedtime';
import { momentPromptLine } from '../shared/behaviors/moments/prompt';
import { MOMENT_KNOBS } from '../shared/behaviors/moments/knobs';
import { alarmSentence } from '../shared/behaviors/alarms/prompt';
import { ALARM_EVENTS } from '../shared/behaviors/alarms/interface';
import { waitFieldSentence } from '../shared/behaviors/alarms/wait';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';

const temps: string[] = [];
test.after(() => { for (const dir of temps) rmSync(dir, { recursive: true, force: true }); });
const temp = () => { const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-c647-')); temps.push(dir); return dir; };
const MIN = 60_000, NOW = new Date(2026, 10, 20, 14, 0).getTime();
const minuteOf = (ms: number) => { const d = new Date(ms); return d.getHours() * 60 + d.getMinutes(); };
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };

/** The moments host and the inner loop, wired as the app wires them. */
async function rig() {
  const dir = temp();
  const state = { now: NOW, on: true, typing: false, watching: true };
  const store = new AlarmStore(() => path.join(dir, 'reminders.json'));
  await store.load();
  const alarms = new HerAlarms({ store, characterId: () => 'gene', on: () => state.on, clock: () => state.now });
  const offered: InnerLoopMessage[] = [], dropped: string[] = [], asked: string[] = [], rows: MomentJournalRow[] = [];
  let answer: () => void = () => {}, serial = 0;
  const gate = new ProactiveSpeechGate(() => state.now);
  gate.setScope('scope');
  const ports: MomentHostPorts = {
    clock: () => state.now, random: () => 0, createId: () => `m${++serial}`, characterId: () => 'gene', localMinute: minuteOf, enabled: () => true,
    typing: () => state.typing, call: () => false, asleep: () => false, visible: () => true, presence: () => null, idleSeconds: () => 5,
    lastInteractionAt: () => state.now - MIN, nightKey: () => 'n', restUsed: () => true, state: new MomentStateStore(() => path.join(dir, 'moments-state.json')),
    reminders: store, alarms, watching: () => state.watching,
    askSpeech: () => {
      const cue = { id: `cue${++serial}`, kind: 'speech' as const, at: state.now, until: state.now + 1000 };
      const claim = host.claims(cue);
      if (!claim) return false;
      const started = loop.offerOpportunity(cue, 'moment');
      claim.put(started ? 'inner' : 'quiet');
      return started;
    },
    journal: row => { rows.push(row); },
  };
  const host = new MomentHost(ports);
  const loop: InnerLoop = createInnerLoopHost({
    gate, clock: () => state.now, setting: () => true, expressions: () => true, current: () => true, canExpress: () => true,
    characterId: () => 'gene', gateScope: () => 'scope', parameters: () => DEFAULT_MOOD_PARAMETERS, userDataDir: () => dir,
    offer: message => { offered.push(message); }, cancelOffer: id => { dropped.push(id); }, surface: () => null, presentationIdentity: () => 'p', archive: async () => {},
    releaseSpeech: () => {}, realize: () => {}, developerMode: () => false, diagnosticsFile: () => null, diagnosticsChanged: () => {}, fatiguePhase: () => 'awake',
    context: { localMinute: () => 14 * 60, persona: () => '角色卡', language: () => '', mood: () => '', lastInteractionAt: () => state.now - 10 * MIN, profileEnabled: () => false, profilePoints: () => '', audioReading: () => false, ambientText: () => '' },
    moment: { current: id => host.current(id), promptLine: id => host.promptLine(id), goesOn: id => host.goesOn(id), stands: id => host.stands(id),
      done: (id, delivered, said, cut) => host.done(id, delivered, said, cut), silent: id => host.silent(id) },
    decide: async () => { asked.push('ask'); await new Promise<void>(resolve => { answer = resolve; }); return { text: '{"action":"speak","text":"该喝水了"}' }; },
  } as Parameters<typeof createInnerLoopHost>[0]).loop;
  const tick = (ms = 1000) => { state.now += ms; host.tick(); loop.sweep(); };
  return { state, store, alarms, host, loop, gate, offered, dropped, asked, rows, tick, answer: async () => { answer(); await flush(); } };
}
type Rig = Awaited<ReturnType<typeof rig>>;

/** Her alarm, or the user's reminder, has come due and she is thinking of the line. */
async function thinking(kind: 'hers' | 'users') {
  const r = await rig();
  if (kind === 'hers') r.alarms.takeMarkers(['alarm|in=10m|note=喝水']);
  else r.store.add('gene', { dueAt: r.state.now + 10 * MIN, what: '关火', guessed: false }, r.state.now);
  const id = () => r.store.views('gene', r.state.now)[0]?.id ?? '';
  const reminderId = kind === 'hers' ? id() : r.store.waiting('gene')[0]!.id;
  r.tick(10 * MIN);
  await flush();
  assert.equal(r.host.view()?.phase, 'offered');
  assert.equal(r.asked.length, 1);
  return { ...r, reminderId };
}

const TAKEN_AWAY: readonly [string, 'hers' | 'users', (r: Rig & { reminderId: string }) => void][] = [
  ['her alarms switched off', 'hers', r => { r.state.on = false; }],
  ['her alarm taken away on the page', 'hers', r => { r.alarms.cancel(r.reminderId); }],
  ['the reminder cancelled', 'users', r => { r.store.cancel('gene', r.reminderId, r.state.now); }],
  ['the character\'s reminders cleared', 'users', r => { r.store.recyclable.held('gene', undefined); }],
];

for (const [name, kind, take] of TAKEN_AWAY) {
  for (const ticked of [true, false]) {
    test(`${name} while she thinks of it (${ticked ? 'the clock has ticked' : 'before the next tick'}): not said`, async () => {
      const r = await thinking(kind);
      take(r);
      if (ticked) r.tick();
      await r.answer();
      assert.deepEqual(r.offered, []);
    });
  }
  test(`${name} with the line already handed to the window: it is taken back`, async () => {
    const r = await thinking(kind);
    await r.answer();
    assert.equal(r.offered.length, 1);
    take(r);
    r.loop.sweep();
    assert.deepEqual(r.dropped, [r.offered[0]!.id]);
    assert.equal(await r.loop.ack(r.offered[0]!.id), false);
  });
}

test('left alone, the line comes out', async () => {
  for (const kind of ['hers', 'users'] as const) {
    const r = await thinking(kind);
    r.tick();
    await r.answer();
    assert.equal(r.offered.length, 1);
    r.loop.sweep();
    assert.deepEqual(r.dropped, []);
  }
});

test('talked over three times, the reminder or her alarm is still waiting, waits while the user talks, and is asked again after', async () => {
  for (const kind of ['users', 'hers'] as const) {
    const r = await thinking(kind);
    for (let i = 1; i <= 3; i++) {
      r.state.typing = true;
      r.gate.cancel('user');
      await flush();
      assert.equal(r.store.stateOf(r.reminderId), 'due', `${kind} ${i}`);
      r.tick(30_000);
      assert.equal(r.asked.length, i, 'nothing is asked while the user is at it');
      await r.answer();
      r.state.typing = false;
      r.tick(30_000);
      await flush();
      assert.equal(r.asked.length, i + 1, `${kind}: asked again ${i}`);
    }
    await r.answer();
    assert.equal(r.offered.length, 1);
  }
});

test('a line of hers on the stage that the user talked over, or that never found the stage free, is not a try of hers', async () => {
  for (const end of ['talked over', 'busy', 'failed'] as const) {
    const store = new AlarmStore(() => path.join(temp(), 'reminders.json'));
    await store.load();
    const alarms = new HerAlarms({ store, characterId: () => 'gene', stage: () => ['gene', 'mumi'], on: () => true, clock: () => NOW });
    const item = store.addHer('mumi', { at: NOW, on: null, talk: null, note: '汤' }, NOW - MIN)!;
    let rang = 0;
    const stage: StageAlarms = new StageAlarms(alarms, async () => {
      rang++;
      if (end !== 'talked over') return end;
      stage.userTurn();
      return 'dropped';
    });
    for (let i = 0; i < 4; i++) { stage.tick(NOW + i * 10 * MIN, () => null); await flush(); }
    assert.equal(store.stateOf(item.id), end === 'failed' ? 'missed' : 'due', end);
    assert.equal(rang >= 3, true, end);
    await store.flush();
  }
});

test('a stage alarm taken away while her line waits for the stage does not get it', async () => {
  const store = new AlarmStore(() => path.join(temp(), 'reminders.json'));
  await store.load();
  const alarms = new HerAlarms({ store, characterId: () => 'gene', stage: () => ['gene', 'mumi'], on: () => true, clock: () => NOW });
  const item = store.addHer('mumi', { at: NOW, on: null, talk: null, note: '汤' }, NOW - MIN)!;
  let clear: () => boolean = () => false;
  const stage = new StageAlarms(alarms, async (_owner, _facts, _stop, may) => { clear = may; return new Promise<'said'>(() => {}); });
  stage.tick(NOW, () => null);
  await flush();
  assert.equal(clear(), true);
  store.dropHerIds('mumi', new Set([item.id]), NOW);
  assert.equal(clear(), false, 'asked again right before it is shown');
  await store.flush();
});

test('a moment that waited tells her the time it is now', async () => {
  const dir = temp();
  const state = { now: new Date(2026, 10, 23, 1, 40).getTime(), typing: true };
  let serial = 0;
  const ports: MomentHostPorts = {
    clock: () => state.now, random: () => 0, createId: () => `m${++serial}`, characterId: () => 'gene', localMinute: minuteOf,
    enabled: () => true, typing: () => state.typing, call: () => false, asleep: () => false, visible: () => true, presence: () => null,
    idleSeconds: () => 5, lastInteractionAt: () => state.now - 60 * MIN, nightKey: n => eveningNightKey(n, minuteOf(n)), restUsed: () => false,
    state: new MomentStateStore(() => path.join(dir, 'moments-state.json')),
    askSpeech: () => { const claim = host.claims({ id: `cue${++serial}`, kind: 'speech' }); claim?.put('inner'); return true; },
  };
  const host = new MomentHost(ports);
  await ports.state.load();
  host.tick();
  state.now += 2 * MIN;
  state.typing = false;
  host.tick();
  const line = host.promptLine('gene');
  assert.match(line, /现在 01:42/u);
  assert.match(line, /已经过了这个点约 72 分钟/u);
});

test('what was noticed some minutes ago says so; what was noticed just now does not', () => {
  for (const moment of [{ kind: 'back', facts: { awayMinutes: 8 } }, { kind: 'sitting', facts: { minutes: 50 } }, { kind: 'screen', facts: { screen: 'stuck' } }] as const) {
    assert.doesNotMatch(momentPromptLine(moment), /分钟前注意到/u);
    assert.match(momentPromptLine({ ...moment, facts: { ...moment.facts, noticedMinutesAgo: 3 } }), /约 3 分钟前注意到的，现在不一定还是这样/u);
  }
});

test('with someone else at the computer she is told nothing about when the user last talked to her; with the user there she is', () => {
  for (const relaxed of [false, true]) for (const visitor of [true, false]) {
    const sources: InnerLoopContextSources = {
      now: () => NOW, localMinute: () => 14 * 60, persona: () => '角色卡', language: () => '', mood: () => '',
      parameters: () => DEFAULT_MOOD_PARAMETERS, lastInteractionAt: () => NOW - 7 * MIN, profileEnabled: () => false, profilePoints: () => '',
      audioReading: () => false, ambientText: () => '', moment: () => '有一条提醒到点了。', visitor: () => visitor, realer: () => relaxed,
    };
    const claim = { id: 'c', kind: 'speech' as const, at: NOW, until: NOW + 1000, characterId: 'gene' };
    const prompt = innerLoopPrompt(sources, claim, true, { asleep: false, drowsy: false, night: false, quiet: false }, null, false, 'moment');
    assert.doesNotMatch(prompt, /还没有和你互动过|还没和你说过话/u);
    assert.equal(/上次和你互动|7 分钟/u.test(prompt), !visitor, `${visitor}\n${prompt}`);
  }
});

test('she is not promised word of what the app only sees while you two watch the screen', () => {
  assert.match(alarmSentence(), /一起看屏幕时才有 video-end\|screen-error\|game-over\|win\|download-done；/u);
  for (const word of ALARM_EVENTS) assert.ok(alarmSentence().includes(word), word);
});

test('a time already gone, or too far off, is told as that, not as a time the app did not hear', async () => {
  const r = await rig();
  r.state.now = NOW; // 14:00
  const gone = r.host.chatTurn('今天早上八点提醒我浇花');
  assert.match(gone, /那个时间已经过了，所以没有记下/u);
  assert.doesNotMatch(gone, /没听出/u);
  assert.match(r.host.chatTurn('提醒我浇花'), /没听出是什么时候/u);
});

test('what she is told about the user says 用户', () => { assert.doesNotMatch(waitFieldSentence(), /对方/u); });

test('switched off just before she comes back with the line: the record says the switch, not that the user cancelled it', async () => {
  const r = await thinking('hers');
  r.state.on = false;
  await r.answer();
  assert.deepEqual(r.rows.filter(row => row.kind === 'her-alarm' && row.outcome !== 'set').map(row => `${row.outcome}:${row.why}`), ['skipped:switch']);
});

test('a stage line that was withdrawn, or that met a guest, spends no try however it then ends', async () => {
  for (const end of ['switched off', 'guest'] as const) {
    const store = new AlarmStore(() => path.join(temp(), 'reminders.json'));
    await store.load();
    let on = true, guest = false;
    const alarms = new HerAlarms({ store, characterId: () => 'gene', stage: () => ['gene', 'mumi'], on: () => on, clock: () => NOW });
    const item = store.addHer('mumi', { at: NOW, on: null, talk: null, note: '汤' }, NOW - MIN)!;
    const gate = () => guest ? 'away' as const : null;
    let finish: () => void = () => {};
    const stage = new StageAlarms(alarms, () => new Promise(resolve => { finish = () => resolve('failed'); }));
    for (let i = 0; i < 4; i++) {
      on = true; guest = false;
      stage.tick(NOW + i * 10 * MIN, gate);
      await flush();
      if (end === 'guest') guest = true; else { on = false; stage.tick(NOW + i * 10 * MIN + 1000, gate); }
      finish();
      await flush();
    }
    assert.equal(store.stateOf(item.id), 'due', end);
    await store.flush();
  }
});

test('her wait that ran out while the line was being thought of is not said', () => {
  const r = waiting();
  r.state.typing = true;
  r.run(DUE + 3 * MIN - 20 * SEC);
  r.state.typing = false;
  r.run(16 * SEC);
  assert.equal(r.host.view()?.phase, 'offered');
  r.run(30 * SEC);
  assert.equal(r.host.view(), null);
  assert.equal(r.host.goesOn('cue1'), false);
});

test('a stage line that never found the stage free, or was talked over, is not asked again the next second (each ask is a paid call)', async () => {
  for (const [end, wait] of [['busy', MOMENT_KNOBS.reminder.retryMinutes * MIN], ['dropped', MOMENT_KNOBS.ask.retrySeconds * SEC]] as const) {
    const store = new AlarmStore(() => path.join(temp(), 'reminders.json'));
    await store.load();
    const alarms = new HerAlarms({ store, characterId: () => 'gene', stage: () => ['gene', 'mumi'], on: () => true, clock: () => NOW });
    const item = store.addHer('mumi', { at: NOW - 61 * MIN, on: null, talk: null, note: '汤' }, NOW - 62 * MIN)!;
    let rang = 0;
    const stage = new StageAlarms(alarms, async () => { rang++; return end; });
    const tick = async (at: number) => { stage.tick(at, () => null); await flush(); };
    for (let at = NOW; at < NOW + wait; at += SEC) await tick(at);
    assert.equal(rang, 1, end);
    await tick(NOW + wait + SEC);
    assert.equal(rang, 2, `${end}: asked again after the wait`);
    await tick(NOW - 60 * MIN); // the clock set back: the wait does not stretch to an hour
    assert.equal(rang, 3, `${end}: clock set back`);
    assert.equal(store.stateOf(item.id), 'due', end);
    await store.flush();
  }
});

test('with someone else there at night, the rest line says nothing about when the user last talked to her', () => {
  for (const relaxed of [false, true]) {
    const sources: InnerLoopContextSources = {
      now: () => NOW, localMinute: () => 60, persona: () => '角色卡', language: () => '', mood: () => '',
      parameters: () => DEFAULT_MOOD_PARAMETERS, lastInteractionAt: () => NOW - 7 * MIN, profileEnabled: () => false, profilePoints: () => '',
      audioReading: () => false, ambientText: () => '', visitor: () => true, realer: () => relaxed,
    };
    const claim = { id: 'c', kind: 'speech' as const, at: NOW, until: NOW + 1000, characterId: 'gene' };
    const prompt = innerLoopPrompt(sources, claim, true, { asleep: false, drowsy: false, night: true, quiet: true, restReminder: true }, null, false);
    assert.match(prompt, /本来该安静/u);
    assert.doesNotMatch(prompt, /前还和你互动过|还没有和你互动过/u, prompt);
  }
});
