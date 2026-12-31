/**
 * I-288 batch 1: the player's new door for ready-made sound (StreamingVoicePlayer.acceptSamples) and the numbers that follow the sound's own
 * sample rate: the loudness window is 40 ms at any rate (960 samples at the cloud voices' 24 kHz, as before), and her vowel reader is told the rate.
 * The cloud (base64, 24 kHz) path must come out exactly as it did.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { LEVEL_STEP_MS, StreamingVoicePlayer, type VoicePlaybackLevels } from '../src/voice/EmotionalVoice';
import { InstrumentTestVoice } from '../src/voice/instrument/test-play';
import { synthesizeInstrumentVoice } from '../src/voice/instrument/synthesize';
import { VoiceVowels } from '../src/voice/voice-vowels';
import { SpeechFaceSender } from '../src/voice/face-timeline';
import type { SpeechFaceCue } from '../shared/voice/speech-face-cue';
import { VOWEL_STRIDE } from '../shared/voice/speech-face-cue';

const flush = async () => { for (let index = 0; index < 18; index++) await Promise.resolve(); };

function device() {
  const buffers: { rate: number; frames: number; samples: Float32Array }[] = [];
  const levels: VoicePlaybackLevels[] = [], errors: string[] = [], speaking: boolean[] = [];
  const sources: { startAt: number; stops: number; buffer: { duration: number } | null; onended: (() => void) | null }[] = [];
  class Source {
    buffer: { duration: number } | null = null; onended: (() => void) | null = null; startAt = -1; stops = 0;
    connect() {} disconnect() {} start(at: number) { this.startAt = at; } stop() { this.stops++; }
    constructor() { sources.push(this); }
  }
  class Audio {
    state = 'running'; currentTime = 2; baseLatency = 0.01; outputLatency = 0.02; destination = {};
    createGain() { return { gain: { value: 1 }, connect() {}, disconnect() {} }; }
    createBuffer(channels: number, frames: number, rate: number) {
      assert.equal(channels, 1);
      const samples = new Float32Array(frames);
      buffers.push({ rate, frames, samples });
      return { duration: frames / rate, getChannelData: () => samples };
    }
    createBufferSource() { return new Source(); }
    async resume() {} async close() { this.state = 'closed'; }
  }
  const player = new StreamingVoicePlayer({
    onSpeaking: value => speaking.push(value), onError: message => errors.push(message), onLevels: value => levels.push(value),
    createContext: () => new Audio() as unknown as AudioContext, now: () => 100,
  });
  return { player, buffers, levels, errors, speaking, sources };
}

const int16 = (values: number[]) => Int16Array.from(values);
const base64Of = (samples: Int16Array) => Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength).toString('base64');
const floatOf = (samples: Int16Array) => Float32Array.from(samples, value => value / 32768);
const wave = (count: number, rate: number) => int16(Array.from({ length: count }, (_, i) => Math.round(9000 * Math.sin(2 * Math.PI * 330 * i / rate) * (0.4 + 0.6 * Math.abs(Math.sin(i / rate * 9))))));

test('the same sound through the base64 door and the Float32 door gives the same buffer and the same loudness track', async () => {
  const samples = wave(24000, 24000); // one second at the cloud rate
  const cloud = device(); await cloud.player.begin('a');
  await cloud.player.accept({ id: 'a', type: 'audio', data: base64Of(samples), format: 'pcm_s16le', sampleRate: 24000, channels: 1, firstAudioMs: 20 });
  await cloud.player.accept({ id: 'a', type: 'done', firstAudioMs: 20, audioBytes: samples.byteLength });
  const direct = device(); await direct.player.begin('a');
  await direct.player.acceptSamples('a', floatOf(samples), 24000, 0, 20);
  await direct.player.accept({ id: 'a', type: 'done', firstAudioMs: 20, audioBytes: samples.byteLength });
  assert.equal(cloud.buffers.length, 1); assert.equal(direct.buffers.length, 1);
  assert.equal(cloud.buffers[0].rate, 24000); assert.equal(direct.buffers[0].rate, 24000);
  assert.deepEqual([...direct.buffers[0].samples], [...cloud.buffers[0].samples]);
  assert.equal(cloud.levels.length, 1); assert.equal(direct.levels.length, 1);
  assert.deepEqual(direct.levels[0].levels, cloud.levels[0].levels, 'the same loudness track');
  assert.equal(cloud.levels[0].stepMs, 40); assert.equal(direct.levels[0].stepMs, 40);
  assert.equal(cloud.levels[0].levels.length, 25, 'one second: 25 windows of 960 samples, exactly as before');
  assert.equal(cloud.levels[0].sampleRate, 24000);
  assert.deepEqual([cloud.errors, direct.errors], [[], []]);
  cloud.player.dispose(); direct.player.dispose();
});

test('the loudness window is 40 ms at any sample rate', async () => {
  assert.equal(LEVEL_STEP_MS, 40);
  for (const rate of [22050, 24000, 32000, 44100, 48000]) {
    const env = device(); await env.player.begin('a');
    const seconds = 0.5, count = Math.round(rate * seconds), samples = floatOf(wave(count, rate));
    await env.player.acceptSamples('a', samples, rate);
    assert.equal(env.buffers[0].rate, rate);
    const level = env.levels[0];
    assert.equal(level.stepMs, 40, `${rate}`);
    assert.equal(level.sampleRate, rate);
    const window = rate * 40 / 1000;
    assert.equal(level.levels.length, Math.ceil(count / window), `${rate}: windows of ${window} samples`);
    // The first window's value is the RMS of exactly its first 40 ms.
    let sum = 0; for (let i = 0; i < window; i++) sum += samples[i] ** 2;
    assert.ok(Math.abs(level.levels[0] - Math.sqrt(sum / window)) < 1e-4, `${rate}: first window`);
    env.player.dispose();
  }
});

test('the Float32 door follows the same rules as the cloud door: wrong sound id ignored, after done refused, bad rate refused, a stop cancels what is queued', async () => {
  const env = device(); await env.player.begin('a');
  await env.player.acceptSamples('other', floatOf(wave(2400, 24000)), 24000);
  assert.equal(env.buffers.length, 0, 'another sound\'s id is ignored');
  await env.player.acceptSamples('a', new Float32Array(0), 24000);
  assert.equal(env.buffers.length, 0, 'an empty piece is nothing');
  await env.player.acceptSamples('a', floatOf(wave(2400, 24000)), 7);
  assert.match(env.errors.at(-1) ?? '', /格式不正确/u, 'a nonsense sample rate fails the sound safely');
  const late = device(); await late.player.begin('a');
  await late.player.acceptSamples('a', floatOf(wave(2400, 24000)), 24000);
  await late.player.accept({ id: 'a', type: 'done', firstAudioMs: 0, audioBytes: 4800 });
  await late.player.acceptSamples('a', floatOf(wave(2400, 24000)), 24000);
  assert.match(late.errors.at(-1) ?? '', /完成后又收到数据/u);
  const stopped = device(); await stopped.player.begin('a');
  await stopped.player.acceptSamples('a', floatOf(wave(2400, 24000)), 24000);
  const first = stopped.sources[0];
  stopped.player.stop();
  assert.equal(first.stops, 1, 'stopping stops what was scheduled');
  await stopped.player.acceptSamples('a', floatOf(wave(2400, 24000)), 24000);
  assert.equal(stopped.buffers.length, 1, 'nothing new plays after a stop');
  // A sound that never got a sample is no sound, as for the cloud door.
  const empty = device(); await empty.player.begin('a');
  await empty.player.accept({ id: 'a', type: 'done', firstAudioMs: 0, audioBytes: 0 });
  assert.match(empty.errors.at(-1) ?? '', /没有返回可播放音频/u);
});

test('the cloud door still refuses anything but 24 kHz mono PCM16 (the Float32 door is the way for other rates)', async () => {
  const env = device(); await env.player.begin('a');
  await env.player.accept({ id: 'a', type: 'audio', data: base64Of(wave(2400, 44100)), format: 'pcm_s16le', sampleRate: 44100 as never, channels: 1 });
  assert.match(env.errors.at(-1) ?? '', /24kHz/u);
  assert.equal(env.buffers.length, 0);
});

test('her vowel reader is told the sound\'s own sample rate: a second of 44.1 kHz sound is a second of vowel frames, not 1.84', () => {
  const speech = synthesizeInstrumentVoice('你回来啦今天过得', { instrument: 'hum' });
  const seconds = speech.pcm.length / speech.sampleRate;
  const framesSpan = (cues: SpeechFaceCue[]) => cues.reduce((sum, cue) => cue.kind === 'vowels' ? sum + cue.frames.length / VOWEL_STRIDE * cue.stepMs : sum, 0) / 1000;
  const read = (rate?: number) => {
    const vowels = new VoiceVowels(() => 0);
    const cues = [...vowels.chunk('hum|test', 'k#0', speech.pcm, 0, rate), ...vowels.end()];
    return framesSpan(cues);
  };
  const right = read(speech.sampleRate), assumed = read(undefined);
  assert.ok(Math.abs(right - seconds) / seconds < 0.08, `told the rate: ${right.toFixed(2)} s of frames for ${seconds.toFixed(2)} s of sound`);
  assert.ok(assumed > seconds * 1.5, `not told: it would read ${assumed.toFixed(2)} s, wrongly stretched`);
  // The face timeline's sender passes the chunk's rate on (VoiceOutput hands it the player's levels as they are).
  const cues: SpeechFaceCue[] = [];
  const sender = new SpeechFaceSender({ now: () => 0, emit: cue => cues.push(cue), timers: () => ({ set: () => 0, clear: () => {} }) as never });
  sender.chunk('hum|test', 'k#0', { aheadMs: 0, stepMs: 40, levels: [0.1], pcm: speech.pcm, sampleRate: speech.sampleRate });
  sender.end();
  const sent = framesSpan(cues);
  assert.ok(Math.abs(sent - seconds) / seconds < 0.08, `the sender passes the rate on: ${sent.toFixed(2)} s of frames for ${seconds.toFixed(2)} s`);
});

test('the test line plays through the one player: the mouth follows, face data comes with the preview key, a second line stops the first, stopping closes the mouth', async () => {
  const env = device();
  const spoken: boolean[] = [], faces: SpeechFaceCue[] = [], stopped: number[] = [], errors: string[] = [];
  let clock = 100;
  const audio = {
    acquire: async () => ({ context: new (class { state = 'running'; currentTime = 2; baseLatency = 0; outputLatency = 0; destination = {}; createGain() { return { gain: { value: 1 }, connect() {}, disconnect() {} }; }
      createBuffer(_c: number, frames: number, rate: number) { env.buffers.push({ rate, frames, samples: new Float32Array(frames) }); return { duration: frames / rate, getChannelData: () => env.buffers.at(-1)!.samples }; }
      createBufferSource() { const s = { buffer: null, onended: null, connect() {}, disconnect() {}, start() {}, stop() {} }; env.sources.push(s as never); return s; } })() as unknown as AudioContext, startMs: 0, release() {} }),
    wakeReadyAt: () => 0,
  };
  const voice = new InstrumentTestVoice({ audio: audio as never, setSpeaking: active => spoken.push(active), speechFace: cue => faces.push(cue), stopOthers: () => stopped.push(1), volume: () => 0.7, error: message => errors.push(message), now: () => clock, timers: { set: () => 0, clear: () => {} } as never });
  void voice.play('square', '你回来啦');
  for (let i = 0; i < 50 && env.buffers.length === 0; i++) await flush();
  assert.equal(env.buffers.length, 1, 'one piece of sound went to the device');
  assert.equal(env.buffers[0].rate, 44100, 'at the instrument voice\'s own rate');
  assert.deepEqual(stopped, [1], 'whatever she was reading was stopped first');
  clock += 10;
  void voice.play('ocarina', '你好');
  for (let i = 0; i < 50 && env.buffers.length < 2; i++) await flush();
  assert.equal(env.buffers.length, 2, 'the second line started');
  voice.stop();
  assert.equal(spoken.at(-1), false, 'the mouth is closed when it stops');
  assert.deepEqual(errors, []);
  assert.ok(faces.some(cue => cue.kind === 'levels') && faces.some(cue => cue.kind === 'vowels'), 'her mouth gets loudness and vowels');
  for (const cue of faces) if (cue.kind === 'levels' || cue.kind === 'vowels') assert.match(cue.key, /^preview:/u, 'a preview\'s key: no other window or accent reads it');
  for (const cue of faces) if (cue.kind === 'levels') assert.equal(cue.mouthOnly, true);
});
