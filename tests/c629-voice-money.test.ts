// Review c629 findings 4, 5, 9 and 11 (docs/claude/2026-12-24-review-c629-voice-money.md): hanging up stops her whoever's the microphone
// was; quitting waits for every queued spending write but not for ever; a request stopped before it left is taken back, one that left (or
// nobody can say) stays; with the clock set back the windows hold the limit as the host does. Local servers only; no real key, no sound.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer as createTcp, type AddressInfo, type Server, type Socket } from 'node:net';
import { createServer as createHttp } from 'node:http';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import { fishBudgetExhausted } from '../shared/voice/fish-voice';
import { VoiceCallHost } from '../electron/voice/voice-call/host';
import { budgetedFishSynthesizer, FishBudget } from '../electron/voice/fish-voice-host';
import { synthesizeFishSpeech, validateTtsConfig } from '../electron/voice/tts';
import { flushSpending, wireVoiceCleanup } from '../electron/wiring/voice-cleanup-wiring';
import { drama3View } from '../electron/safety/agent-channel/tools/voice-spend';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { FishVoiceFallback } from '../src/voice/fish-voice-fallback';

test('hanging up a call on a microphone that was already on stops her and leaves the microphone on; other ends of it do not stop her', async () => {
  let voice = true;
  const done: string[] = [];
  const call = new VoiceCallHost({
    now: () => 0, timers: { set: () => 0, clear() {} }, media: () => ({ voiceInput: voice, voiceOwner: voice ? 'controls' : null }),
    turnOnVoice: () => { voice = true; return true; }, turnOffVoice: () => { voice = false; done.push('mic off'); }, stopHerVoice: () => { done.push('voice stopped'); },
    windowShown: () => true, asleep: () => false, ttsConfig: () => ({ ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'system' }),
    characterId: () => 'c1', mood: () => ({}), keepWarm() {}, broadcast() {}, journal() {}, directory: () => null, synthesize: async () => {},
  });
  await call.set('controls', true);
  await call.set('controls', false);
  assert.deepEqual(done, ['voice stopped']);
  assert.equal(voice, true, 'the microphone is as it was before the call');
  for (const reason of ['silence', 'asleep', 'hidden', 'mic'] as const) {
    done.length = 0;
    await call.set('controls', true);
    call.end(reason);
    assert.deepEqual(done, [], reason);
  }
});

const noFile = () => { throw Object.assign(new Error('no file'), { code: 'ENOENT' }); };
const turn = () => new Promise(resolve => setImmediate(resolve));

test('quitting waits for a refund queued behind the write on its way', async () => {
  const writes: { bytes: number; done: boolean; release(): void }[] = [];
  const budget = new FishBudget({
    directory: () => 'C:/not-written', now: () => new Date('2026-12-20T10:00:00'), read: noFile,
    write: (_file, data) => new Promise<void>(resolve => {
      const entry = { bytes: (JSON.parse(data) as { bytes: number }).bytes, done: false, release: () => { entry.done = true; resolve(); } };
      writes.push(entry);
    }),
  });
  const charge = budget.charge(1000, 0)!;
  await turn();
  let flushed = false;
  const flushing = budget.saveUnsaved().then(() => { flushed = true; });
  charge.refund();
  writes[0]!.release();
  await turn(); await turn();
  assert.equal(flushed, false, 'the refund is not on the disk yet');
  writes[1]!.release();
  await flushing;
  assert.deepEqual(writes.map(w => [w.bytes, w.done]), [[1000, true], [0, true]]);
});

test('a spending write that never ends does not hold the quit', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const budget = new FishBudget({ directory: () => 'C:/not-written', read: noFile, write: () => new Promise<void>(() => {}) });
  budget.charge(100, 0);
  wireVoiceCleanup({ fishBudget: budget } as never);
  let gone = false;
  const step = flushSpending().then(() => { gone = true; });
  await turn();
  assert.equal(gone, false, 'it is waited for');
  t.mock.timers.tick(5_000);
  await step;
  assert.equal(gone, true);
});

test('a failed spending write step still fails, so the quit list can count it for the reading-aloud unit', async () => {
  wireVoiceCleanup({ fishBudget: { saveUnsaved: () => Promise.reject(new Error('boom')) } } as never);
  await assert.rejects(flushSpending(), /boom/);
});

/** One sentence sent through the budget to a local address, stopped when `when` says so. */
async function stopped(url: string, when: Promise<unknown>) {
  const budget = new FishBudget({ directory: () => 'C:/not-written', now: () => new Date('2026-12-20T10:00:00'), read: noFile, write: async () => {} });
  const stop = new AbortController();
  const synth = budgetedFishSynthesizer(budget, (config, text, signal, emit, options) =>
    synthesizeFishSpeech(config, text, signal, emit, options, { fetch: ((_: unknown, init?: RequestInit) => fetch(url, init)) as typeof fetch }));
  const reading = synth(validateTtsConfig({ provider: 'fish', fishApiKey: 'not-a-key' }), '嗯，我在。', stop.signal, () => {})
    .then(() => null, (error: unknown) => (error as Error).name);
  await when;
  stop.abort();
  assert.equal(await reading, 'AbortError');
  const view = budget.view();
  budget.dispose();
  return view;
}

test('stopped while the connection is still being made: nothing left this computer, nothing is counted', async t => {
  const sockets: Socket[] = [];
  let connected!: () => void;
  const arrived = new Promise<void>(resolve => { connected = resolve; });
  const server: Server = createTcp(socket => { sockets.push(socket); socket.on('error', () => {}); setTimeout(connected, 100); }); // never answers the handshake
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { for (const socket of sockets) socket.destroy(); server.close(); });
  const view = await stopped(`https://127.0.0.1:${(server.address() as AddressInfo).port}/`, arrived);
  assert.deepEqual([view.bytes, view.spentMicroUsd], [0, 0]);
});

test('stopped after the request left, on a new connection and on a reused one: it stays counted', async t => {
  let got!: () => void, hang = true;
  const server = createHttp((request, response) => { request.resume(); request.on('end', () => { if (hang) got(); else response.end(); }); });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  for (const reused of [false, true]) {
    if (reused) { hang = false; await (await fetch(url)).arrayBuffer(); hang = true; }
    const view = await stopped(url, new Promise<void>(resolve => { got = resolve; }));
    assert.ok(view.bytes > 0 && view.spentMicroUsd > 0, reused ? 'reused connection' : 'new connection');
  }
});

test('a send nobody can watch (not the app\'s own fetch) stays counted when stopped', async () => {
  const budget = new FishBudget({ directory: () => 'C:/not-written', now: () => new Date('2026-12-20T10:00:00'), read: noFile, write: async () => {} });
  const stop = new AbortController();
  const reading = synthesizeFishSpeech(validateTtsConfig({ provider: 'fish', fishApiKey: 'not-a-key' }), '嗯。', stop.signal, () => {},
    { charge: bytes => budget.charge(bytes, 0) },
    { fetch: ((_: unknown, init?: RequestInit) => new Promise((_resolve, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason)))) as typeof fetch });
  setImmediate(() => setImmediate(() => stop.abort()));
  await assert.rejects(reading);
  assert.ok(budget.view().bytes > 0);
  budget.dispose();
});

test('with the clock set back, the window holds the limit as the host does; a past month is a new one', () => {
  const november = new Date('2026-11-05T10:00:00'), january = new Date('2027-01-05T10:00:00');
  const cached = { month: '2026-12', bytes: 180_000, spentMicroUsd: 9_000_000 };
  assert.equal(fishBudgetExhausted(cached, 9, november), true);
  assert.equal(fishBudgetExhausted(cached, 9, january), false);
  const fallback = new FishVoiceFallback(() => november);
  fallback.update(cached);
  assert.equal(fallback.speaking(validateTtsConfig({ provider: 'fish', fishApiKey: 'not-a-key', fishMonthlyCapUsd: 9 })).provider, 'instrument');
  assert.equal(drama3View(DEFAULT_SETTINGS, cached, november).spentUsd, 9, 'the channel tells the same spending');
  assert.equal(drama3View(DEFAULT_SETTINGS, cached, january).spentUsd, 0);
});
