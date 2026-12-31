// A reminder asked for in a call, through the real voice host, session, archive and the app's own wiring functions: noted when her archive takes the
// words, told in that very request, kept when the call breaks off (docs/claude/2026-12-25-behind-callremind.md). Fake CLI, made-up words.
// Reads as text (test-affected selects it): 'electron/wiring/initiative-moments-wiring.ts', 'electron/wiring/senses-voice-input-wiring.ts'.
import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import { MomentHost, ReminderStore, callNotTakenLine, type MomentHostPorts } from '../electron/initiative';
import { parseAlarmCancel } from '../shared/behaviors/alarms/prompt';
import { VISITOR_CANCEL_LINE } from '../shared/senses';
import { spokenTurn } from '../electron/wiring/said-words-wiring';
import { CALL_TEST, callWorld, until, type CallWorld } from './helpers/call-add-on-harness';
import { steadyClock } from './helpers/steady-clock';
import { wiringFunction, wiringSource } from './helpers/wiring-source';

steadyClock();

interface Wiring {
  spokenWordsTaken(id: string, said: string, visitor: boolean): void; spokenNotTaken(said: string, id?: string): string;
  momentsSpokenTurn(turn: unknown): string | null; momentsReplyDone(marks: readonly string[], owner: null, turn: unknown, listed: boolean): string | null;
}

async function inCall(run: (w: CallWorld, r: { store: ReminderStore; kept(): string[]; face: { visitor: boolean; groupVisitor: boolean }; prompts(): Promise<string[]> }) => Promise<void>) {
  const store = new ReminderStore(() => 'C:/nonexistent-callremind/w.json', async () => {});
  await store.load();
  const face = { visitor: false, groupVisitor: false };
  const moments = new MomentHost({ characterId: () => 'fixture-character', reminders: store, call: () => true } as Partial<MomentHostPorts> as MomentHostPorts);
  const env = { moments, faceCheck: null, voiceSpeakerFor: () => face.visitor ? 'visitor' : undefined, secretSignals: null, herAlarms: null, saidTurn: () => '', takeSaid: () => false, callNotTakenLine, parseAlarmCancel, VISITOR_CANCEL_LINE, ALARM_GREY_LINE: '' };
  const names = ['spokenWordsTaken', 'spokenNotTaken', 'momentsSpokenTurn', 'momentsReplyDone', 'momentsNotTold'];
  const code = ts.transpileModule(names.map(name => wiringFunction(name)).join('\n'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  const wired = new Function('__env', `with (__env) { ${code}\nreturn { ${names.join(', ')} }; }`)(env) as Wiring;
  await callWorld(async w => run(w, { store, face, kept: () => store.waiting('fixture-character').map(item => item.what),
    prompts: async () => (await w.claude.inputs()).filter(row => row.user !== undefined).map(row => row.prompt ?? '') }), {
    words: wired.spokenWordsTaken, speaker: () => face.groupVisitor ? 'visitor' : undefined,
    speechBeats: { begin: () => ({ sentence: () => '', input: push => push, end() {}, shown() {}, complete: () => ({ beats: [], performanceOnly: false, line: '', history: null }), cancel() {} }), enabled: () => false, record() {},
      agreements: reply => wired.momentsSpokenTurn(spokenTurn(reply, () => face.visitor, () => 'fixture-character')), notTaken: (said, reply) => wired.spokenNotTaken(said, reply?.id),
      marked: (marks, reply) => wired.momentsReplyDone(marks, null, reply, false) },
  });
}
async function answered(w: CallWorld, replies: number): Promise<void> {
  await until(() => w.starts().length === replies && w.completed.includes(w.starts()[replies - 1]!), 'reply ' + replies);
  w.voiced(w.starts()[replies - 1]!);
  await until(() => !!w.terminal(w.starts()[replies - 1]!), 'reply ' + replies + ' counted');
  await w.host.drain(); w.quiet();
}

test('asked for in a call: noted, in the request that answers it, and not said again on the next', CALL_TEST, () => inCall(async (w, r) => {
  await w.say('十分钟后提醒我喝水');
  await answered(w, 1);
  assert.deepEqual(r.kept(), ['喝水']);
  assert.match((await r.prompts())[0]!, /应用已经记下，[^）]*提醒用户「喝水」/u);
  await w.say('今天天气不错');
  await answered(w, 2);
  assert.doesNotMatch((await r.prompts())[1]!, /应用已经记下|那一轮没有答完/u);
  await w.say('喝水不用提醒了');
  await answered(w, 3);
  assert.deepEqual(r.kept(), []);
  assert.match((await r.prompts())[2]!, /取消了用户点名的「喝水」/u);
}));

test('said in two halves before she spoke: one reminder, noted once', CALL_TEST, () => inCall(async (w, r) => {
  await w.say('十分钟后提醒我');
  await until(async () => (await w.claude.users()).length === 1, 'first written');
  await w.say('喝水');
  await answered(w, 2);
  assert.deepEqual(r.kept(), ['喝水']);
  assert.match((await r.prompts()).at(-1)!, /应用已经记下，[^）]*提醒用户「喝水」/u);
}));

test('taken back before her voice starts: the one request left tells only that it is gone', CALL_TEST, () => inCall(async (w, r) => {
  await w.say('#wait:w 十分钟后提醒我喝水');
  await until(async () => (await w.claude.users()).length === 1, 'first written');
  assert.deepEqual(r.kept(), ['喝水']);
  await w.say('算了，不用了');
  await answered(w, 2);
  assert.deepEqual(r.kept(), []);
  const last = (await r.prompts())[1]!;
  assert.match(last, /收回刚才那条提醒，已经取消了/u);
  assert.doesNotMatch(last, /应用已经记下/u);
}));

test('hung up while she was still thinking: it stays noted', CALL_TEST, () => inCall(async (w, r) => {
  await w.say('#wait:w 十分钟后提醒我喝水');
  await until(async () => (await w.claude.users()).length === 1, 'first written');
  w.host.revoke('voice-off'); await w.host.drain();
  assert.deepEqual(r.kept(), ['喝水']);
  assert.ok(w.events.some(event => event.type === 'draft'), 'the words come back to the user as a draft');
}));

test('someone else\'s words: nothing is noted, and she is told', CALL_TEST, () => inCall(async (w, r) => {
  r.face.visitor = r.face.groupVisitor = true;
  await w.say('十分钟后提醒我喝水');
  await answered(w, 1);
  assert.deepEqual(r.kept(), []);
  assert.match((await r.prompts())[0]!, /被应用认成是别人说的[^）]*没有因为这句话记下提醒/u);
  assert.doesNotMatch((await r.prompts())[0]!, /应用已经记下/u);
}));

test('either the archive\'s speaker or the face check now is enough to note nothing', CALL_TEST, async () => {
  for (const who of ['visitor', 'groupVisitor'] as const) await inCall(async (w, r) => {
    r.face[who] = true;
    await w.say('十分钟后提醒我喝水');
    await answered(w, 1);
    assert.deepEqual(r.kept(), [], who);
    assert.match((await r.prompts())[0]!, /没有因为这句话记下提醒/u, who);
  });
});

test('the app hands these to the voice host', () => {
  const source = wiringSource();
  assert.match(source, /words: said => spokenWordsTaken\(id, said, !!options\?\.speaker\)/u);
  assert.match(source, /agreements: reply => momentsSpokenTurn\(spokenTurn\(reply, /u);
  assert.match(source, /notTaken: \(said, reply\) => spokenNotTaken\(said, reply\?\.id\)/u);
});
