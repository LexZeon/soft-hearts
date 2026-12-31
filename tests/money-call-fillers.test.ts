// The paid short sounds of a call ("嗯……", "诶？"): each is one paid request, so none is made that nobody wants (review c642-3, 5, 6, 7 and
// the old clips removed before the new ones exist; docs/claude/2026-12-25-audit-c642-643-money.md). Synthetic voice, memory files.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CallFillerStore, callFillerVoiceKey, type CallFillerFs } from '../electron/voice/voice-call/fillers';
import { VoiceCallHost } from '../electron/voice/voice-call/host';
import { CallControls } from '../src/voice/voice-call/call-controls';
import { CALL_FILLER_IDS } from '../shared/voice/voice-call';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG, type TtsConfig } from '../shared/voice/tts';
import type { SpeechSynthesizer } from '../electron/voice/speech-runtime';
import { until } from './helpers/until';

const bailian = (voice = 'Cherry'): TtsConfig => ({ ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'bailian', apiHost: 'https://dashscope.aliyuncs.com', model: 'qwen3-tts-flash', voice, apiKey: 'k' });

function memoryFs(): CallFillerFs & { files: Map<string, Buffer> } {
  const files = new Map<string, Buffer>(), norm = (p: string) => p.replace(/\\/g, '/');
  return { files,
    readFile: async file => { const data = files.get(norm(file)); if (!data) throw Error('ENOENT'); return data; },
    writeFile: async (file, data) => { files.set(norm(file), Buffer.from(data)); },
    mkdir: async () => undefined,
    readdir: async dir => [...new Set([...files.keys()].filter(key => key.startsWith(norm(dir) + '/')).map(key => key.slice(norm(dir).length + 1).split('/')[0]!))],
    rm: async target => { for (const key of [...files.keys()]) if (key.startsWith(norm(target) + '/')) files.delete(key); },
    exists: file => files.has(norm(file)),
  };
}
/** A paid voice whose first request waits for `open()`; `fail` refuses. */
function voice() {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const state = { calls: 0, held: false, fail: false, open: () => release() };
  const synthesize: SpeechSynthesizer = async (_config, _text, _signal, emit) => {
    state.calls++;
    if (state.held && state.calls === 1) await gate;
    if (state.fail) throw Error('refused');
    await emit({ type: 'audio', data: Buffer.alloc(4800).toString('base64'), format: 'pcm_s16le', sampleRate: 24000, channels: 1 });
    return { firstAudioMs: 1, audioBytes: 4800 };
  };
  return { state, synthesize };
}

async function call() {
  const paid = voice(), fs = memoryFs();
  const now = { on: false, muted: false, character: 'c1', config: bailian() };
  paid.state.held = true;
  const host = new VoiceCallHost({
    now: () => 0, timers: { set: () => 0, clear() {} },
    media: () => ({ voiceInput: now.on, voiceOwner: now.on ? 'pet' : null }), // no-pet-ok: the call host's name for the companion window
    turnOnVoice: () => { now.on = true; return true; }, turnOffVoice: () => { now.on = false; },
    windowShown: () => true, asleep: () => false,
    ttsConfig: () => now.config, muted: () => now.muted, characterId: () => now.character, mood: () => ({}),
    keepWarm() {}, broadcast() {}, journal() {}, directory: () => '/profile', synthesize: paid.synthesize, fs,
  });
  await host.set('pet', true); // no-pet-ok: the call host's name for the companion window
  return { host, paid: paid.state, now };
}

test('once nobody wants them, no further clip is paid for: hung up, volume 0, another voice, another character', async t => {
  const ends: [string, (w: Awaited<ReturnType<typeof call>>) => unknown][] = [
    ['hang up', w => w.host.set('pet', false)], // no-pet-ok: window kind
    ['volume 0', w => { w.now.muted = true; }],
    ['another voice', w => { w.now.config = bailian('Ethan'); }],
    ['another character', w => { w.now.character = 'c2'; }],
  ];
  for (const [name, end] of ends) await t.test(name, async () => {
    const w = await call();
    const preparing = w.host.prepare('pet', callFillerVoiceKey(w.now.config)); // no-pet-ok: window kind
    await until(() => w.paid.calls === 1, 'the first clip');
    await end(w);
    w.paid.open();
    await preparing;
    assert.equal(w.paid.calls, 1);
  });
  const w = await call();
  w.now.muted = true;
  w.paid.held = false;
  await w.host.prepare('pet', callFillerVoiceKey(w.now.config)); // no-pet-ok: window kind
  assert.equal(w.paid.calls, 0, 'muted: none at all');
});

test('clips asked for one character do not stand in for another asked at the same time', async () => {
  const paid = voice(), store = new CallFillerStore({ directory: () => '/profile', fs: memoryFs(), synthesize: paid.synthesize });
  paid.state.held = true;
  const config = bailian(), key = callFillerVoiceKey(config);
  const first = store.generate('character-a', config, key);
  await until(() => paid.state.calls === 1, 'the first clip');
  assert.equal(store.generate('character-a', config, key), first, 'the same folder is one run');
  const second = store.generate('character-b', config, key);
  paid.state.open();
  await Promise.all([first, second]);
  assert.equal(store.status('character-b', config).ready, true);
  assert.equal(paid.state.calls, CALL_FILLER_IDS.length * 2);
});

test('the clips of her last voice stay, whether the new one fails or gets all of hers', async () => {
  const paid = voice(), fs = memoryFs(), store = new CallFillerStore({ directory: () => '/profile', fs, synthesize: paid.synthesize });
  const old = bailian(), next = bailian('Ethan');
  await store.generate('c1', old, callFillerVoiceKey(old));
  paid.state.fail = true;
  await store.generate('c1', next, callFillerVoiceKey(next));
  assert.equal(store.status('c1', old).ready, true, 'the new voice failed: switching back costs nothing');
  paid.state.fail = false;
  await store.generate('c1', next, callFillerVoiceKey(next));
  assert.equal(store.status('c1', next).ready, true);
  assert.equal(fs.files.size, CALL_FILLER_IDS.length * 2, 'both sets (关掉不等于删掉, 2026-12-25)');
  assert.equal(store.status('c1', old).ready, true);
});

test('a call window at volume 0 asks for no paid clips and says nothing is billed; raised, it asks at her next pause; a later character is asked for too', async () => {
  const prepared: string[] = [], notices: string[] = [];
  const settings = { ...structuredClone(DEFAULT_SETTINGS.voice), enabled: true, volume: 0 };
  let listener: (view: unknown) => void = () => {}, ready = false;
  const view = (on: boolean) => ({ on, owner: on ? 'controls' : null, since: on ? 1 : null, ended: null, fillers: { provider: 'bailian', paid: true, ready, missing: ready ? 0 : 7, voiceKey: 'same-voice' } });
  const controls = new CallControls({ windowKind: 'controls', api: {
    getVoiceCall: async () => view(false), setVoiceCall: async () => view(false), onVoiceCall: (callback: (value: unknown) => void) => { listener = callback; return () => {}; },
    voiceCallFiller: async () => null, voiceCallFillerClips: async () => null, noteJournalFact: async () => undefined,
    prepareVoiceCallFillers: async (key: string) => { prepared.push(key); return { generated: 0, failed: 0 }; },
  } as never, audio: { sinkChanged() {}, duck() {} } as never, voice: () => settings, media: () => ({ setCall() {}, setEchoGuard() {} }) as never,
  replyBusy: () => false, notify: message => { notices.push(message); } });
  const settle = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve)); };
  await controls.init(null);
  listener(view(true)); await settle();
  assert.deepEqual([prepared.length, notices.length], [0, 0]);
  settings.volume = 0.8;
  await (controls as unknown as { pick(last: null): Promise<unknown> }).pick(null); await settle();
  assert.deepEqual([prepared.length, notices.length], [1, 1]);
  ready = true; listener(view(true)); await settle();
  ready = false; listener(view(true)); await settle(); // another character with the same voice: her folder is empty
  assert.equal(prepared.length, 2);
  listener(view(false)); await settle();
  listener(view(true)); await settle(); // the next call: what is still missing is asked for again
  assert.equal(prepared.length, 3);
  listener(view(false)); await settle(); // hung up: nothing of the call stays running
});

test('as many old sets as there is room for: it is said, and once the user clears them the same call makes the new ones', async () => {
  const prepared: string[] = [], notices: string[] = [];
  let listener: (view: unknown) => void = () => {}, full = true;
  const view = (on: boolean) => ({ on, owner: on ? 'controls' : null, since: on ? 1 : null, ended: null, fillers: { provider: 'bailian', paid: true, ready: false, missing: 7, voiceKey: 'new-voice', ...(full ? { full: true } : {}) } });
  const controls = new CallControls({ windowKind: 'controls', api: {
    getVoiceCall: async () => view(false), setVoiceCall: async () => view(false), onVoiceCall: (callback: (value: unknown) => void) => { listener = callback; return () => {}; },
    voiceCallFiller: async () => null, voiceCallFillerClips: async () => null, noteJournalFact: async () => undefined,
    prepareVoiceCallFillers: async (key: string) => { prepared.push(key); return { generated: 0, failed: 0 }; },
  } as never, audio: { sinkChanged() {}, duck() {} } as never, voice: () => ({ ...structuredClone(DEFAULT_SETTINGS.voice), enabled: true, volume: 0.8 }), media: () => ({ setCall() {}, setEchoGuard() {} }) as never,
  replyBusy: () => false, notify: message => { notices.push(message); } });
  const settle = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve)); };
  await controls.init(null);
  listener(view(true)); await settle();
  listener(view(true)); await settle();
  assert.deepEqual([prepared.length, notices.length], [0, 1], 'said once, nothing made');
  full = false; listener(view(true)); await settle(); // the button on the character page, during the call
  assert.equal(prepared.length, 1);
  listener(view(false)); await settle();
});
