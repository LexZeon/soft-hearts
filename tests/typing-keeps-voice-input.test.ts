// Voice input is the user's switch: a typed line stops what she reads and what is not finished of a spoken turn, never the switch
// (docs/claude/2026-12-27-voice-walk.md, 2). The real host and the real window code, joined as in the app.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { VoiceChatHost } from '../electron/voice/voice-chat-host';
import { voiceChatSlot } from '../electron/voice/voice-chat-slot';
import { MediaInput } from '../src/senses/MediaInput';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { chatWorld } from './helpers/chat-world';
import { until } from './helpers/until';

const settle = async () => { for (let i = 0; i < 8; i++) await new Promise<void>(resolve => setImmediate(resolve)); };

async function world(run: (w: { host: VoiceChatHost; media: MediaInput; runtime: { voiceInput: boolean; voiceOwner: 'controls' }; events: any[]; ended: unknown[]; stops: () => number; words: string[]; inCall: { on: boolean }; /** Whom the user talks with now. */ where: { scope: string }; hold(ms: number): Promise<void>; errors: string[]; /** Whose captures were told that talking began. */ starts: string[]; hears(next: () => Promise<string>): void }) => Promise<void>) {
  const g = globalThis as Record<string, any>, before = g.window, events: any[] = [], ended: unknown[] = [], words: string[] = [], errors: string[] = [], starts: string[] = [], inCall = { on: false }, where = { scope: 'scope' };
  const runtime = { voiceInput: true, voiceOwner: 'controls' as const }, pending = new Map(), never = new Promise<never>(() => {});
  let stops = 0, seen = true, recognize: () => Promise<string> = async () => '我说了一句话', media!: MediaInput;
  const host = new VoiceChatHost({ broadcast: (event: any) => { events.push(event); if (event.type === 'revoked') media?.receiveVoiceMove(event); }, memoryChanged() {}, windowVisible: () => seen, media: () => runtime,
    turnOffVoiceInput(_owner: string, ends: unknown) { ended.push(ends); runtime.voiceInput = false; }, speechScope: () => where.scope, settings: () => structuredClone(DEFAULT_SETTINGS), call: { on: () => inCall.on, moved() {} },
    companion: () => ({ beginVoiceGroup: async (_id: string, text: string) => { words.push(text); return { extend: async () => {}, beginLeg: () => never, finish: async () => {}, scope: {}, id: 't' }; } }),
    ambient: () => null, ...voiceChatSlot(() => pending as never, () => false), userTurn() {}, activityChanged() {}, cancelProactive() {}, claude: { stream: async () => ({ superseded: false, output: '' }) },
    languageProfile: () => null, chatDirectory: () => tmpdir(), tempDirectory: () => tmpdir(), transcribe: () => recognize(), stopReading() { stops++; }, prepareSpeech() {} } as never);
  g.window = { desktop: { openVoiceCapture: async () => host.open(77, 'controls'), noteJournalFact: async () => undefined,
    signalVoiceCapture: async (id: string, signal: unknown) => (signal === 'speech-start' && starts.push(id), signal) === 'cancel' ? (host.revoke('voice-off'), true) : host.capture?.binding.captureSessionId === id && (signal === 'endpoint' ? host.pipeline.endpoint(77, id) : signal === 'speech-start' ? host.pipeline.speechStarted(77, id) : true),
    submitVoicePcm: async (value: any) => host.pipeline.submit(77, value) } };
  media = new MediaInput({ windowKind: 'controls', pushToTalk: true, onTranscript() {}, onError: (message: string) => { errors.push(message); } });
  try {
    await media.applyRuntime({ ...runtime, screenSharing: false, cameraSharing: false, cameraOwner: null } as never); media.microphoneReady(true);
    await run({ host, media, runtime, events, ended, stops: () => stops, words, inCall, where, errors, hears: next => { recognize = next; },
      starts,
      hold: async ms => { media.holdToTalk(); for (let until = performance.now() + ms, pieces = 0; pieces < ms / 40 || performance.now() < until; pieces++) { /* a busy machine: no shorter clip for it */ media.pushVoicePcm(new Float32Array(1600).fill(0.2), 16_000); await new Promise(resolve => setTimeout(resolve, 20)); } } });
  } finally { seen = false; media.dispose(); host.dispose(); await settle(); g.window = before; }
}

test('a typed line: what she reads stops, voice input stays on, and T is heard as before', async () => {
  await world(async ({ host, media, runtime, ended, stops, words, hold, errors, events }) => {
    const first = host.capture!.binding.captureSessionId, before = stops();
    host.typed('message'); await settle();
    assert.equal(stops(), before + 1, 'her reading stops');
    assert.deepEqual(ended, []); assert.equal(runtime.voiceInput, true); assert.ok(media.canHoldToTalk);
    assert.notEqual(host.capture!.binding.captureSessionId, first, 'nothing of the old one goes on');
    await hold(400); media.releaseToTalk(); await until(() => words.length);
    assert.deepEqual(words, ['我说了一句话']); assert.deepEqual(errors, []); assert.ok(!events.some(event => event.type === 'fault'));
    for (let i = 0; i < 12; i++) host.typed('message');
    await settle(); await hold(400); media.releaseToTalk(); await until(() => events.filter(event => event.type === 'row').length > 1); assert.equal(runtime.voiceInput, true);
  });
});

test('sent while T is down: what is being said is not lost, it goes after the line', async () => {
  await world(async ({ host, media, words, hold, runtime, starts, events, errors }) => {
    await hold(400); host.typed('message'); await hold(100); media.releaseToTalk();
    await until(() => words.length); assert.deepEqual(words, ['我说了一句话']); assert.equal(runtime.voiceInput, true);
    await hold(400); media.releaseToTalk(); await until(() => events.filter(event => event.type === 'row').length > 1);
    assert.equal(starts.at(-1), host.capture!.binding.captureSessionId, 'and the next one is the new capture\'s from its first moment'); assert.deepEqual(errors, []);
  });
});

test('what is still being recognized as the line goes out is dropped, as before, and nothing fails for it', async () => {
  await world(async ({ host, media, words, hold, hears, runtime, errors }) => {
    let answer!: (text: string) => void; hears(() => new Promise(resolve => { answer = resolve; }));
    await hold(400); media.releaseToTalk(); await until(() => !!answer);
    host.typed('message'); answer('太晚了的一句'); await settle();
    assert.deepEqual(words, []); assert.deepEqual(errors, []); assert.equal(runtime.voiceInput, true);
  });
});

test('a call ends with a typed line, and what takes the microphone away still does', async () => {
  await world(async ({ host, inCall, ended, runtime }) => { inCall.on = true; host.typed('message'); assert.deepEqual(ended, ['message']); assert.equal(runtime.voiceInput, false); assert.equal(host.capture, undefined); });
  for (const reason of ['hide', 'scope-change', 'voice-off'] as const) await world(async ({ host, ended, runtime }) => { host.revoke(reason); assert.equal(ended.length, 1, reason); assert.equal(runtime.voiceInput, false); });
  // Already off, or hidden meanwhile: a typed line turns nothing on again.
  await world(async ({ host, runtime }) => { runtime.voiceInput = false; host.typed('message'); assert.equal(host.capture, undefined); assert.equal(runtime.voiceInput, false); });
});

test('the chat\'s own path: a typed line and the stop of its reply leave voice input on; the stop of a spoken reply does as before', async () => {
  const w = chatWorld({ hold: true }); Object.assign(w.voiceHost, { capture: {} });
  w.send('r1'); await until(() => w.tasks.length === 1);
  assert.deepEqual(w.revoked, [['typed', 'message']]);
  w.cancel(1, 'r1'); assert.deepEqual(w.revoked.at(-1), ['typed', 'stopped']); w.release(); await until(() => w.settled('r1'));
  const spoken = { controller: new AbortController(), owner: 1, kind: 'chat', voice: true }; w.pending.set('v1', spoken as never);
  w.cancel(1, 'v1'); assert.deepEqual(w.revoked.at(-1), ['stop-generation', false, 'stopped']); w.pending.delete('v1');
});

test('release T then type: the completed clip comes back as one draft, never as a new reply', async () => {
  await world(async ({ host, media, words, hold, hears, events }) => {
    let answer!: (text: string) => void; hears(() => new Promise(resolve => { answer = resolve; }));
    await hold(400); media.releaseToTalk(); await until(() => !!answer);
    host.typed('message'); answer('先说的整句'); await settle();
    assert.deepEqual(words, []);
    assert.deepEqual(events.filter(e => e.type === 'draft').map(e => e.text), ['先说的整句']);
  });
});

test('release T then type, and someone else is there the next moment: the clip said to the one before is not laid in the new one\'s box', async () => {
  await world(async ({ host, media, hold, hears, events, where }) => {
    let answer!: (text: string) => void; hears(() => new Promise(resolve => { answer = resolve; }));
    await hold(400); media.releaseToTalk(); await until(() => !!answer);
    const before = host.capture;
    host.typed('message'); where.scope = 'someone else'; await until(() => !!host.capture && host.capture !== before);
    answer('先说的整句'); await settle();
    assert.deepEqual(events.filter(e => e.type === 'draft'), []);
  });
});
