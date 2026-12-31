/**
 * docs/claude/2026-12-27-call-seams.md: what is said to one character is never handed to the next, though the voice detector's answer about it comes only after
 * the switch, and a microphone with another sample rate changes neither half of a sentence. Synthetic sound; the clock is the test's own.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSafety } from '../electron/safety/wiring';
import type { OnWaySaid } from '../shared/voice';
import { OneRate } from '../src/senses/one-rate';
import { callKnobsFor } from '../src/voice/voice-call/call-duck';
import { CallControls } from '../src/voice/voice-call/call-controls';
import { chunk, mic, mix, wavSeconds, type Mic } from './helpers/call-mic';

const KNOBS = callKnobsFor('speakers');
interface Sent { id: string; ms: number; pcm: Float32Array; onWay?: OnWaySaid }
interface Line extends Mic {
  sent: Sent[]; /** What the VAD's process was asked about, and its word is not back yet. */ hold(): () => void; turnAudio: number[]; signalled: [string, unknown][];
  /** `ms` of a tone in blocks of `block` ms, given as the microphone does: with when each block ended. `late`: the window was busy, it gets them only now. */
  say(ms: number, more?: { rate?: number; level?: number; hz?: number; block?: number; late?: number }): Promise<void>;
  quiet(ms?: number, rate?: number): Promise<void>; move(to?: string, from?: string): void; wait(ms: number): void; switchMic(): void;
}
/** The call's microphone with a VAD that goes by loudness (`vad` false: none, as when it could not be loaded). */
async function call(run: (m: Line) => Promise<void>, { vad = true, turn = false, slow }: { vad?: boolean; turn?: boolean; /** Its windows of 32 ms one by one, across the blocks, as the real one answers: it knows a voice this many windows late. */ slow?: number } = {}): Promise<void> {
  let held: Promise<void> | null = null; const turnAudio: number[] = [];
  const probe = async (samples: Float32Array, rate: number) => { const wait = held, loud = Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length) > 0.03; if (wait) await wait; return Array<number>(Math.max(1, Math.round(samples.length / rate * 1000 / 32))).fill(loud ? 0.9 : 0.01); };
  let rest: number[] = [], loud = 0;
  const windows = async (samples: Float32Array, rate: number) => {
    const size = Math.round(rate * 0.032), out: number[] = []; rest.push(...samples);
    for (; rest.length >= size; rest = rest.slice(size)) { loud = Math.sqrt(rest.slice(0, size).reduce((sum, x) => sum + x * x, 0) / size) > 0.03 ? loud + 1 : 0; out.push(loud > slow! ? 0.9 : 0.01); }
    return out;
  };
  await mic(async m => {
    const sent: Sent[] = [], signalled: [string, unknown][] = [], submit = window.desktop.submitVoicePcm.bind(window.desktop), signal = window.desktop.signalVoiceCapture.bind(window.desktop);
    let open = 'capture', at = 0;
    window.desktop.submitVoicePcm = async value => { const pcm = Float32Array.from(new Int16Array(value.wav.slice(44)), x => x / 32768); sent.push({ id: value.captureSessionId, ms: Math.round(pcm.length / 16), pcm, ...(value.onWay ? { onWay: value.onWay } : {}) }); return submit(value); };
    // The host takes a word about the call from the capture that is open now alone (electron/voice/voice-call/window-signals.ts).
    window.desktop.signalVoiceCapture = (async (id: string, value: unknown) => { signalled.push([id, value]); return value && typeof value === 'object' && id !== open ? false : signal(id, value as never); }) as typeof window.desktop.signalVoiceCapture;
    m.media.setCall(KNOBS);
    const wait = (ms: number) => { const now = performance.now() + ms; Object.defineProperty(globalThis, 'performance', { configurable: true, writable: true, value: { now: () => now } }); };
    const say: Line['say'] = async (ms, { rate = 16000, level = 0.14, hz = 250, block = 64, late = 0 } = {}) => {
      const blocks: { samples: Float32Array; end: number }[] = [];
      for (let left = ms; left > 0; left -= block) {
        const length = Math.round(Math.min(left, block) / 1000 * rate);
        blocks.push({ samples: Float32Array.from({ length }, () => level * Math.SQRT2 * Math.sin(2 * Math.PI * hz * at++ / rate)), end: 0 });
        if (!late) { wait(length / rate * 1000); m.media.pushVoicePcm(blocks.at(-1)!.samples, rate, performance.now()); await m.settle(); }
      }
      if (!late) return;
      let end = performance.now() - late;
      for (const one of blocks) { end += one.samples.length / rate * 1000; m.media.pushVoicePcm(one.samples, rate, end); }
      await m.settle();
    };
    await run(Object.assign(m, { sent, signalled, turnAudio, say, wait, quiet: (ms = 1500, rate = 16000) => say(ms, { level: 0.0004, rate }),
      hold: () => { let release!: () => void; held = new Promise<void>(resolve => { release = resolve; }); return () => { held = null; release(); }; },
      move: (to = 'next', from = 'epoch') => { open = to; m.media.receiveVoiceMove({ type: 'revoked', epoch: from, owner: 'controls', next: { captureSessionId: to, epoch: 'of-' + to } } as never); },
      switchMic: () => { m.media.microphoneReady(false); wait(160); m.media.microphoneReady(true); } }));
  }, true, { ...(vad ? { callVad: { ready: true, start() {}, stop() {}, probe: slow === undefined ? probe : windows } } : {}),
    ...(turn ? { callTurn: { ready: true, start() {}, stop() {}, ask: async (audio: Float32Array) => { turnAudio.push(audio.length / 16); return 0; } } } : {}) } as never);
}
const ids = (m: Line) => m.sent.map(one => one.id);
/** How often a stretch of a clip swings through zero in a second: the pitch of its tone. */
function pitch(pcm: Float32Array, from: number, to: number): number {
  let up = 0; const part = pcm.subarray(from * 16, to * 16);
  for (let i = 1; i < part.length; i++) if (part[i - 1]! < 0 && part[i]! >= 0) up++;
  return up / (part.length / 16000);
}

// ---------------------------------------------------------------- another character

for (const ms of [320, 480, 640]) test(`${ms} ms said, the voice detector's word on it still on its way, and she is switched: said to the one who was there`, async () => {
  await call(async m => {
    const release = m.hold();
    await m.say(ms); m.move(); release(); await m.settle(); await m.quiet();
    assert.deepEqual(ids(m), ['capture']); assert.ok(m.sent[0]!.ms >= ms, String(m.sent[0]!.ms));
    await m.say(600); await m.quiet();
    assert.deepEqual(ids(m), ['capture', 'next'], 'what is begun after it is for the one who came');
  });
});

test('the call\'s settings are told again with the same values: no block on its way is lost, with a switch or without', async () => {
  for (const switched of [true, false]) await call(async m => {
    const release = m.hold();
    await m.say(480); if (switched) m.move(); m.media.setCall({ ...KNOBS }); release(); await m.settle(); await m.quiet();
    assert.deepEqual(ids(m), ['capture']); assert.ok(m.sent[0]!.ms >= 480, String(m.sent[0]!.ms));
  });
});

test('hung up, or hung up and called again: a block still on its way belongs to no call', async () => {
  for (const again of [false, true]) await call(async m => {
    const release = m.hold();
    await m.say(640); m.media.setCall(null); if (again) { m.wait(200); m.media.setCall(KNOBS); }
    release(); await m.settle(); await m.quiet();
    assert.deepEqual(ids(m), []);
  });
});

test('the first syllable of a sentence was heard before the switch, though not yet known for speech: the whole sentence was begun for the one who was there', async () => {
  for (const held of [false, true]) await call(async m => {
    const release = held ? m.hold() : () => {};
    await m.say(64); m.move(); release(); await m.settle(); await m.say(700); await m.quiet();
    assert.deepEqual(ids(m), ['capture']);
    await m.say(600); await m.quiet(); assert.deepEqual(ids(m), ['capture', 'next']);
  });
});

test('quiet before the switch, its answers still on their way: the sentence begun after it is for the one who came', async () => {
  await call(async m => {
    await m.quiet(300); const release = m.hold();
    await m.quiet(320); m.move(); await m.say(640); release(); await m.settle(); await m.quiet();
    assert.deepEqual(ids(m), ['next']);
  });
  await call(async m => { // a click is no sentence
    await m.say(64); m.move(); await m.quiet(200); await m.say(640); await m.quiet();
    assert.deepEqual(ids(m), ['next']);
  });
});

for (const vad of [true, false]) test(`her new model held the window: sound made before the switch reaches it only afterwards (${vad ? 'the VAD' : 'loudness'})`, async () => {
  await call(async m => {
    m.wait(3000); m.move(); await m.say(640, { late: 1000 }); await m.quiet();
    assert.deepEqual(ids(m), ['capture']);
  }, { vad });
  await call(async m => {
    m.wait(3000); m.move(); m.wait(2000); await m.say(640, { late: 900 }); await m.quiet();
    assert.deepEqual(ids(m), ['next'], 'late as well, but said after it');
  }, { vad });
});

test('two switches while the answers are out: each sentence goes to the one it was said to', async () => {
  await call(async m => {
    const release = m.hold();
    await m.say(480); await m.quiet(1200); m.move('two'); await m.say(480); await m.quiet(1200); m.move('three', 'of-two'); await m.say(480); release(); await m.settle(); await m.quiet();
    assert.deepEqual(ids(m), ['capture', 'two', 'three']);
  });
});

const HER = { level: 0.02, hz: 180 };
/** Her voice in this room and the user's are known. */
async function known(m: Line, echo = 0.02): Promise<void> {
  m.media.setSpeaking(true); await m.say(3000, { level: echo, hz: 180 }); m.media.setSpeaking(false);
  await m.quiet(2500); await m.say(900); await m.quiet(); m.sent.length = m.ways.length = 0;
}

test('a word on its way as her voice began, and she is switched in the middle of it: it goes back as said to her, never to the one who comes', async () => {
  await call(async m => {
    await known(m); m.media.setSpeaking(true); await m.say(320); m.move(); m.media.setSpeaking(false); await m.say(128); await m.quiet();
    assert.deepEqual(ids(m), ['capture']); assert.ok(m.sent[0]!.ms >= 440, String(m.sent[0]!.ms));
    await m.say(600); await m.quiet(); assert.deepEqual(ids(m), ['capture', 'next']);
  });
});

test('a short word is over, she speaks on, and she is switched before it was taken: said to her as well', async () => {
  await call(async m => {
    await known(m); m.media.setSpeaking(true); await m.say(192); await m.say(256, { level: 0.02, hz: 180 }); m.move(); m.media.setSpeaking(false); await m.quiet();
    assert.deepEqual(ids(m), ['capture']);
  });
});

test('begun to talk over her, and she is switched before that was certain: said to her', async () => {
  await call(async m => {
    await known(m); m.media.setSpeaking(true); await m.say(1500, { level: 0.02, hz: 180 });
    await m.say(128, { level: 0.2 }); m.move(); m.media.setSpeaking(false); await m.say(900, { level: 0.2 }); await m.quiet();
    assert.deepEqual(ids(m), ['capture']);
    await m.say(600); await m.quiet(); assert.deepEqual(ids(m), ['capture', 'next']);
  });
});

test('she listens closely in calls: a soft line that begins just as one sentence of hers ends and the next begins is not lost', async () => {
  // Blocks of 64 ms: how long she had spoken, when the line begins, how long it is, when her sentence ends and the next begins.
  for (const [user, begins, blocks, ends, next] of [[0.04, 25, 14, 26, 27], [0.04, 25, 20, 26, 28], [0.04, 24, 14, 26, 26]] as const) await mic(async m => {
    m.media.setCall(KNOBS); m.feed(0.0005, 10); m.media.setSpeaking(true); let her = true;
    for (let i = 0; i < 80; i++) {
      if (i === ends) { her = false; m.media.setSpeaking(false); } if (i === next) { her = true; m.media.setSpeaking(true); }
      m.feed(mix(chunk(i >= begins && i < begins + blocks ? user : 0.0005, i + 500), chunk(her ? 0.02 : 0.0005, i + 900))); await m.settle();
    }
    assert.ok(m.submits.some(wav => wavSeconds(wav) >= blocks * 0.064), `${ends} ${next}: ${m.submits.map(wavSeconds)}`);
  }, true, { listensOver: () => true, callVad: { ready: true, start() {}, stop() {}, probe: async samples => Array<number>(2).fill(Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length) > 0.02 ? 0.9 : 0.01) } });
});

// ---------------------------------------------------------------- another microphone

const RATES: [number, number][] = [[48000, 16000], [16000, 48000], [44100, 48000], [48000, 44100], [48000, 8000], [8000, 48000]];
for (const vad of [true, false]) for (const [a, b] of RATES) test(`${a} then ${b} Hz in one sentence (${vad ? 'the VAD' : 'loudness'}): as long as it was, each half at its own pitch`, async () => {
  await call(async m => {
    await m.say(448, { rate: a, hz: 250 }); m.switchMic(); await m.say(448, { rate: b, hz: 400 }); await m.quiet(1500, b);
    assert.equal(m.sent.length, 1); const { ms, pcm } = m.sent[0]!;
    assert.ok(Math.abs(ms - (896 + 150)) <= 2, String(ms));
    assert.ok(Math.abs(pitch(pcm, 20, 420) - 250) <= 6, String(pitch(pcm, 20, 420))); assert.ok(Math.abs(pitch(pcm, 470, 870) - 400) <= 6, String(pitch(pcm, 470, 870)));
  }, { vad });
});

test('one microphone all along: every sample as before', async () => {
  const { encodeWav, resamplePcm } = await import('../src/senses/MediaInput');
  for (const rate of [16000, 44100, 48000]) await mic(async m => {
    m.media.setCall(KNOBS); const all: number[] = [];
    for (let i = 0; i < 24; i++) { const quiet = i > 9, samples = Float32Array.from({ length: Math.round(rate * 0.064) }, (_, j) => (quiet ? 0.0004 : 0.2) * Math.sin((i * 7919 + j) * 0.31)); if (i < 10) all.push(...samples); m.media.pushVoicePcm(samples, rate); await m.settle(); }
    const whole = Buffer.from(encodeWav(resamplePcm(Float32Array.from(all), rate))), got = Buffer.from(m.submits[0]!);
    assert.ok(got.length > whole.length); assert.ok(got.subarray(44, whole.length - 4).equals(whole.subarray(44, whole.length - 4)), String(rate));
  });
});

test('a minute from a microphone of another rate, block by block: nothing is added or left out at the seams', () => {
  for (const [first, then, block] of [[48000, 44100, 4096], [44100, 48000, 4096], [48000, 16000, 1024], [16000, 44100, 1000]] as const) {
    const one = new OneRate(); one.push(new Float32Array(480), first);
    let given = 0, got = 0, at = 0, worst = 0;
    while (given < then * 60) {
      const out = one.push(Float32Array.from({ length: block }, () => Math.sin(2 * Math.PI * 100 * given++ / then)), then);
      for (const x of out) worst = Math.max(worst, Math.abs(x - Math.sin(2 * Math.PI * 100 * (at++ + 0.5) / first))); // a mean is the middle of its stretch
      got += out.length;
    }
    assert.ok(Math.abs(got / one.rate - given / then) < 2 / then, `${first} ${then}: ${got / one.rate} s of ${given / then} s`); assert.ok(worst < 0.05, `${first} ${then}: ${worst}`);
  }
});

test('after the change every sentence is as good as from that microphone alone', async () => {
  for (const [a, b] of [[48000, 16000], [8000, 48000], [16000, 48000]] as const) {
    const bright = async (first: number) => { // a high tone, which a poorer rate would dull
      let level = 0;
      await call(async m => {
        await m.say(448, { rate: first }); await m.quiet(1500, first); m.switchMic(); m.sent.length = 0; await m.say(640, { rate: b, hz: 5000, level: 0.2 }); await m.quiet(1500, b);
        const pcm = m.sent[0]!.pcm; level = Math.sqrt(pcm.reduce((sum, x) => sum + x * x, 0) / pcm.length);
      });
      return level;
    };
    const after = await bright(a), alone = await bright(b);
    assert.ok(alone > 0.1 && Math.abs(after / alone - 1) < 0.03, `${a} ${b}: ${after} ${alone}`);
  }
});

/** The same call with one microphone all along, and with a change to `b` on the way: what is told of it must be the same. */
async function same(b: number, run: (m: Line, first: number, then: number) => Promise<number[]>, options: { turn?: boolean } = {}): Promise<void> {
  const told = async (then: number) => { let out: number[] = []; await call(async m => { out = await run(m, 48000, then); }, options); return out; };
  const one = await told(48000), two = await told(b);
  assert.ok(one.length > 0); assert.equal(two.length, one.length, `${one} | ${two}`);
  one.forEach((value, i) => assert.ok(Math.abs(two[i]! / value - 1) < 0.003, `${one} | ${two}`));
}
const MEASURES: { of: string; turn?: boolean; run(m: Line, first: number, then: number): Promise<number[]> }[] = [
  { of: 'a word begun with her voice (on-the-way.ts)', run: async (m, first, then) => {
    await known(m); m.media.setSpeaking(true); await m.say(192, { rate: first }); m.switchMic(); await m.say(192, { rate: then }); await m.say(1500, { ...HER, rate: then });
    assert.ok(m.sent[0]?.onWay); return m.sent.map(one => one.ms);
  } },
  { of: 'talking over her (barge-in.ts, her-in-clip.ts)', run: async (m, first, then) => {
    await known(m); m.media.setSpeaking(true); await m.say(1500, { ...HER, rate: first });
    await m.say(128, { rate: first, level: 0.2 }); m.switchMic(); await m.say(896, { rate: then, level: 0.2 }); await m.say(1500, { ...HER, rate: then });
    return m.sent.flatMap(one => [one.ms, one.onWay?.clear ? 1 : 2]);
  } },
  { of: 'a first syllable the VAD is not certain of yet (vad.ts)', run: async (m, first, then) => {
    await m.quiet(400, first); await m.say(64, { rate: first }); m.switchMic(); await m.say(640, { rate: then }); await m.quiet(1500, then); return m.sent.map(one => one.ms);
  } },
  { of: 'a pause, for the turn model (turn-end.ts)', turn: true, run: async (m, first, then) => {
    await m.say(640, { rate: first }); m.switchMic(); await m.say(320, { rate: then }); await m.quiet(400, then); return m.turnAudio;
  } },
];
for (const b of [16000, 44100]) for (const { of, turn, run } of MEASURES) test(`48000 then ${b} Hz in the middle of ${of}: as with one microphone all along`, () => same(b, run, { turn }));

// ---------------------------------------------------------------- hung up and called again

test('hung up in the middle of a sentence and called again within twenty seconds: the help card reads both halves as one, on purpose', () => {
  const said = (gap: number, first = true, visitor = false): boolean => {
    let now = 1_800_000_000_000, on = true;
    const safety = createSafety({ region: () => 'US', broadcast() {}, clock: () => now, inCall: () => on });
    if (first) { safety.chat.read('one', '我真的不想'); safety.chat.spoken('one'); safety.chat.done('one', '在听。'); }
    assert.equal(safety.view().open, false, 'half of it is nothing yet');
    on = false; safety.chat.unheard(); now += gap; on = true;
    safety.chat.read('two', '活了', visitor);
    return safety.view().open;
  };
  assert.equal(said(900), true); assert.equal(said(15_000), true);
  assert.equal(said(21_000), false, 'longer ago it is another subject');
  assert.equal(said(900, false), false); assert.equal(said(900, true, true), false, 'somebody else does not go on with it');
});

// ---------------------------------------------------------------- the moment a sentence is begun (docs/claude/2026-12-27-voice-walk.md, 7 and 8)

const BLOCK = 4096;
/** Whose a sentence is that begins `begun` ms after the switch, in blocks as the microphone gives them that end `end` ms (and then every block) after it. */
async function whose(begun: number, end: number, { rate = 16000, vad = true, room = 0.0004, late = 0, slow = 0 } = {}): Promise<string[]> {
  let got: string[] = [];
  const run = async (m: Line) => {
    await m.quiet(1200, rate); m.wait(5000);
    const length = BLOCK / rate * 1000, at = performance.now() + 2000, blocks: { samples: Float32Array; end: number }[] = [];
    for (let to = end - 4 * length; to < begun + 700 + length; to += length) blocks.push({ end: at + to, samples: Float32Array.from({ length: BLOCK }, (_, i) => {
      const t = to - length + i / rate * 1000 - begun, sound = t >= 0 && t < 700;
      return room * Math.SQRT2 * Math.sin(i * 1.7) + (sound ? 0.2 * Math.sin(2 * Math.PI * 250 * t / 1000) : 0);
    }) });
    let moved = false;
    for (const one of blocks) {
      const arrives = one.end + late;
      if (!moved && arrives > at) { m.wait(Math.max(0, at - performance.now())); m.move(); moved = true; }
      m.wait(Math.max(0, arrives - performance.now())); m.media.pushVoicePcm(one.samples, rate, one.end); await m.settle();
    }
    await m.quiet(1500, rate); got = ids(m);
  };
  await call(run, { vad, slow }); return got;
}

for (const rate of [16000, 48000]) for (const vad of [true, false]) test(`who was there when it was begun, not when the block ended (${rate} Hz, ${vad ? 'the VAD' : 'loudness'})`, async () => {
  const block = BLOCK / rate * 1000;
  for (const late of [0, 900]) for (const at of [0.02, 0.4, 0.97]) { // where in its block it begins
    for (const begun of [-block * at - 1, -30, -3]) assert.deepEqual(await whose(begun, begun + block * (1 - at), { rate, vad, late }), ['capture'], `begun ${begun.toFixed(0)} ms before the switch, ${at} into its block, ${late} late`);
    for (const begun of [0, 1, 20]) assert.deepEqual(await whose(begun, begun + block * (1 - at), { rate, vad, late }), ['next'], `begun ${begun} ms after it, ${at} into its block, ${late} late`);
  }
});

test('the voice detector is some windows late, in a room that is not quiet: still the first sound of it', async () => {
  for (const at of [0.3, 0.7, 0.95]) for (const [begun, who] of [[-20, 'capture'], [2, 'next'], [40, 'next']] as const)
    assert.deepEqual(await whose(begun, begun + 256 * (1 - at), { slow: 2, room: 0.012 }), [who], `${begun} ms, ${at} into its block`);
});

test('hung up and called again at once, where she goes on listening for her name: nothing of the last call goes into the new one, nor is it heard as her name', async () => {
  const view = (more: object) => ({ on: false, owner: null, ...more }) as never;
  for (const redial of [true, false]) await call(async m => {
    const noop = () => {}, reset = { reset: noop }, told: boolean[] = [];
    const ui = Object.assign(Object.create(CallControls.prototype) as Record<string, any>, { view: view({ on: true, owner: 'controls' }), options: { windowKind: 'controls', audio: { sinkChanged: noop },
      media: () => ({ setCall: (knobs: never, early: never) => { told.push(knobs !== null); m.media.setCall(knobs, early); } }) }, endedLine: { started: noop, say: noop, back: noop }, duck: reset, yields: reset, scheduler: reset, clock: { flush: noop }, player: { clips: new Map() }, noticed: new Set(), render: noop, prepareVoice: noop, voiceSaid: '', output: null });
    await m.say(512);
    ui.apply(view({ wake: 'controls' })); assert.ok(m.media.inCall, 'still listening');
    if (redial) { ui.apply(view({ on: true, owner: 'controls' })); await m.say(512, { hz: 500 }); }
    await m.quiet();
    assert.deepEqual(m.sent.map(one => Math.round(pitch(one.pcm, 0, 400) / 50) * 50), redial ? [500] : []);
    if (redial) assert.ok(m.sent[0]!.ms < 800, String(m.sent[0]!.ms));
    assert.deepEqual(told, redial ? [false, true, true] : [false, true]);
  });
});
