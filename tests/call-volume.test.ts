import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { CALL_DUCK_KNOBS } from '../shared/behaviors/call-duck/knobs';
import { VOICE_CALL_KNOBS } from '../shared/behaviors/voice-call/knobs';
import { VOICE_LOUDNESS_KNOBS } from '../shared/behaviors/voice-loudness/knobs';
import { OutputBus } from '../src/voice/output-bus';
import { dbToGain } from '../src/voice/voice-call/call-duck';
import { CallControls } from '../src/voice/voice-call/call-controls';
import { LoudnessFollower } from '../src/voice/loudness/follower';
import { integratedLufs, samplePeak, toDb } from '../src/voice/loudness/k-weighting';
import { limit, limiterCurve, createLimiter } from '../src/voice/loudness/limiter';
import { captureLine } from '../src/senses/capture-line';
import { StreamingVoicePlayer, type VoicePlaybackEvent } from '../src/voice/EmotionalVoice';
import { chunk, mic } from './helpers/call-mic';
import { t } from '../shared/foundation/ui-language';

/*
 * 2026-12-14, three things the user met in a voice call with her cloud voice (docs/claude/2026-12-14-call-volume.md):
 * 1. "打断结束了还是声音小的": the duck's level must come back to 1 whatever order the events come in;
 * 2. "没说满电脑能放的声音，即使调到满了": at 100% her voice plays at a full-scale target, never clipping;
 * 3. "现在说话显示声音低？": the quiet line only when the user is quiet.
 * The Web Audio semantics were measured in Electron's Chromium (scripts/dev/audio-probe/); the fakes below model the rules an engine may apply.
 */

// ---------------------------------------------------------------- a faithful AudioParam

/**
 * The automation rules of the spec as an engine may apply them (older Chromium, Safari): `cancelScheduledValues(t)` drops only events that
 * START at or after t (a curve already running stays); an event that overlaps a running curve throws NotSupportedError; setting `.value`
 * is a setValueAtTime(currentTime) and throws the same way. The value at a time is read off the event list.
 */
class SpecParam {
  private events: { kind: 'value' | 'curve'; at: number; seconds: number; values: number[] }[] = [];
  private base = 1;
  constructor(private readonly clock: { currentTime: number }) {}
  private overlaps(at: number, seconds: number): boolean { return this.events.some(e => e.kind === 'curve' && at < e.at + e.seconds && at + seconds > e.at); }
  cancelScheduledValues(t: number): void { this.events = this.events.filter(e => e.at < t); }
  setValueAtTime(v: number, at: number): void {
    if (this.overlaps(at, 0)) throw Object.assign(new Error('overlaps a curve'), { name: 'NotSupportedError' });
    this.events.push({ kind: 'value', at, seconds: 0, values: [v] });
  }
  setValueCurveAtTime(values: Float32Array, at: number, seconds: number): void {
    if (this.overlaps(at, seconds)) throw Object.assign(new Error('overlaps a curve'), { name: 'NotSupportedError' });
    this.events.push({ kind: 'curve', at, seconds, values: [...values] });
  }
  set value(v: number) { this.setValueAtTime(v, this.clock.currentTime); }
  get value(): number {
    const now = this.clock.currentTime;
    let current = this.base;
    for (const e of [...this.events].sort((a, b) => a.at - b.at)) {
      if (e.at > now) break;
      if (e.kind === 'value') current = e.values[0];
      else if (now >= e.at + e.seconds) current = e.values.at(-1)!;
      else { const x = (now - e.at) / e.seconds * (e.values.length - 1), i = Math.floor(x); current = e.values[i] + ((e.values[i + 1] ?? e.values[i]) - e.values[i]) * (x - i); }
    }
    return current;
  }
}

function busWorld() {
  const clock = { currentTime: 10, state: 'running' as string };
  const param = new SpecParam(clock);
  const due: { id: number; at: number; fn: () => void }[] = []; let id = 0, wall = 0;
  const timers = { set: (fn: () => void, ms: number) => { due.push({ id: ++id, at: wall + ms, fn }); return id; }, clear: (h: unknown) => { const i = due.findIndex(d => d.id === h); if (i >= 0) due.splice(i, 1); } };
  const context = { get currentTime() { return clock.currentTime; }, get state() { return clock.state; }, destination: {}, createGain: () => ({ gain: param, connect() {}, disconnect() {} }) } as unknown as AudioContext;
  const bus = new OutputBus(timers);
  bus.input(context);
  const advance = (ms: number) => { wall += ms; clock.currentTime += ms / 1000; for (;;) { due.sort((a, b) => a.at - b.at); const next = due[0]; if (!next || next.at > wall) break; due.shift(); next.fn(); } };
  return { bus, param, advance, clock };
}

test('output bus: a duck then a release lands at 1 whatever the order, also mid-ramp, with an engine that keeps a running curve', () => {
  const orders: [string, [number, number][]][] = [
    ['down, settled, up', [[0.25, 180], [1, 450]]],
    ['up while still going down', [[0.25, 180], [1, 450]]],
    ['down, up mid-up, down again, up', [[0.25, 180], [1, 450], [0.25, 180], [1, 450]]],
    ['the same duck twice, then up', [[0.25, 180], [0.25, 180], [1, 450]]],
  ];
  const gaps = [[1000], [60], [100, 120, 90], [300, 400]];
  orders.forEach(([name, steps], k) => {
    const w = busWorld();
    steps.forEach(([level, ms], i) => { w.bus.set(level, ms); if (i < steps.length - 1) w.advance(gaps[k][i] ?? 100); });
    w.advance(3000);
    assert.ok(Math.abs(w.param.value - 1) < 0.02, `${name}: the node is at ${w.param.value}, not 1`);
    assert.equal(w.bus.target, 1);
  });
});

test('output bus: when the engine refuses the automation, the node is still put back (the old fallback threw out of set() and left the level)', () => {
  const w = busWorld();
  w.bus.set(0.25, 180); w.advance(60);        // a curve is running
  assert.doesNotThrow(() => w.bus.set(1, 450)); // the engine keeps it and refuses the new one; the old code then threw on `.value =`
  w.advance(1500);
  assert.ok(Math.abs(w.param.value - 1) < 0.02, `back at 1 (${w.param.value})`);
});

test('output bus: a node that keeps another value than the bus meant is found after the ramp and put back (counted)', () => {
  const w = busWorld();
  w.bus.set(0.25, 180); w.advance(1000);
  w.bus.set(1, 450);
  // something else (a stale automation on the node) holds it at the ducked level once the bus has moved on
  (w.param as unknown as { events: unknown[] }).events = [{ kind: 'value', at: w.clock.currentTime, seconds: 0, values: [0.25] }];
  w.advance(1000);
  assert.ok(Math.abs(w.param.value - 1) < 0.02, `healed (${w.param.value})`);
  assert.equal(w.bus.healed, 1);
});

test('output bus: a suspended clock is not a stuck level (no false repair while the context is not running)', () => {
  const w = busWorld();
  w.bus.set(0.25, 180); w.clock.state = 'suspended'; w.advance(1000);
  assert.equal(w.bus.healed, 0);
});

// ---------------------------------------------------------------- 1. the call: her next turn is never ducked

test('call: the user\'s sentence reaching the window as a turn ends the duck (her next reply starts at full level, not after the timer)', async () => {
  const ducks: [number, number][] = [];
  const api = new Proxy({}, { get: (_t, name) => (..._args: unknown[]) => name === 'getVoiceCall' ? Promise.resolve({ on: true, owner: 'controls', since: 1, ended: null, fillers: { paid: true, ready: true, provider: 'fish', voiceKey: 'k', missing: [] } })
    : name === 'onVoiceCall' ? () => {} : Promise.resolve(null) });
  const controls = new CallControls({ windowKind: 'controls', api: api as never, audio: { duck: (t: number, ms: number) => ducks.push([t, ms]), sinkChanged() {} } as never,
    voice: () => DEFAULT_SETTINGS.voice, media: () => ({ setCall() {}, setEchoGuard() {} }), replyBusy: () => true, notify() {} });
  await controls.init(null);
  controls.heard({ type: 'barge-in' });
  controls.heard({ type: 'over-her-end', clip: true });
  assert.deepEqual(ducks.at(-1), [dbToGain(CALL_DUCK_KNOBS.duckDb), CALL_DUCK_KNOBS.downMs]);
  controls.text(); // the host kept the sentence: her old reading is cut by the host, no stop message came to this window
  assert.deepEqual(ducks.at(-1), [1, CALL_DUCK_KNOBS.upMs], 'back to full for her next reply');
  assert.equal(controls.duck.ducked, false);
  assert.equal(controls.duck.counts.stop, 1);
  controls.text(); // a second row (a supplement) with no duck: nothing more
  assert.equal(ducks.length, 2);
});

// ---------------------------------------------------------------- 2. how loud she plays

const speechLike = (seconds: number, rate: number, level: number): Float32Array => {
  const out = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < out.length; i++) {
    const s = i / rate, syllable = Math.max(0, Math.sin(2 * Math.PI * 3.2 * s)) ** 1.5, phrase = (s % 2.4) < 1.9 ? 1 : 0.02;
    let v = 0; for (let h = 1; h <= 12; h++) v += Math.sin(2 * Math.PI * 130 * h * s) / h ** 0.9;
    out[i] = v * 0.3 * syllable * phrase * level;
  }
  return out;
};
const stream = (samples: Float32Array, rate: number, follower: LoudnessFollower, piece = Math.round(rate * 0.04)): Float32Array => {
  follower.beginReading();
  const out = new Float32Array(samples.length);
  for (let at = 0; at < samples.length; at += piece) out.set(follower.apply(samples.subarray(at, Math.min(samples.length, at + piece)), rate), at);
  return out;
};

test('loudness: the K-weighted measure reads a known tone (997 Hz, -20 dBFS peak, mono: about -23 LUFS)', () => {
  const rate = 48000, tone = new Float32Array(rate * 3);
  for (let i = 0; i < tone.length; i++) tone[i] = 0.1 * Math.sin(2 * Math.PI * 997 * i / rate);
  const lufs = integratedLufs(tone, rate);
  assert.ok(Math.abs(lufs - -23.0) < 0.3, `read ${lufs.toFixed(2)} LUFS`);
  const at24 = new Float32Array(24000 * 3);
  for (let i = 0; i < at24.length; i++) at24[i] = 0.1 * Math.sin(2 * Math.PI * 997 * i / 24000);
  assert.ok(Math.abs(integratedLufs(at24, 24000) - lufs) < 0.3, 'the same at 24 kHz');
});

test('loudness: a quiet voice is brought up towards the target, a hot one is brought down, a middle one stays; never past the limits', () => {
  const rate = 24000, k = VOICE_LOUDNESS_KNOBS;
  const play = (level: number) => stream(speechLike(8, rate, level), rate, new LoudnessFollower());
  const lastSeconds = (x: Float32Array) => x.subarray(x.length - 4 * rate);
  const quiet = speechLike(8, rate, 0.25), quietOut = play(0.25);
  const gained = integratedLufs(lastSeconds(quietOut), rate) - integratedLufs(lastSeconds(quiet), rate);
  assert.ok(gained > 8 && gained <= k.maxBoostDb + 0.5, `quiet voice raised by ${gained.toFixed(1)} dB`);
  const afterQuiet = integratedLufs(lastSeconds(quietOut), rate);
  assert.ok(Math.abs(afterQuiet - k.targetLufs) < 5, `lands near the target (${afterQuiet.toFixed(1)} vs ${k.targetLufs})`);
  const hot = speechLike(8, rate, 1.6), hotOut = play(1.6);
  assert.ok(integratedLufs(lastSeconds(hotOut), rate) < integratedLufs(lastSeconds(hot), rate), 'a hot voice goes down');
  assert.ok(integratedLufs(lastSeconds(hot), rate) - integratedLufs(lastSeconds(hotOut), rate) <= k.maxCutDb + 0.5);
  const disabled = new LoudnessFollower({ ...k, enabled: false });
  const same = speechLike(1, rate, 0.1);
  assert.equal(disabled.apply(same, rate), same, 'off: the sound as it came');
});

test('loudness: a quiet voice with sharp peaks is not raised past what the limiter can hold (after the first peak is heard)', () => {
  const rate = 24000, input = speechLike(6, rate, 0.25);
  input[Math.round(rate * 1.5)] = 0.6; input[Math.round(rate * 4)] = 0.6; // clicks: the loudness says "quiet", the peak says "careful"
  const reach = Math.pow(10, VOICE_LOUDNESS_KNOBS.peakReachDb / 20) * VOICE_LOUDNESS_KNOBS.ceiling;
  const out = stream(input, rate, new LoudnessFollower());
  const second = samplePeak(out.subarray(Math.round(rate * 3.9), Math.round(rate * 4.1)));
  assert.ok(second <= reach * 1.02, `the second click comes out at ${second.toFixed(2)}, reach ${reach.toFixed(2)}`);
  assert.ok(limit(samplePeak(out)) <= VOICE_LOUDNESS_KNOBS.ceiling, 'and whatever came before it, the limiter holds the ceiling');
  const plain = new LoudnessFollower(); plain.setReach(1);
  assert.ok(samplePeak(stream(input, rate, plain).subarray(Math.round(rate * 3.9), Math.round(rate * 4.1))) <= 1.02, 'with no limiter after it (a private output) the second click stays within full scale');
});

test('loudness: the gain moves smoothly (no step at a chunk edge) and the first sounds are not silenced', () => {
  const rate = 24000, input = speechLike(6, rate, 0.1), out = stream(input, rate, new LoudnessFollower(), Math.round(rate * 0.02));
  let worst = 0;
  for (let i = 1; i < out.length; i++) { const a = Math.abs(input[i] - input[i - 1]) + 1e-4; worst = Math.max(worst, Math.abs(out[i] - out[i - 1]) / a); }
  assert.ok(worst < 12, `no sample-to-sample jump beyond the +18 dB limit (${worst.toFixed(1)}x)`);
  assert.ok(samplePeak(out.subarray(0, rate)) > samplePeak(input.subarray(0, rate)) * 0.99, 'the first second is not quieter than it came');
});

test('loudness: the next reading of the same voice starts at its gain (the last readings are the starting point)', () => {
  const rate = 24000, follower = new LoudnessFollower();
  stream(speechLike(6, rate, 0.25), rate, follower);
  follower.beginReading();
  const first = follower.apply(speechLike(1, rate, 0.25).subarray(0, Math.round(rate * 0.04)), rate);
  assert.ok(follower.reading().gain > 2, `starts raised (${follower.reading().gain.toFixed(2)}x) before it has heard anything of the new reading`);
  assert.ok(first.length > 0);
});

test('limiter: identity under the knee, a smooth bend above it, never over the ceiling, symmetric', () => {
  const { ceiling, kneeStart } = VOICE_LOUDNESS_KNOBS;
  for (const x of [0, 0.1, 0.5, kneeStart]) assert.equal(limit(x), x);
  let last = limit(kneeStart);
  for (let x = kneeStart; x <= 6; x += 0.01) { const y = limit(x); assert.ok(y >= last - 1e-12 && y <= ceiling + 1e-9, `monotonic and under the ceiling at ${x.toFixed(2)}`); last = y; }
  assert.equal(limit(-1.3), -limit(1.3));
  assert.ok(limit(1) > 0.85 && limit(1) < ceiling, 'full-scale input stays near full scale');
  const curve = limiterCurve();
  assert.ok(curve.length >= 2049 && Math.max(...curve) <= ceiling / 2 + 1e-6, 'the curve covers twice full scale and ends at the ceiling');
  assert.equal(createLimiter({} as AudioContext), null, 'a context without a shaper simply goes without');
});

test('output bus: her voice goes through the limiter after the duck stage (and plain to the destination when the context cannot make one)', () => {
  const made: string[] = [], connected: [string, string][] = [];
  const node = (name: string) => ({ name, gain: { value: 1 }, curve: null as unknown, oversample: '', connect(to: { name?: string }) { connected.push([name, to.name ?? 'destination']); }, disconnect() {} });
  const context = { currentTime: 1, state: 'running', destination: { name: 'destination' }, createGain: () => node(`gain${made.push('g')}`), createWaveShaper: () => node('shaper') } as unknown as AudioContext;
  const bus = new OutputBus(); bus.input(context);
  assert.equal(bus.limited, true);
  assert.ok(connected.some(([a, b]) => a === 'gain1' && b === 'gain2'), 'duck stage → limiter');
  assert.ok(connected.some(([, b]) => b === 'destination'), 'limiter → output');
  const plain = { currentTime: 1, state: 'running', destination: { name: 'destination' }, createGain: () => node('gain') } as unknown as AudioContext;
  const bare = new OutputBus(); bare.input(plain);
  assert.equal(bare.limited, false);
});

test('player: a quiet reading reaches the output louder than it came, the face still reads the sound as it came, a tiny chunk is untouched', async () => {
  const rate = 24000, raw = speechLike(2, rate, 0.25);
  const bytes = new Uint8Array(raw.length * 2), view = new DataView(bytes.buffer);
  raw.forEach((v, i) => view.setInt16(i * 2, Math.round(Math.max(-1, Math.min(1, v)) * 32767), true));
  const buffers: Float32Array[] = [];
  class Source { buffer: { duration: number; getChannelData(): Float32Array } | null = null; onended: (() => void) | null = null; connect() {} disconnect() {} start() {} stop() {} }
  class Ctx {
    state = 'running'; currentTime = 2; baseLatency = 0; outputLatency = 0; destination = {};
    createGain() { return { gain: { value: 1 }, connect() {}, disconnect() {} }; }
    createBuffer(_c: number, frames: number) { const samples = new Float32Array(frames); buffers.push(samples); return { duration: frames / 24000, getChannelData: () => samples }; }
    createBufferSource() { return new Source(); }
    async resume() {} async close() {}
  }
  const heardLevels: Float32Array[] = [];
  const player = new StreamingVoicePlayer({ onSpeaking() {}, onState() {}, onError: m => { throw new Error(m); }, createContext: () => new Ctx() as unknown as AudioContext, now: () => 100,
    onLevels: event => { if (event.pcm) heardLevels.push(event.pcm); } });
  await player.begin('a', 1);
  const event = (data: Uint8Array): VoicePlaybackEvent => ({ id: 'a', type: 'audio', data: Buffer.from(data).toString('base64'), format: 'pcm_s16le', sampleRate: 24000, channels: 1, firstAudioMs: 20 });
  for (let at = 0; at < bytes.length; at += 4800 * 2) await player.accept(event(bytes.subarray(at, at + 4800 * 2)));
  const played = new Float32Array(buffers.reduce((n, b) => n + b.length, 0)); let o = 0; for (const b of buffers) { played.set(b, o); o += b.length; }
  const gain = integratedLufs(played.subarray(played.length / 2), rate) - integratedLufs(raw.subarray(raw.length / 2), rate);
  assert.ok(gain > 6, `the quiet reading is ${gain.toFixed(1)} dB louder at the output`);
  assert.ok(toDb(samplePeak(heardLevels.flatMap(p => [...p]).slice(0, 1000))) < toDb(samplePeak(played.subarray(0, 1000))) + 40, 'face data present');
  assert.ok(Math.abs(samplePeak(heardLevels[0]) - samplePeak(raw.subarray(0, heardLevels[0].length))) < 1e-3, 'the face reads the sound as it came (not leveled)');
  player.dispose();
});

// ---------------------------------------------------------------- 3. the quiet line

test('quiet line: only when the user is quiet - not while her voice raises the gate, not for a sound the VAD calls not-speech', () => {
  const base = 0.01;
  assert.equal(captureLine({ voiced: true, level: 0.02, baseThreshold: base, raised: false, vadSpeech: true }), 'voice.capture.detected');
  assert.equal(captureLine({ voiced: false, level: 0.007, baseThreshold: base, raised: false, vadSpeech: null }), 'voice.capture.quiet', 'a quiet voice, no echo: the line stays');
  assert.equal(captureLine({ voiced: false, level: 0.007, baseThreshold: base, raised: false, vadSpeech: true }), 'voice.capture.quiet');
  assert.equal(captureLine({ voiced: false, level: 0.007, baseThreshold: base, raised: false, vadSpeech: false }), 'voice.capture.listening', 'a cough or a key: not speech');
  assert.equal(captureLine({ voiced: false, level: 0.02, baseThreshold: base, raised: true, vadSpeech: true }), 'voice.capture.listening', 'her echo gate is up: a normal voice below it is not "quiet"');
  assert.equal(captureLine({ voiced: false, level: 0.007, baseThreshold: base, raised: true, vadSpeech: true }), 'voice.capture.listening', 'with her voice in the room a level says nothing');
  assert.equal(captureLine({ voiced: false, level: 0.02, baseThreshold: base, raised: false, vadSpeech: null }), 'voice.capture.listening', 'above the normal gate is never quiet');
  assert.equal(captureLine({ voiced: false, level: 0.003, baseThreshold: base, raised: false, vadSpeech: null }), 'voice.capture.listening', 'under half of it is silence');
});

test('window: talking at an ordinary level while her echo gate is up never shows the quiet line; a really quiet voice without echo still does', async () => {
  await mic(async m => {
    m.media.setCall(VOICE_CALL_KNOBS);
    m.feed(0.0005, 12); // the room
    m.media.setEchoGuard(true); // her short 嗯 is playing: the gate is raised
    m.feed(0.002, 4);   // a low level with her sound in the room says nothing about how loud you are
    m.feed(0.02, 10);   // you, at an ordinary level, under her raised gate
    m.media.setEchoGuard(false);
    assert.ok(!m.statuses.includes(t('voice.capture.quiet')), `statuses: ${[...new Set(m.statuses)].join(' | ')}`);
    m.feed(0.0005, 10);
    m.feed(0.002, 6);   // a quiet voice, nobody else in the room (the room's gate is 0.003 here)
    assert.ok(m.statuses.includes(t('voice.capture.quiet')), `statuses: ${[...new Set(m.statuses)].join(' | ')}`);
  });
});
void chunk;
