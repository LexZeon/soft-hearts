// Three on the full-screen stage: what you do and say to the second one is the second one's (docs/claude/2026-12-26-codex-red-丙.md;
// the reds of Codex T-1983 and the 4-company chains). No app, real model, microphone or user data.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { setHandedLineGate, sayToStage, turnOwnerFor } from '../electron/brain/handed-line-gate';
import { ChimeIn } from '../electron/brain/stage-chat/chime-in';
import { ChimeTurns } from '../electron/brain/stage-chat/turns';
import { StageHearing } from '../electron/brain/stage-chat/hearing';
import { historyText } from '../electron/brain/stage-chat/facts';
import { longChatHistory } from '../electron/brain/long-chat/host';
import { diaryMaterial } from '../electron/memory/diary/diary-prompt';
import { MemoryStore } from '../electron/memory/memory';
import { StageTouchMood } from '../electron/mood/stage-touch';
import { UnboundSayAcks } from '../electron/unbound/say-ack';
import { UnboundTyping } from '../electron/unbound/typing';
import { hearClip } from '../electron/voice/voice-clip';
import { spokenToStage } from '../electron/voice/spoken-to-stage';
import { VoiceChatHost } from '../electron/voice/voice-chat-host';
import { encodeWav } from '../src/senses/MediaInput';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { BoxLine } from '../src/unbound/input-line';
import { sharingFacts } from '../shared/brain/perception-rule';
import { LONG_CHAT_KNOBS } from '../shared/behaviors/long-chat/knobs';
import { UNBOUND_REQUESTS } from '../shared/unbound/scene';
import { chatWorld, settle } from './helpers/chat-world';
import { stageWorld, flush } from './helpers/stage-world';

/** The box as the app has it, over fakes: what it is asked to say goes into `said`. */
function boxWorld(addressee: () => string | null, setAddressee: (id: string | null) => void = () => {}, state: () => 'unbound' | 'normal' = () => 'unbound') {
  const touched: unknown[] = [], said: { text: string; line?: number; to: string | null }[] = [], opened: unknown[] = [];
  const acks = new UnboundSayAcks({ now: Date.now, setTimer: (run, ms) => setTimeout(run, ms), clearTimer: handle => clearTimeout(handle as ReturnType<typeof setTimeout>), journal: () => {}, addressee });
  const typing = new UnboundTyping({ touch: value => { touched.push(value); return true; }, state, window: () => ({ x: 0, y: 0, width: 800, height: 600 }),
    askHead: async () => null, said: () => {}, clock: Date.now, acks, ackWaitMs: 5, addressee: { get: addressee, set: setAddressee },
    shortcut: { register: () => true, unregister: () => {} }, input: { open: (...args) => { opened.push(args); }, close: () => {}, destroy: () => {} },
    say: (text, tag) => { const to = addressee(); if (tag) acks.own(tag.line, to); said.push({ text, line: tag?.line, to }); return 'sent'; } });
  return { typing, acks, touched, said, opened };
}

test('holding the second one on stage is not a touch of the first: her own mood moves, the first one hears nothing', async t => {
  let to: string | null = null;
  const box = boxWorld(() => to), own: { id: string; report: unknown }[] = [];
  const w = stageWorld({ onTouch: (report, other) => box.typing.click(report as never, other), tapped: (id, report) => { own.push({ id, report }); } });
  t.after(() => { w.host.exit(); w.host.quit(); });
  await w.enter();
  const a = await w.bringOut('vrm-a');
  await w.call(UNBOUND_REQUESTS.touch, a, { part: 'shoulder', side: null, head: null, hold: true });
  await flush();
  assert.deepEqual(box.touched, [], 'the touch brain of the first one is told nothing');
  assert.deepEqual(own.map(row => [row.id, (row.report as { part: string }).part]), [['vrm-a', 'shoulder']]);
});

test('a touch of hers moves HER mood, and a run of pokes counts as one', () => {
  const lifts: { id: string; reason: string; delta: unknown }[] = [];
  let now = 1_000;
  const touch = new StageTouchMood({ event: () => {}, view: () => null, clock: () => now,
    lift: (lift, id) => { lifts.push({ id, reason: lift.reason, delta: lift.delta }); return true; } });
  for (let i = 0; i < 3; i++) { touch.tapped('vrm-a', { kind: 'click', part: 'shoulder', side: null }); now += 500; }
  assert.deepEqual(lifts.map(row => row.id), ['vrm-a', 'vrm-a'], 'the first click, and the third as a run of pokes: as the first one is poked');
  assert.equal(lifts[0]!.reason, '被点了一下');
  assert.equal(lifts.at(-1)!.reason, '被连着戳');
});

/** One clip as the voice host hears it, with `toStage` as the wiring gives it. */
async function heard(toStage: ReturnType<typeof spokenToStage>, text: string, meanwhile: () => void = () => {}, current: () => boolean = () => true) {
  const events: { type: string }[] = [];
  const capture = { owner: 'controls', sender: 1 } as never;
  const stage = toStage('controls'); // as the clip is sent to be recognized
  const result = await hearClip({ ports: { transcribe: async () => { meanwhile(); return text; } } as never, stage, current, left: () => undefined,
    event: event => { events.push(event as { type: string }); }, tone: () => {} }, capture, new ArrayBuffer(0), new AbortController().signal);
  return { result, events };
}

test('a sentence of voice input after clicking the second one is her turn; while the window only listens for the first one\'s name it is not', async t => {
  let to: string | null = 'vrm-a', forName = false, quiet = 0, replying = 2;
  const box = boxWorld(() => to, id => { to = id; });
  setHandedLineGate(Object.assign(box.acks, { speak: (text: string, who: string, back: () => void) => { void box.typing.spoken(text, who, back); } }));
  t.after(() => setHandedLineGate(null));
  const toStage = spokenToStage({ forName: () => forName, addressee: () => turnOwnerFor(undefined), quiet: () => { quiet++; }, replying: () => replying-- > 0, say: sayToStage, wait: async () => {} });
  const first = await heard(toStage, '下午去看海好吗？');
  await flush();
  assert.equal(first.result, '', 'the first one does not get the words as her own turn');
  assert.deepEqual(first.events, [{ type: 'held', taken: true }], 'the window: words, and someone has them');
  assert.deepEqual(box.said.map(row => [row.text, row.to]), [['下午去看海好吗？', 'vrm-a']]);
  assert.equal(turnOwnerFor(box.said[0]!.line), 'vrm-a');
  assert.equal(box.acks.voiced(box.said[0]!.line!), true);
  assert.equal(box.acks.voicedPending(), true);
  assert.equal(quiet, 1);
  box.acks.sent(box.said[0]!.line!);
  assert.equal(box.acks.voicedPending(), false);
  forName = true;
  assert.equal((await heard(toStage, '下午去看海好吗？')).result, '下午去看海好吗？');
  forName = false; to = null;
  assert.equal((await heard(toStage, '下午去看海好吗？')).result, '下午去看海好吗？', 'nobody else was clicked');
  assert.equal(box.said.length, 1);
});

test('a spoken line does not switch voice input off, neither as it goes out nor with the stop before it', async t => {
  const box = boxWorld(() => null);
  setHandedLineGate(box.acks);
  t.after(() => setHandedLineGate(null));
  const run = async (voiced: boolean) => {
    const w = chatWorld({ hold: true });
    w.voiceHost.capture = {} as never;
    const tag = box.acks.start(() => {}, undefined, voiced);
    w.send('before', '先说一句');
    w.revoked.length = 0;
    w.cancel(1, 'before');
    const stopped = w.revoked.length;
    w.release();
    await settle(() => !w.pending.size, 'the first reply ended');
    w.revoked.length = 0;
    w.chat(1, { id: 'line', messages: [{ role: 'user', content: '下午去看海好吗？' }], sentAt: 0, line: tag.line });
    await settle(() => w.settled('line'), 'line');
    return [stopped, w.revoked.length];
  };
  assert.deepEqual(await run(true), [0, 0]);
  assert.deepEqual(await run(false), [1, 1]);
});

test('asking the second one does not let the first one look and add a line of her own', async () => {
  const calls: string[] = [];
  const card = (id: string) => ({ id, name: id, language: 'zh-CN', systemPrompt: '', description: '', personality: 'P', scenario: '', examples: '' });
  const run = async (to: string | null) => {
    calls.length = 0;
    const w = chatWorld({ env: { characterCards: { getActive: () => card('c1'), getCard: card },
      senseRouter: { userTurn: () => { calls.push('judge'); return true; }, cancel: () => { calls.push('cancel'); }, firstChar() {}, hint: () => '', replyDone() {} } } });
    Object.assign(w.env.companion as object, { speechScopeOf: () => w.state.scope, ownerScope: (id: string) => ({ characterId: id, providerScope: 'claude' }), onStage: () => ['c2'] });
    (w.chat as unknown as (sender: number, value: unknown, to: () => string | null) => void)(1, { id: 'q', messages: [{ role: 'user', content: '你看见没有？' }], sentAt: 0 }, () => to);
    await settle(() => w.settled('q'), 'q');
    return [...calls];
  };
  assert.deepEqual(await run('c2'), ['cancel']);
  assert.deepEqual(await run(null), ['judge']);
});

test('somebody else who chimes in is told the camera and the screen are on, and nothing when they are off', async () => {
  assert.equal(sharingFacts({ screenSharing: false, cameraSharing: false }), '');
  assert.match(sharingFacts({ screenSharing: true, cameraSharing: false }), /屏幕共享开着/);
  const ids = ['gene', 'vrm-a', 'pmx-b'];
  const source = readFileSync(new URL('../electron/wiring/brain-stage-chat-wiring.ts', import.meta.url), 'utf8');
  const body = stripTypeScriptTypes(source).replace(/^import .*;$/gm, '').replace(/^export /gm, '');
  const media = { state: { screenSharing: false, cameraSharing: false, cameraImages: false } };
  const prompts: string[] = [];
  const noop = () => {};
  const needs = { media, store: { current: { provider: { kind: 'claude', model: 'fixture' } } }, characterCards: { getCard: (id: string) => ({ name: id }) },
    companion: { ownerScope: (characterId: string) => ({ characterId }), memory: { appendStageLine: async () => {}, chatWindowSource: () => [] }, mood: { chatContext: () => '', liveOf: () => null } }, appJournal: { record: noop } };
  const wire = runInNewContext(body + '\n;({wireStageChat, stageLine})', {
    ChimeIn, ChimeTurns, StageHearing, historyText, longChatHistory, LONG_CHAT: LONG_CHAT_KNOBS, sharingFacts,
    helpHere: () => ({ text: '【求助信息卡上的电话】' }), unboundStage: () => ({ ids: () => ids }), chatAvailability: { isAvailable: () => true }, gateEnabled: () => true, onChannelGatesChanged: noop, onUnboundModeChanged: noop,
    setStageAlarms: noop, setStageFollowUp: noop, wireTouched: noop, touchedOver: noop, withTouched: (_id: string, facts: unknown) => facts, saidForOwnWords: () => '', saidRevision: () => 0, voiceSpeakerFor: noop, faceCheck: null, userActivity: null, userTurnBegan: noop,
    compileCharacterPersona: (card: { name: string }) => card.name, personalizeLanguageContext: () => '', cardLanguageOf: () => 'zh',
    chimeDecisionWithClaude: async (prompt: string) => JSON.stringify({ speak: prompt.startsWith('vrm-a') }),
    chimeLineWithClaude: async (prompt: string) => { prompts.push(prompt); return '{"text":""}'; },
  });
  wire.wireStageChat(() => needs);
  for (const on of [false, true]) {
    media.state.cameraSharing = media.state.cameraImages = on;
    const at = Date.now(), scope = { characterId: 'gene', providerScope: 'claude' };
    wire.stageLine({ kind: 'begin', turnId: 'q' + on, scope, at });
    wire.stageLine({ kind: 'said', turnId: 'q' + on, scope, at: at + 1, user: { text: '摄像头开着吗？', at }, text: '你也说说看。' });
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.deepEqual(prompts.map(p => /【此刻的感知】摄像头开着/.test(p)), [false, true]);
  assert.ok(prompts.every(p => p.includes('【求助信息卡上的电话】')), 'and the numbers on the help card, each time (tests/right-number.test.ts)');
});

test('what was heard on stage says who said it to whom, in the diary material and in what she recalls', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'whose-'));
  const memory = new MemoryStore(dir);
  t.after(async () => { await memory.flush(); await rm(dir, { recursive: true, force: true }); });
  await memory.load();
  const scope = { characterId: 'pmx-b', providerScope: 'claude' }, at = Date.now();
  await memory.appendStageLine(scope, { id: 'heard-you', role: 'user', text: '明天陪我去医院好吗', at, to: { characterId: 'vrm-a', name: '小绿' } });
  await memory.appendStageLine(scope, { id: 'heard-her', role: 'assistant', text: '好呀，我陪你去医院', at: at + 1, by: { characterId: 'vrm-a', name: '小绿' } });
  await memory.appendStageLine(scope, { id: 'own-line', role: 'assistant', text: '路上小心', at: at + 2, by: { characterId: 'pmx-b', name: '我自己' } });
  const material = diaryMaterial(memory.conversationMessages(scope, at - 1, at + 1000));
  assert.match(material, /用户（对小绿说）：明天陪我去医院好吗/);
  assert.match(material, /小绿：好呀，我陪你去医院/);
  assert.doesNotMatch(material, /你：好呀/);
  assert.match(material, /你：路上小心/);
  const recalled = memory.retrieve(scope, '三人同框').map(row => row.excerpt).join('\n');
  assert.match(recalled, /用户（对小绿说）：明天陪我去医院好吗/);
});

/** A spoken sentence for the second one, on a stage that can be left. `given`: what came back to the small window's input box. */
function leavable() {
  const world = { to: 'vrm-a' as string | null, state: 'unbound' as 'unbound' | 'normal', gone: false, busy: 0, open: false };
  const box = boxWorld(() => world.to, id => { if (id !== 'vrm-a' || !world.gone) world.to = id; }, () => world.state);
  Object.assign((box.typing as unknown as { ports: { input: object } }).ports.input, { isOpen: () => world.open });
  setHandedLineGate(Object.assign(box.acks, { speak: (text: string, who: string, back: () => void) => { void box.typing.spoken(text, who, back); } }));
  const given: string[] = [];
  const speak = (toStage: Parameters<typeof heard>[0], text: string) => heard(toStage, text).then(one => ({ ...one, given: () => one.events.filter(event => event.type === 'draft') as unknown as { groupId: string; text: string; left?: true; unsent?: true }[] }));
  const toStage = spokenToStage({ forName: () => false, addressee: () => turnOwnerFor(undefined), quiet: () => {}, replying: () => world.busy > 0, say: sayToStage, wait: () => new Promise(resolve => setImmediate(resolve)) });
  const leave = () => { world.state = 'normal'; world.to = null; box.typing.modeChanged('normal'); };
  return { world, box, toStage, speak, leave, given };
}
const texts = (rows: readonly { text: string }[]) => rows.map(row => row.text);

test('leaving the full screen while her sentence waits: it comes back to the small window, not lost', async t => {
  t.after(() => setHandedLineGate(null));
  const w = leavable();
  w.world.busy = 1;
  const one = await w.speak(w.toStage, '好');
  w.leave();
  w.world.busy = 0;
  await flush();
  assert.deepEqual(texts(one.given()), ['好']);
  assert.equal(one.given()[0]!.unsent, true);
  assert.deepEqual(w.box.said, []);
});

test('the second one left the stage, or there is no stage part any more: the words come back, each under its own key', async t => {
  t.after(() => setHandedLineGate(null));
  const w = leavable();
  w.world.busy = 1; w.world.gone = true;
  const one = await w.speak(w.toStage, '好');
  w.world.to = null; w.world.busy = 0;
  await flush();
  assert.deepEqual(texts(one.given()), ['好']);
  assert.deepEqual(w.box.said, [], 'not sent to the first one in her place');
  w.world.gone = false; w.world.to = 'vrm-a'; w.world.busy = 1;
  const two = await w.speak(w.toStage, '好的走吧');
  setHandedLineGate(null); // the feature was switched off: nobody to hand it to
  w.world.busy = 0;
  await flush();
  assert.deepEqual(texts(two.given()), ['好的走吧']);
  assert.notEqual(two.given()[0]!.groupId, one.given()[0]!.groupId);
});

test('a spoken line that is out but not heard, or standing in her box, goes to the small window when the stage is left', async t => {
  t.after(() => setHandedLineGate(null));
  const dropped = leavable();
  const one = await dropped.speak(dropped.toStage, '去看海吧');
  await flush();
  dropped.leave();
  dropped.box.acks.ack({ line: dropped.box.said[0]!.line!, result: 'dropped', why: 'busy' });
  await settle(() => one.given().length === 1, 'back after the drop');
  const boxed = leavable();
  boxed.world.open = false;
  const two = await boxed.speak(boxed.toStage, '带上伞');
  await flush();
  boxed.box.acks.ack({ line: boxed.box.said[0]!.line!, result: 'dropped', why: 'busy' });
  await settle(() => boxed.box.opened.length === 1, 'shown in her box');
  assert.deepEqual(two.given(), []);
  boxed.box.typing.quit(); // the app goes to the tray or the full screen is switched off
  assert.deepEqual(texts(two.given()), ['带上伞']);
});

test('typed to the second one, she steps down before Enter: nothing goes to the first one until you press it again', async () => {
  let to: string | null = 'vrm-a';
  const box = boxWorld(() => to);
  box.typing.click({ head: null, part: 'torso', side: null });
  await flush();
  assert.equal(box.opened.length, 1);
  to = null; // she stepped down: the box is still open with the words in it
  const first = await box.typing.submit('只跟你说的话');
  assert.equal(first.ok, false);
  assert.ok(first.hint);
  assert.equal(box.said.length, 0);
  const again = box.opened.at(-1) as unknown[];
  assert.deepEqual(again[2], { text: '只跟你说的话', hint: first.hint, moved: true });
  assert.equal((await box.typing.submit('只跟你说的话')).ok, true);
  assert.deepEqual(box.said.map(row => [row.text, row.to]), [['只跟你说的话', null]]);
});

test('the box keeps the words and says whom they were written to and whom they go to now, whichever message arrives first', () => {
  for (const answeredFirst of [false, true]) {
    const line = new BoxLine();
    line.opened('', undefined, '小绿');
    const at = line.handed('只跟你说的话');
    if (answeredFirst) line.dropped(); // the host's answer, then the box opened again
    assert.equal(line.opened('只跟你说的话', { text: '只跟你说的话', hint: '', moved: true }, 'Gene'), '只跟你说的话');
    assert.equal(line.meantFor('Gene'), '小绿');
    assert.notEqual(line.opens, at);
  }
});

test('whom a sentence is for is settled when you finish speaking: leaving or clicking another before the words are back changes nothing', async t => {
  t.after(() => setHandedLineGate(null));
  const exit = leavable(), one = await heard(exit.toStage, '只跟你说的话', exit.leave);
  await flush();
  assert.equal(one.result, '', 'not the first one’s turn');
  assert.deepEqual(one.events.filter(event => event.type === 'draft').map(event => (event as unknown as { text: string }).text), ['只跟你说的话']);
  assert.deepEqual(exit.box.said, []);
  const clicked = leavable(), two = await heard(clicked.toStage, '还是跟你说', () => { clicked.world.to = null; });
  await flush();
  assert.equal(two.result, '');
  assert.deepEqual(clicked.box.said.map(row => [row.text, row.to]), [['还是跟你说', 'vrm-a']]);
});

test('switching voice off or hanging up before the words are back drops the sentence: nothing is sent and no draft comes back', async t => {
  t.after(() => setHandedLineGate(null));
  const w = leavable();
  let on = true;
  const one = await heard(w.toStage, '这句不要了', () => { on = false; }, () => on);
  await flush();
  assert.deepEqual(one.events.filter(event => event.type === 'draft'), []);
  assert.deepEqual(w.box.said, []);
});

test('the voice host asks as the clip is taken in, and hands that clip to the one named then, whoever is clicked when the words are back', async t => {
  let to: string | null = 'vrm-a';
  const said: [string, string | null][] = [];
  let done!: () => void;
  const recognized = new Promise<void>(resolve => { done = resolve; });
  const media = { voiceInput: true, voiceOwner: 'controls' as const };
  const host = new VoiceChatHost({ broadcast: () => {}, memoryChanged() {}, windowVisible: () => true, media: () => media, turnOffVoiceInput() {}, speechScope: () => 'scope',
    settings: () => structuredClone(DEFAULT_SETTINGS), companion: () => ({ beginVoiceGroup: async () => { throw Error('not the first one'); } }),
    ambient: () => null, reserveChat: () => true, releaseChat() {}, userTurn() {}, activityChanged() {}, cancelProactive() {},
    claude: { stream: async () => ({ superseded: false, output: '' }) }, languageProfile: () => null, chatDirectory: () => tmpdir(), tempDirectory: () => tmpdir(),
    transcribe: async () => { to = null; done(); return '只跟你说的话'; }, stopReading() {}, prepareSpeech() {},
    toStage: () => { const at = to; return at ? text => { said.push([text, at]); return true; } : null; },
  });
  t.after(async () => { host.dispose(); await host.drain(); });
  const binding = host.open(77, 'controls');
  host.pipeline.submit(77, { captureSessionId: binding.captureSessionId, captureSeq: 1, wav: encodeWav(new Float32Array(4096).fill(0.1)) });
  host.pipeline.finishSpeaking(77, binding.captureSessionId);
  await recognized;
  await flush();
  assert.deepEqual(said, [['只跟你说的话', 'vrm-a']]);
});
