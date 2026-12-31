// 2026-12-24: closing the microphone is not asking her to be quiet (docs/claude/2026-12-24-mic-off-keeps-her-voice.md). The switch,
// "关掉麦克风", leaving full screen, a device pulled out, a permission taken back, another recognizer, a hidden microphone window: what she
// is saying goes on. Hanging up, the stop button, a new line and a changed conversation stop her as before. And the microphone itself
// closes at once, never after her sentence. Real VoiceChatHost, VoiceCallHost, MediaInput and the wiring's own mediaChanged; a fake
// Claude; no microphone, no sound, no Electron.
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import { CompanionService } from '../electron/brain/companion';
import { VoiceChatHost } from '../electron/voice/voice-chat-host';
import { VoiceCallHost } from '../electron/voice/voice-call/host';
import { encodeWav, MediaInput } from '../src/senses/MediaInput';
import { cameraImagesRevoked, callGlancesRevoked } from '../electron/senses/media-runtime';
import { WIRING_PRELUDE, wiringFunction, wiringHandler } from './helpers/wiring-source';
import { until as waitUntil } from './helpers/until';

const until = (done: () => unknown): Promise<void> => waitUntil(done);

/** The voice host with a reply that is being written and never finishes by itself. */
async function world(run: (w: { host: VoiceChatHost; stops: unknown[]; cancelled: Array<{ micClosed?: boolean }>; turnedOff: unknown[]; signal: () => AbortSignal | null; sessionId: string }) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-mic-off-'));
  const service = new CompanionService(directory, () => {});
  await service.load();
  const settings = structuredClone(DEFAULT_SETTINGS);
  settings.provider.kind = 'claude'; settings.provider.model = 'haiku'; settings.voice.enabled = true;
  await service.context('fixture-character', settings.provider, '公开原创角色');
  const stops: unknown[] = [], cancelled: Array<{ micClosed?: boolean }> = [], turnedOff: unknown[] = [], pending = new Set<string>();
  let writing: AbortSignal | null = null;
  const host = new VoiceChatHost({
    broadcast: event => { if (event.type === 'cancelled') cancelled.push(event); }, memoryChanged() {}, windowVisible: () => true,
    media: () => ({ voiceInput: true, voiceOwner: 'controls' as const }), turnOffVoiceInput: owner => { turnedOff.push(owner); }, speechScope: () => 'scope', settings: () => settings,
    companion: () => ({ beginVoiceGroup: (...args: Parameters<CompanionService['beginVoiceGroup']>) => service.beginVoiceGroup(...args) }),
    ambient: () => null, reserveChat: id => { if (pending.size) return false; pending.add(id); return true; }, releaseChat: id => { pending.delete(id); },
    userTurn() {}, activityChanged() {}, cancelProactive() {},
    claude: { stream: (_task, signal, emit) => new Promise((_resolve, reject) => { writing = signal; emit('delta', '我在呢。'); signal.addEventListener('abort', () => reject(Error('stopped')), { once: true }); }) },
    languageProfile: () => null, chatDirectory: () => directory, tempDirectory: () => directory,
    transcribe: async () => '今天天气真好呀', stopReading: mode => { stops.push(mode); }, prepareSpeech() {},
  });
  try {
    const binding = host.open(77, 'controls');
    const samples = new Float32Array(16_000).map((_, i) => 0.3 * Math.sin(i / 4));
    host.pipeline.submit(77, { captureSessionId: binding.captureSessionId, captureSeq: 1, wav: encodeWav(samples) });
    host.pipeline.finishSpeaking(77, binding.captureSessionId);
    await until(() => writing !== null && !writing.aborted);
    stops.length = 0; // her earlier reading was stopped by the sentence itself, as ever
    await run({ host, stops, cancelled, turnedOff, signal: () => writing, sessionId: binding.captureSessionId });
  } finally { host.dispose(); await host.drain(); await service.flush(); await rm(directory, { recursive: true, force: true }); }
}

for (const reason of ['voice-off', 'hide'] as const) {
  test(`the microphone closing ('${reason}') never asks the reading window to stop, and the capture is gone at once`, async () => {
    await world(async w => {
      w.host.revoke(reason);
      // Nothing is awaited between the call and these: the microphone never waits for her sentence.
      assert.equal(w.host.capture, undefined, 'the capture is closed');
      assert.equal(w.signal()!.aborted, true);
      assert.equal(w.host.pipeline.submit(77, { captureSessionId: w.sessionId, captureSeq: 2, wav: new ArrayBuffer(64) }).state, 'rejected', 'no more sound is taken');
      assert.deepEqual(w.turnedOff, ['controls'], 'voice input is off');
      assert.deepEqual(w.stops, [], 'her voice is not stopped');
      assert.equal(w.cancelled.length, 1);
      assert.equal(w.cancelled[0].micClosed, true, 'the window is told only the microphone closed');
    });
  });
}

for (const reason of ['stop-generation', 'scope-change', 'teardown'] as const) {
  test(`'${reason}' still stops her voice, as before`, async () => {
    await world(async w => {
      w.host.revoke(reason);
      assert.ok(w.stops.length >= 1);
      assert.notEqual(w.cancelled[0].micClosed, true);
    });
  });
}

test('hanging up stops her; a call that ends because the microphone or anything else closed it does not', async () => {
  const done: string[] = [];
  let voice = false;
  const call = new VoiceCallHost({ now: () => 0, timers: { set: () => 0, clear() {} }, media: () => ({ voiceInput: voice, voiceOwner: voice ? 'controls' : null }),
    turnOnVoice: () => { voice = true; return true; }, turnOffVoice: () => { voice = false; done.push('mic off'); }, stopHerVoice: () => { done.push('voice stopped'); }, windowShown: () => true, asleep: () => false,
    ttsConfig: () => ({ ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'system' }), characterId: () => 'c1', mood: () => ({}), keepWarm() {}, broadcast() {}, journal() {}, directory: () => null, synthesize: async () => {} });
  await call.set('controls', true);
  await call.set('controls', false);
  await call.set('controls', true);
  assert.deepEqual(done, ['voice stopped', 'mic off'], 'hung up');
  for (const reason of ['silence', 'mic', 'hidden', 'asleep'] as const) {
    done.length = 0;
    await call.set('controls', true);
    call.end(reason);
    assert.deepEqual(done, ['mic off'], reason);
  }
  done.length = 0;
  await call.set('controls', true);
  voice = false; call.check(); // the user's own switch
  assert.deepEqual(done, [], 'the switch closed it: nothing of hers is touched');
});

/** electron/wiring/senses-look-wiring.ts's own mediaChanged, run from its text. */
function mediaChanged(next: Record<string, unknown>, revokeVoice: (reason: string) => void) {
  const code = ts.transpileModule(`${WIRING_PRELUDE}\n${wiringFunction('mediaChanged')}\nreturn mediaChanged;`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  const env: Record<string, unknown> = { media: { state: next, sharesCameraFrames: () => false }, broadcast() {}, revokeVoice, asrTask: null, cameraImagesRevoked, clearVisionContext() {}, sightOff() {},
    pending: new Map(), screenSnapshots: { state: { enabled: false }, setOptions() {} }, screenGlance: { setSharing() {} }, refreshVisionContext() {}, poseSensing: null, faceCheck: null,
    cameraGlance: { reset() {} }, cameraEye: { images() {} }, selfLook: { mediaChanged() {} }, localAsr: null, voiceRoute: { engine: 'local' }, publishVisionState() {}, publishSenses() {},
    voiceCall: { check() {} }, callGlancesRevoked, forgetCallFrames() {}, relayCameraHeld() {}, see: { smallScreens: { forget() {} } },
    speechRuntime: { busy: true }, voiceHost: { busy: true } }; // she is in the middle of a sentence
  return new Function(...Object.keys(env), code)(...Object.values(env)) as (previous: object) => void;
}

test('the switch going off closes the microphone in that very step, also while she is speaking', () => {
  for (const next of [{ voiceInput: false, voiceOwner: null }, { voiceInput: true, voiceOwner: 'pet' }]) { // no-pet-ok: the window's owner id
    const revoked: string[] = [];
    mediaChanged(next, reason => revoked.push(reason))({ voiceInput: true, voiceOwner: 'controls' });
    assert.deepEqual(revoked, ['voice-off'], 'synchronously, with nothing to wait for');
  }
});

test('the window stops taking sound the moment voice input is off, while she is speaking too', async () => {
  const signals: unknown[] = [], before = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = { desktop: { openVoiceCapture: async () => ({ captureSessionId: 'c1', epoch: 'e1' }),
    signalVoiceCapture: async (_id: string, signal: unknown) => { signals.push(signal); return true; }, submitVoicePcm: async () => { assert.fail('sound after off'); },
    onCameraSample: () => () => {}, noteJournalFact: async () => {} } };
  try {
    const input = new MediaInput({ windowKind: 'controls', onTranscript() {}, onError() {}, onStatus() {} });
    const state = { screenSharing: false, cameraSharing: false, voiceOwner: 'controls' as const, cameraOwner: null };
    await input.applyRuntime({ ...state, voiceInput: true });
    await until(() => input.captureId === 'c1');
    input.setSpeaking(true);
    const closing = input.applyRuntime({ ...state, voiceInput: false });
    assert.equal(input.captureId, null, 'closed before anything is awaited');
    assert.ok(signals.includes('cancel'));
    input.pushVoicePcm(new Float32Array(4096).fill(0.3), 16_000);
    await closing;
  } finally { (globalThis as { window?: unknown }).window = before; }
});

/** A piece of the wiring run from its text with the names it reads. */
function run<T>(body: string, env: Record<string, unknown>): T {
  const code = ts.transpileModule(`${WIRING_PRELUDE}\n${body}`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  return new Function(...Object.keys(env), code)(...Object.values(env)) as T;
}

test('the wiring\'s own microphone closings (the window\'s cancel, a reopened capture, other settings, a page gone) say only the listening ended', () => {
  const reasons: string[] = [];
  const env = { revokeVoice: (reason: string) => reasons.push(reason), voiceHost: { voiced: () => null, capture: { sender: 1, binding: { captureSessionId: 'c' } }, handover: { isLeft: () => false }, open: () => ({}) },
    voiceCurrent: () => true, media: { state: { voiceInput: true, voiceOwner: 'controls' } }, ownerFor: () => 'controls', pending: new Map(), asrTask: null, callWindowSignal: () => null, voiceCall: { on: false, hearing: () => false }, herWords: () => '' };
  run<(sender: number, id: string, signal: string) => void>(`return ${wiringHandler('signalVoiceCapture')};`, env)(1, 'c', 'cancel');
  run<(sender: number) => void>(`return ${wiringHandler('openVoiceCapture')};`, env)(1);
  run<() => void>(`${wiringFunction('syncVoiceScope')}\nreturn () => syncVoiceScope({});`, { ...env, voiceHost: { history: null, capture: {} }, voiceCurrent: () => false })();
  run<() => void>(`${wiringFunction('revokeWindowVoiceInput')}\nreturn () => revokeWindowVoiceInput(null, 'controls', 1);`, env)();
  assert.deepEqual(reasons, ['voice-off', 'voice-off', 'voice-off', 'voice-off']);
});

test('the app gives the call its way to stop her voice on hang-up: without it a hang-up would leave her talking', () => {
  // Reads as text: the port is optional, so the type check does not notice a missing one. What it does: tests/review-c634-calls.test.ts.
  assert.match(readFileSync('electron/wiring/voice-wiring.ts', 'utf8'), /stopHerVoice: \(\) => stopForHangUp\(\),/);
});
