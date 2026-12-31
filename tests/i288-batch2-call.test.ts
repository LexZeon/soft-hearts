// I-288 batch 2 (2A): in a call she speaks with her
// instrument voice too. Her replies go through the same window playback (tests/i288-batch2-voice-output.test.ts); this file covers what
// is call-only: her short sounds before a reply (made in the window, nothing cached or paid), the feeding cues, talking over her (her
// instrument voice can be made quieter like a cloud one), the call's reply pieces (free: never joined to save calls), and the filler key.
import test, { after, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG, type TtsConfig } from '../shared/voice/tts';
import { CALL_FILLER_TEXT } from '../shared/voice/voice-call';
import { CALL_DUCK_KNOBS } from '../shared/behaviors/call-duck/knobs';
import { CUE_TEXT } from '../shared/initiative/feed-cue';
import { CallControls } from '../src/voice/voice-call/call-controls';
import { CallFillerStore, callFillerVoiceKey } from '../electron/voice/voice-call/fillers';
import { CallStreamingSpeech } from '../electron/voice/voice-call/streaming-speech';
import { CompletedReplySpeech } from '../electron/voice/completed-reply-speech';
import { FeedCuePlayer } from '../src/initiative/feed-cue-player';
import { SharedAudioOutput } from '../src/voice/audio-output';
import { synthesizeInstrumentVoice, INSTRUMENT_SAMPLE_RATE } from '../src/voice/instrument';
import { pauseAudioWorld } from './helpers/feed-pause-audio';

const voice = { ...DEFAULT_SETTINGS.voice, enabled: true };
const instrumentConfig = (instrument: 'square' | 'hum' | 'ocarina' = 'ocarina', pitch = 0): TtsConfig => ({ ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'instrument',
  voicePlan: { wanted: 'instrument', used: 'instrument', gender: 'female', systemVoiceURI: '', fallback: null, instrument, instrumentPitch: pitch } } as unknown as TtsConfig);
const DUCKED = Math.pow(10, CALL_DUCK_KNOBS.duckDb / 20);

/** A window audio output that records what it was asked to play (rate, length) and how loud it is. */
function fakeAudio() {
  const played: { rate: number; frames: number; samples: Float32Array }[] = [], ducks: [number, number][] = [];
  const context = {
    currentTime: 0, baseLatency: 0, outputLatency: 0, destination: {},
    createBuffer(_channels: number, frames: number, rate: number) { const samples = new Float32Array(frames); played.push({ rate, frames, samples }); return { getChannelData: () => samples, duration: frames / rate }; },
    createGain() { return { gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {}, disconnect() {} }; },
    createBufferSource() { return { buffer: null, onended: null, connect() {}, disconnect() {}, start() {}, stop() {} }; },
  };
  return { played, ducks, audio: { acquire: async () => ({ context, release() {} }), duck: (target: number, ms: number) => ducks.push([target, ms]), sinkChanged() {} } };
}
const hangUps: (() => void)[] = [];
after(() => { for (const hangUp of hangUps) hangUp(); }); // a call left on keeps its timers (45 s)
async function callIn(fillers: unknown, instrument: (() => { instrument: 'square' | 'hum' | 'ocarina'; pitch: number } | null) | undefined) {
  const { played, ducks, audio } = fakeAudio();
  const asked: string[] = [];
  const api = new Proxy({}, { get: (_t, name) => (...args: unknown[]) => { asked.push(String(name));
    if (name === 'onVoiceCall') hangUps.push(() => (args[0] as (view: unknown) => void)({ on: false, owner: null, since: null, ended: null }));
    return name === 'getVoiceCall' ? Promise.resolve({ on: true, owner: 'controls', since: 1, ended: null, fillers }) : name === 'onVoiceCall' ? () => {} : Promise.resolve(null); } });
  const controls = new CallControls({ windowKind: 'controls', api: api as never, audio: audio as never, voice: () => voice, media: () => ({ setCall() {}, setEchoGuard() {} }),
    replyBusy: () => true, notify() {}, ...(instrument ? { instrumentVoice: instrument } : {}) });
  await controls.init(null);
  await new Promise(done => setTimeout(done, 5));
  return { controls, played, ducks, asked, player: (controls as unknown as { player: { provider: string; play(id: string): Promise<{ ended: Promise<void> } | null> } }).player };
}
const INSTRUMENT_FILLERS = { paid: false, ready: true, provider: 'instrument', voiceKey: 'i', missing: 0 };

test('her short sound before a reply is made in her instrument (and pitch), at its own rate; nothing is fetched or paid', async () => {
  const call = await callIn(INSTRUMENT_FILLERS, () => ({ instrument: 'hum', pitch: -3 }));
  assert.equal(call.player.provider, 'instrument');
  const started = await call.player.play('mm');
  assert.ok(started, 'it sounds');
  const expected = synthesizeInstrumentVoice(CALL_FILLER_TEXT.mm, { instrument: 'hum', pitchSemitones: -3, tone: null });
  assert.equal(call.played.length, 1);
  assert.deepEqual([call.played[0].rate, call.played[0].frames], [INSTRUMENT_SAMPLE_RATE, expected.pcm.length]);
  // 2026-12-14: her short sound is brought to her loudness before it plays (src/voice/loudness/), so the shape is hers and the size is not.
  const heard = call.played[0].samples, own = expected.pcm;
  let dot = 0, a2 = 0, b2 = 0;
  for (let i = 0; i < own.length; i++) { dot += heard[i] * own[i]; a2 += heard[i] * heard[i]; b2 += own[i] * own[i]; }
  assert.ok(dot / Math.sqrt(a2 * b2) > 0.99, 'the same instrument sound, only its size follows her loudness');
  assert.ok(!call.asked.includes('voiceCallFillerClips') && !call.asked.includes('prepareVoiceCallFillers'), 'no clips asked for, nothing made by the host');
  // No instrument port (a window that does not know her voice): silence, never another voice.
  const bare = await callIn(INSTRUMENT_FILLERS, undefined);
  assert.equal(await bare.player.play('mm'), null);
  assert.equal(bare.played.length, 0);
});

test('talking over her makes her instrument voice quieter like a cloud one (the system voice still cannot be)', async () => {
  const call = await callIn(INSTRUMENT_FILLERS, () => ({ instrument: 'square', pitch: 0 }));
  call.controls.heard({ type: 'barge-in' });
  assert.deepEqual(call.ducks, [[DUCKED, CALL_DUCK_KNOBS.downMs]]);
  const system = await callIn({ paid: false, ready: true, provider: 'system', voiceKey: 's', missing: 0 }, () => null);
  system.controls.heard({ type: 'barge-in' });
  assert.deepEqual(system.ducks, []);
});

test('the call\'s filler status: her instrument voice is free and ready; its key follows her instrument and pitch; paid keys are unchanged', () => {
  const store = new CallFillerStore({ directory: () => null, synthesize: async () => { throw new Error('no paid call in a test'); } } as never);
  const status = store.status('gene', instrumentConfig());
  assert.deepEqual([status.provider, status.paid, status.ready, status.missing], ['instrument', false, true, 0]);
  const key = callFillerVoiceKey(instrumentConfig('ocarina', 0));
  assert.notEqual(callFillerVoiceKey(instrumentConfig('hum', 0)), key, 'another instrument: the window makes them again');
  assert.notEqual(callFillerVoiceKey(instrumentConfig('ocarina', 2)), key, 'another pitch: the same');
  // A Drama 3 voice's key (and so its clip folder on disk) does not move because her plan now names an instrument.
  const fish = { ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'fish', fishVoiceId: 'g6two' } as TtsConfig;
  assert.equal(callFillerVoiceKey({ ...fish, voicePlan: { ...instrumentConfig().voicePlan!, used: 'fish', wanted: 'fish' } }), callFillerVoiceKey(fish));
});

test('a call reply in her instrument voice is free: one piece per sentence, never joined to save synthesis calls', async () => {
  const OWNER = 7, SCOPE = 'scope';
  const sentences = ['好。', '嗯。', '对。', '那我们现在就开始吧，好不好呀。'];
  const run = async (provider: string) => {
    const plan = new CompletedReplySpeech();
    const streaming = new CallStreamingSpeech({ plan, active: () => true, voice: () => ({ provider }), freeze() {}, started() {} });
    assert.equal(streaming.begin({ owner: 'controls', sender: OWNER, replyId: 'r1', scope: SCOPE, userText: '开始' }), true);
    for (const sentence of sentences) streaming.delta('r1', sentence);
    assert.equal(streaming.complete('r1'), true);
    const pieces: string[] = [];
    let index: number | undefined;
    for (;;) {
      if (!await plan.waitForPiece(OWNER, 'r1', SCOPE, index)) break;
      const lease = plan.next(OWNER, 'r1', SCOPE, index);
      if (!lease) break;
      pieces.push(lease.text); index = lease.index;
      plan.approvePresentation(OWNER, 'r1', SCOPE, lease, plan.fullPresentationText(OWNER, 'r1', SCOPE, lease)!);
    }
    return pieces;
  };
  assert.equal((await run('instrument')).length, sentences.length);
  assert.ok((await run('fish')).length < sentences.length, 'a paid voice still joins them');
});

test('feeding: her "啊" and "嗯" in her instrument voice start at once, made in the window (no clip fetched)', async (t: TestContext) => {
  const w = pauseAudioWorld(t);
  const fetched: string[] = [];
  const audio = new SharedAudioOutput({ createContext: w.createContext, now: w.now, timers: w.timers });
  const player = new FeedCuePlayer({ api: { async synthesizeFeedCue(kind: string) { fetched.push(kind); return null; } } as never,
    getTtsConfig: () => instrumentConfig('square', 1), getVoiceConfig: () => voice, audio, timers: w.timers, now: w.now });
  t.after(() => { player.dispose(); audio.dispose(); });
  assert.equal(player.ready('ah'), true);
  assert.equal(player.sharesEngine(), false, 'it does not use the system engine the reply may be holding');
  const started = await player.play('ah', 250);
  assert.ok(started);
  const expected = synthesizeInstrumentVoice(CUE_TEXT.ah, { instrument: 'square', pitchSemitones: 1, tone: null });
  const source = w.contexts[0].sources.at(-1)!;
  assert.ok(Math.abs(source.buffer!.duration - expected.pcm.length / INSTRUMENT_SAMPLE_RATE) < 1e-9, 'played at its own rate, whole');
  let ended = false; void started!.ended.then(() => { ended = true; });
  await w.advance(Math.ceil(expected.pcm.length / INSTRUMENT_SAMPLE_RATE * 1000) + 50);
  assert.equal(ended, true);
  player.prefetch();
  assert.deepEqual(fetched, [], 'nothing fetched from the host');
});
