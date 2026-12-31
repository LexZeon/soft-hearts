/**
 * I-304, what an independent attacker proved on 2026-12-22 (docs/claude/2026-12-22-i304-wait-for-answer.md): she does not talk over an answer that is on
 * its way (T held, the clip being recognised, a line being written in her box on the full screen), and not when the computer slept while she waited. The wiring is the real one (wireInitiativeMoments), with the real hosts. Made-up lines only.
 */
import { orUnheard } from '../electron/initiative/moments/by-ear/words';
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import ts from 'typescript';
import * as initiative from '../electron/initiative';
import { createInnerLoopHost } from '../electron/initiative/inner-loop/host';
import { ProactiveSpeechGate } from '../electron/initiative/proactive-speech-gate';
import { ANSWER_GAP_MS, UserAnswering } from '../electron/initiative/moments/user-answering';
import { JUST_WOKE_MS, type StageFollowUp } from '../electron/initiative/moments/wait-answer';
import { ChimeTurns } from '../electron/brain/stage-chat/turns';
import { ALARM_KNOBS } from '../shared/behaviors/alarms/knobs';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { innerLoopNightKey } from '../shared/initiative';
import { buildJournalEntry } from '../shared/memory/journal';
import { WIRING_PRELUDE, wiringFunction } from './helpers/wiring-source';
import { DUE, HERE, MIN, NOW, SEC, minuteOf, presence, rig, waiting } from './helpers/i304-rig';

/** The part's own exports, without the names the wiring's prelude declares itself. */
const hosts = Object.fromEntries(Object.entries(initiative).filter(([name]) => /^[A-Z]|^stillSounding$|^waitSwitchOn$/u.test(name)));
const flush = async () => { for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve)); };

// ---------------------------------------------------------------- the real wiring

interface Live { asrTask: unknown; readingInputSpeech: boolean; userInputUntil: number }
interface Wired { set(values: Partial<Live>): void; moments: { tick(): void }; waits: { shown(id: string): void; take(owner: null, id: string, seconds: unknown): boolean; userTurn(at: number, id?: string): void } }
/** electron/wiring/initiative-moments-wiring.ts wireInitiativeMoments as written, over the real hosts; what it reads from other parts is given here. */
function wired() {
  const w = { box: false, foreground: false, chat: false, asks: 0, now: NOW };
  mock.timers.enable({ apis: ['Date'], now: NOW });
  let made: Wired | null = null;
  const rows: { kind?: string; outcome?: string; why?: string }[] = [];
  const claims = () => (made!.moments as unknown as { claims(cue: unknown): { put(o: string): void } | null }).claims({ id: `cue${w.asks}`, kind: 'speech' });
  const env: Record<string, unknown> = { ...hosts, path, innerLoopNightKey, watchContinuity: null, watchTogether: null, unbound: null, poseUses: null, herFolder: null, orUnheard, wireByEar: () => {} /* I-317, off */, closeCutNotice: () => undefined, fullscreenMomentReading: () => null,
    userActivity: { presence: () => HERE, idleSeconds: () => 5 }, voiceCallOn: () => false, boxTypingNow: () => w.box, stageFollowUp: null,
    innerLoopHost: { loop: { asleep: () => false, quietNow: () => ({ quiet: false }) }, reminders: { used: () => true } } };
  const mood = { get: () => ({ characterId: 'gene', expressions: true, snapshot: { lastInteractionAt: NOW } }), moments: { recent: [] }, recentContacts: () => [{ kind: 'pat', at: 0 }], welcomeAttention: () => false,
    promiseAttention: () => { w.asks++; claims()?.put('inner'); return true; } };
  const needs = { touchBrain: { pokesAndPulls: () => [{ kind: 'click', words: '点了你两下（肩膀）', at: 0 }] }, store: { directory: null, current: { waitForAnswer: true, innerLoop: true } }, companion: { mood, conversationOf: () => 'c1' }, replySpeechBusy: () => false, speechPlaybackActivity: { busy: false },
    herOnScreen: () => true, pending: { values: () => (w.chat ? [{ kind: 'chat' }] : []).values() }, foregroundAsr: { get foregroundBusy() { return w.foreground; } }, appJournal: { record: (row: never) => { rows.push(row); } } };
  const code = ts.transpileModule(`${WIRING_PRELUDE}\nlet moments = null, herAlarms = null, alarmSwitch = null, waits = null, asrTask = null, readingInputSpeech = false, userInputUntil = 0; const wireSecretSignal = () => {}, bindEarlyMoments = () => {};
    const localMinute = wallMs => { const d = new Date(wallMs); return d.getHours() * 60 + d.getMinutes(); };\n${wiringFunction('wireInitiativeMoments')}\nwireInitiativeMoments(given);
    return { moments, waits, set: values => { if ('asrTask' in values) asrTask = values.asrTask; if ('readingInputSpeech' in values) readingInputSpeech = values.readingInputSpeech; if ('userInputUntil' in values) userInputUntil = values.userInputUntil; } };`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  made = new Function(...Object.keys(env), 'given', code)(...Object.values(env), needs) as Wired;
  const run = (ms: number) => { for (let left = ms; left > 0; left -= SEC) { w.now += SEC; mock.timers.setTime(w.now); made!.moments.tick(); } };
  made.waits.userTurn(NOW, 'r1'); made.waits.take(null, 'r1', 120); made.waits.shown('r1');
  return { w, run, wiring: made, rows: () => rows.filter(row => row.kind === 'wait-answer').map(row => `${row.outcome}${row.why ? `:${row.why}` : ''}`), end: () => mock.timers.reset() };
}

test('the wiring: while you are answering in any way (T held, recognised, her box, a chat input, a chat turn) she is not asked; nothing came of it, and she is asked once after', () => {
  const plain = wired();
  try { plain.run(DUE + 5 * SEC); assert.equal(plain.w.asks, 1, 'nobody answers'); assert.deepEqual(plain.rows(), ['set', 'asked']); } finally { plain.end(); }
  const ways: [string, (t: ReturnType<typeof wired>, on: boolean) => void][] = [
    ['T held', (t, on) => t.wiring.set({ readingInputSpeech: on })],
    ['being recognised', (t, on) => t.wiring.set({ asrTask: on ? {} : null })],
    ['waiting to be recognised', (t, on) => { t.w.foreground = on; }],
    ['her box on the full screen', (t, on) => { t.w.box = on; }],
    ['a chat input', (t, on) => t.wiring.set({ userInputUntil: on ? Infinity : 0 })],
    ['a chat turn', (t, on) => { t.w.chat = on; }],
  ];
  for (const [name, set] of ways) {
    const t = wired();
    try {
      t.run(MIN); set(t, true); t.run(2 * MIN);
      assert.equal(t.w.asks, 0, name);
      set(t, false); t.run(15 * SEC);
      assert.equal(t.w.asks, 1, `${name}: it came to nothing`);
    } finally { t.end(); }
    const s = wired();
    try { s.run(MIN); set(s, true); s.run(2 * MIN); set(s, false); s.wiring.waits.userTurn(s.w.now); s.run(10 * MIN); assert.equal(s.w.asks, 0, name); assert.deepEqual(s.rows(), ['set', 'cancelled:answered'], name); } finally { s.end(); }
  }
});

test('the wiring: what the user does to her meanwhile, pats and pokes, only for the desktop companion', () => {
  const w = wired(); w.end();
  const contacts = (w.wiring as unknown as { waits: { ports: { contacts(owner: string): { kind: string; words?: string }[] } } }).waits.ports.contacts;
  assert.deepEqual(contacts('gene').map(one => [one.kind, one.words]), [['pat', undefined], ['click', '点了你两下（肩膀）']]);
  assert.deepEqual(contacts('mumi'), []);
});

test('answering: the short gap between two of them counts, and what cannot be read counts', () => {
  let now = 1_000_000; const on = { typing: false, boxTyping: false, speaking: false, recognising: false };
  const a = new UserAnswering({ typing: () => on.typing, boxTyping: () => on.boxTyping, speaking: () => on.speaking, recognising: () => on.recognising }, () => now);
  assert.equal(a.now(), false);
  for (const key of Object.keys(on) as (keyof typeof on)[]) {
    on[key] = true; assert.equal(a.now(), true, key); on[key] = false;
    now += ANSWER_GAP_MS - 1; assert.equal(a.now(), true, 'on its way from one to the next'); now += 1; assert.equal(a.now(), false);
  }
  assert.equal(new UserAnswering({ typing: () => { throw Error('gone'); }, boxTyping: () => false, speaking: () => false, recognising: () => false }).now(), true);
});

// ---------------------------------------------------------------- the wait and the moments host

test('who talks without having touched a key for minutes is not "nobody there"', () => {
  const r = waiting({ answering: true, presence: presence('away', 'no') }); r.run(DUE + MIN);
  assert.deepEqual(r.words(), ['set'], 'still held'); assert.equal(r.asks.length, 0);
  r.waits.userTurn(r.state.now); r.run(MIN); assert.deepEqual(r.words(), ['set', 'cancelled:answered']);
  // Handed over already, held by a shut gate; then you begin to talk.
  const s = waiting({ visible: false }); s.run(DUE + 20 * SEC); s.state.visible = true; s.state.answering = true; s.state.presence = presence('away', 'no'); s.run(MIN);
  assert.equal(s.asks.length, 0); assert.deepEqual(s.words(), ['set']);
  s.state.presence = HERE; s.run(20 * SEC); assert.equal(s.asks.length, 0, 'a key pressed meanwhile does not let it through');
  s.state.answering = false; s.run(20 * SEC); assert.equal(s.asks.length, 1);
  // Answering all the way through her grace: over, and the row says why.
  const t = waiting({ answering: true }); t.run(DUE + (ALARM_KNOBS.wait.graceMinutes + 1) * MIN);
  assert.deepEqual(t.words(), ['set', 'expired:answering']); assert.equal(buildJournalEntry({ type: 'moment', characterId: 'gene', kind: 'wait-answer', outcome: 'expired', why: 'answering' } as never, 1)?.reason, '她认出的时刻：她说完在等你回');
});

test('you begin to answer while her line is being thought of: it is not wanted any more, and it ends without another call', () => {
  const r = waiting(); r.run(DUE + 3 * SEC);
  assert.equal(r.asks.length, 1); assert.equal(r.host.goesOn('cue1'), true); assert.equal(r.host.goesOn('another'), true, 'any other cue is not its business');
  r.state.answering = true; assert.equal(r.host.goesOn('cue1'), false); assert.equal(r.host.goesOn('another'), true);
  r.host.done('cue1', false); assert.deepEqual(r.words(), ['set', 'asked', 'quiet:answering']);
  r.state.answering = false; r.run(30 * MIN); assert.equal(r.asks.length, 1);
  // Ended meanwhile (a call, the switch, a new conversation): not wanted either, also once it is gone.
  for (const end of [(s: typeof r) => { s.state.call = true; }, (s: typeof r) => { s.state.on = false; }, (s: typeof r) => { s.state.conversations = { gene: 'c2' }; }]) {
    const s = waiting(); s.run(DUE + 3 * SEC); end(s); assert.equal(s.host.goesOn('cue1'), false); s.run(5 * SEC); assert.equal(s.host.goesOn('cue1'), false);
  }
});

test('the inner loop asks that about its own cue, and drops the line', async () => {
  const run = async (stays: boolean, text = '{"text":"还在挑吗？"}') => {
    let wanted = true; const asked: string[] = [], offers: string[] = []; let give!: (value: string) => void, ready!: () => void; const asking = new Promise<void>(resolve => { ready = resolve; });
    const clock = { now: 1_000_000 }, gate = new ProactiveSpeechGate(() => clock.now); gate.setScope('g');
    const inner = createInnerLoopHost({
      gate, clock: () => clock.now, setting: () => true, expressions: () => true, canExpress: () => true, current: () => true,
      characterId: () => 'gene', gateScope: () => 'g', parameters: () => DEFAULT_MOOD_PARAMETERS, fatiguePhase: () => 'awake',
      context: { localMinute: () => 15 * 60, persona: () => '你是 Gene。', language: () => '', mood: () => '平静。', lastInteractionAt: () => clock.now, profileEnabled: () => false, profilePoints: () => '', audioReading: () => false, ambientText: () => '' },
      moment: { current: () => ({ quietOk: false }), promptLine: () => '', waited: () => '事实', done() {}, goesOn: (id: string) => { asked.push(id); return wanted; } },
      random: () => 0, decide: () => { ready(); throw new Error('the small model is not asked'); }, askWaitLine: (prompt: string) => { assert.ok(prompt.includes('事实')); return new Promise(resolve => { give = resolve as never; ready(); }); }, realize() {}, releaseSpeech() {}, offer: (message: { text: string }) => { offers.push(message.text); }, cancelOffer() {}, surface: () => null,
      presentationIdentity: () => 'id', archive: async () => {}, developerMode: () => false, diagnosticsFile: () => null, diagnosticsChanged() {},
    } as never);
    const cue = (id: string) => ({ id, kind: 'speech' as const, at: clock.now, until: clock.now + 3_000 });
    assert.equal(inner.loop.offerOpportunity(cue('mine') as never, 'moment'), true);
    await asking; wanted = stays; give(text); await flush();
    inner.loop.dispose(); gate.dispose();
    return { asked: [...new Set(asked)], offers };
  };
  assert.deepEqual(await run(true), { asked: ['mine'], offers: ['还在挑吗？'] });
  assert.deepEqual((await run(false)).offers, []);
  assert.deepEqual((await run(true, '{"text":""}')).offers, [], 'she says nothing'); assert.deepEqual((await run(true, '还在吗')).offers, [], 'not one line');
  const long = '那把蓝的和那把灰的我又各想了一遍，你挑哪一把都好看，挑好了告诉我一声就行。';
  assert.deepEqual((await run(true, JSON.stringify({ text: long }))).offers, [long], 'said whole, longer than the loop\'s own lines');
});

test('the inner loop\'s wiring hands the question on', () => {
  const source = wiringFunction('wireInitiativeInnerLoop'), line = /goesOn: claimId => ([^,]+),/u.exec(source)?.[1] ?? '';
  const ask = new Function('moments', 'claimId', `return ${line};`) as (moments: unknown, id: string) => boolean;
  assert.equal(ask({ goesOn: (id: string) => id !== 'x' }, 'x'), false); assert.equal(ask({ goesOn: () => true }, 'x'), true); assert.equal(ask(null, 'x'), true);
});

test('someone else on stage: not asked while you are answering; her written line waits until you are done, and does not come once you said it', async () => {
  const r = rig(); r.heard(r.ask(120, 'mumi')); r.state.answering = true; r.run(DUE + MIN); await flush();
  assert.equal(r.stage.length, 0);
  r.state.answering = false; r.run(3 * SEC); await flush();
  assert.equal(r.stage.length, 1); assert.equal(r.stage[0]!.clear(), true); r.state.answering = true; assert.equal(r.stage[0]!.clear(), false);
  const speak = async (after: 'nothing' | 'words') => {
    let clear = false, now = 0; const shown: string[] = [], controller = new AbortController();
    const turns = new ChimeTurns({ chatModel: () => '', character: () => ({ persona: '【角色】' }), mood: () => '', history: () => '', available: () => true, decide: async () => '', line: async () => '{"text":"还在挑吗？"}', free: () => true, onStage: () => true,
      show: (_id: string, _line: string, text: string) => { shown.push(text); return true; }, speaking: () => false, release: () => undefined, archive: async () => undefined, clock: () => now,
      sleep: async (ms: number) => { now += ms; if (now > 5_000) { if (after === 'words') controller.abort('user'); else clear = true; } else assert.deepEqual(shown, [], 'not over your words'); } } as never);
    const outcome: StageFollowUp = await turns.speak('mumi', { self: 'mumi', selfName: 'Mumi', present: [{ id: 'mumi', name: 'Mumi' }], recent: [], streak: 1, sinceUserMs: 3 * MIN, userBusy: null, userAway: null }, controller.signal, () => clear);
    return { outcome, shown };
  };
  assert.deepEqual(await speak('nothing'), { outcome: 'said', shown: ['还在挑吗？'] });
  assert.deepEqual(await speak('words'), { outcome: 'dropped', shown: [] });
});

test('the stage wiring passes that on', () => {
  const source = wiringFunction('wireStageChat'), call = /setStageFollowUp\((async [\s\S]*?'not-shown')\);/u.exec(source)?.[1] ?? '';
  const got: unknown[] = [], clear = () => true, signal = new AbortController().signal;
  const js = ts.transpileModule(`return (${call});`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  const follow = new Function('chimeIn', 'stageIds', 'turns', js)({ facts: () => ({}) }, () => ['mumi'], { speak: (...args: unknown[]) => { got.push(...args); return 'said'; } }) as (...args: unknown[]) => unknown;
  void follow('mumi', '事实', signal, clear);
  assert.deepEqual(got, ['mumi', { waited: '事实' }, signal, clear]);
});

// ---------------------------------------------------------------- the computer slept

test('the computer slept while she waited: as if nobody was there, however soon after her time it woke, and just before it too; told with your next message', () => {
  const cases: [number, number, number][] = [ // the wait, awake before the sleep, asleep (minutes)
    [300, 1, 6], [1800, 1, 30], [300, 1, 4], [300, 1, 3.5], [300, 1, 300]];
  for (const [seconds, awake, asleep] of cases) for (const owner of [null, 'mumi']) {
    const r = rig(); r.heard(r.ask(seconds, owner)); r.run(awake * MIN); r.state.now += asleep * MIN; r.run(MIN);
    assert.equal(r.asks.length + r.stage.length, 0, `${seconds} s, slept ${asleep} min`);
    assert.deepEqual(r.words(), ['set', 'skipped:away'], `${seconds} s, slept ${asleep} min`);
    r.run(30 * MIN); assert.equal(r.asks.length, 0);
    r.waits.userTurn(r.state.now); assert.match(r.waits.chatTurn(owner, r.state.now), /那时用户不在电脑前/u);
  }
});

test('slept in the middle and awake long before her time: she is told at her time; a wait begun after the waking is an ordinary one', () => {
  const r = waiting({}, 600); r.run(MIN); r.state.now += 3 * MIN; r.run(5 * MIN); assert.equal(r.asks.length, 0); r.run(MIN + 5 * SEC);
  assert.equal(r.asks.length, 1); assert.deepEqual(r.words(), ['set', 'asked']);
  const s = rig(); s.run(5 * SEC); s.state.now += 60 * MIN; s.run(2 * SEC); s.heard(s.ask(30)); s.run(35 * SEC);
  assert.ok(35 * SEC < JUST_WOKE_MS); assert.equal(s.asks.length, 1);
  // A shut gate held it (her window hidden) and then the computer slept: nobody was there either.
  const t = waiting({ visible: false }); t.run(DUE + 20 * SEC); t.state.now += MIN; t.state.visible = true; t.run(30 * SEC);
  assert.equal(t.asks.length, 0); assert.deepEqual(t.words(), ['set', 'skipped:away']);
});

test('a clock set back does not switch the gap off, and does not stretch it past itself', () => {
  let now = 10_000_000, typing = true;
  const a = new UserAnswering({ typing: () => typing, boxTyping: () => false, speaking: () => false, recognising: () => false }, () => now);
  assert.equal(a.now(), true); typing = false;
  now -= 3_600_000; assert.equal(a.now(), true, 'just answered: still on its way');
  now += ANSWER_GAP_MS; assert.equal(a.now(), false, 'an hour back is not an hour of silence');
});
