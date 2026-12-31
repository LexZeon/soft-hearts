// The user pauses in the middle of a sentence in a call with 「打电话时先想好」 on (I-257) and locks the screen: the half sentence must not reach her model
// after the lock (docs/claude/2026-12-28-call-when-locked.md). The real window part, the real host part; recognition answers after the lock. No device, no
// model. Both sides are held on their own: a window that says nothing, and a host that hears nothing from the window.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mic } from './helpers/call-mic';
import { VOICE_CALL_KNOBS } from '../shared/behaviors/voice-call/knobs';
import { CallEarlyThink, mayThinkEarly } from '../electron/voice/voice-call/early-think';
import { encodeWav } from '../src/senses/voice-pcm';
import type { RuntimeState } from '../shared/foundation/runtime-state';

import { wiringOption } from './helpers/wiring-source';

const LISTENS: RuntimeState = { voiceInput: true, voiceOwner: 'controls', cameraSharing: false, cameraOwner: null, screenSharing: false };
/** The host's side; recognition answers when `heard` is called. */
function side(allowed: () => boolean) {
  const capture = {}, thought: string[] = [], dropped: string[] = [], asked: (() => void)[] = [];
  const host = new CallEarlyThink({ now: () => 0, timers: { set: () => 0, clear() {} }, allowed, call: () => 1, capture: () => capture,
    hear: () => new Promise(done => { asked.push(() => done({ text: '我今天其实想跟你说', tone: null })); }), think: (_id, words) => { thought.push(words.text); return { text: words.text } as never; }, drop: id => { dropped.push(id); }, journal() {} });
  return { host, thought, dropped, asked, heard: () => { for (const answer of asked.splice(0)) answer(); } };
}

test('the host by itself: words recognized after the lock go nowhere, a new pause is not recognized, and a thought begun is dropped at the lock', async () => {
  let locked = false;
  const state = { on: true, inCall: true, localRecognition: true, pictures: false, visitor: false, toOther: false, cutToTell: false };
  const w = side(() => mayThinkEarly({ ...state, locked })), wav = encodeWav(new Float32Array(16_000).fill(0.2));
  const waiting = w.host.offer('controls', wav); locked = true; w.heard(); // the window has said nothing
  assert.equal(await waiting, false); assert.deepEqual(w.thought, []);
  assert.equal(await w.host.offer('controls', wav), false); assert.equal(w.asked.length, 0, 'not even recognized');
  locked = false; const before = w.host.offer('controls', wav); w.heard(); assert.equal(await before, true);
  const halfSaid = new Function('callEarly', `return (${wiringOption('callLocked', 'halfSaid')});`)(w.host) as () => void; // called at the lock: tests/call-when-locked-app.test.ts
  halfSaid(); assert.deepEqual([w.thought.length, w.dropped.length], [1, 1]);
  const over = (shut: boolean) => new Function('media', `return (${wiringOption('callListen', 'locked')})();`)({ state: { locked: shut || undefined } }); // I-250, what is said over her: tests/i250-call-listen.test.ts
  assert.deepEqual([over(true), over(false)], [true, false]);
});

test('half a sentence and a pause, then the lock: the window takes it back, and nothing of it goes to her model', async () => {
  await mic(async m => {
    const { host, thought, heard } = side(() => true); // a host that does not look at the lock: the window alone
    let read = 0;
    const carry = () => { for (; read < m.signals.length; read++) { const s = m.signals[read] as unknown; if (s && typeof s === 'object' && 'early' in s) { const early = (s as { early: ArrayBuffer | null }).early; if (early === null) host.goOn(); else void host.offer('controls', early); } } };
    m.media.setCall(VOICE_CALL_KNOBS, true);
    m.feed(0.002, 20); await m.settle(); for (let i = 0; i < 25; i++) { m.feed(0.2, 1); await m.settle(); }
    for (let i = 0; i < 40 && !m.signals.some(s => typeof s === 'object'); i++) { m.feed(0.002, 1); await m.settle(); }
    assert.ok(m.signals.some(s => typeof s === 'object'), 'the pause hands the host the sentence so far'); assert.equal(m.submits.length, 0, 'the sentence is not over');
    carry();
    await m.media.applyRuntime({ ...LISTENS, locked: true }); await m.settle(); carry();
    heard(); await m.settle();
    assert.deepEqual([thought, m.submits.length], [[], 0], 'said half, then locked: it goes nowhere');
  }, true, { callVad: { ready: true, start() {}, stop() {}, probe: async (samples: Float32Array) => { const p = Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length) > 0.02 ? 0.95 : 0.01; return [p, p]; } } as never,
    callTurn: { ready: true, start() {}, stop() {}, ask: async () => 0.05 } as never });
});
