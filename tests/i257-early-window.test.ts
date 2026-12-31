// I-257 「停顿时先想、说完才出声」, the call's window (src/voice/voice-call/early-think.ts in the real MediaInput, with a fake voice detector and
// turn model): what it sends at a pause, and that the sentence itself is cut and handed over exactly as without it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { MediaInput } from '../src/senses/MediaInput';
import { EarlyThinkWatch } from '../src/voice/voice-call/early-think';
import { callKnobsFor } from '../src/voice/voice-call/call-duck';
import { VOICE_CALL_KNOBS } from '../shared/behaviors/voice-call/knobs';
import { chunk, wavSeconds } from './helpers/call-mic';

const RATE = 16_000, CHUNK_MS = 64;
type Early = { at: number; seconds: number | null };
interface Run { early: Early[]; signals: string[]; submits: { at: number; wav: Buffer }[] }
/** Plays `script` ([loudness, how many 64 ms chunks]) into a call and returns what the window told the host, by chunk number. */
async function play(script: readonly (readonly [number, number])[], options: { early: boolean; turnP?: number; wake?: boolean; midway?: (media: MediaInput, chunk: number) => void }): Promise<Run> {
  const names = ['window', 'performance', 'setTimeout', 'clearTimeout'] as const;
  const original = new Map(names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  const realSetTimeout = setTimeout, run: Run = { early: [], signals: [], submits: [] };
  let now = 1000, seq = 0, at = 0;
  const install = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  install('performance', { now: () => now });
  install('setTimeout', (fn: () => void) => { queueMicrotask(fn); return 1; });
  install('clearTimeout', () => {});
  install('window', { desktop: {
    openVoiceCapture: async () => ({ captureSessionId: 'capture', epoch: 'epoch' }),
    signalVoiceCapture: async (id: string, signal: string | { early: ArrayBuffer | null } | { onWay: unknown }) => {
      assert.equal(id, 'capture');
      if (typeof signal === 'object' && 'onWay' in signal) return true; // words begun as her voice began: tests/call-onset.test.ts
      if (typeof signal === 'object') run.early.push({ at, seconds: signal.early && wavSeconds(signal.early) }); else run.signals.push(`${at}:${signal}`);
      return true;
    },
    submitVoicePcm: async (value: { wav: ArrayBuffer; captureSeq: number }) => { run.submits.push({ at, wav: Buffer.from(value.wav) }); return { state: 'queued', groupId: 'g', segmentId: 's' + (++seq), captureSeq: value.captureSeq }; },
    noteJournalFact: async () => true,
  } });
  const verdicts: number[] = [];
  const media = new MediaInput({ windowKind: 'controls', pushToTalk: true, onTranscript: () => {}, onError: message => { throw Error(message); },
    callVad: { ready: true, start() {}, stop() {}, probe: async () => { const p = verdicts.shift(); return p === undefined ? null : [p, p]; } } as never,
    callTurn: { ready: true, start() {}, stop() {}, ask: async () => options.turnP ?? 0.05 } as never });
  try {
    await media.applyRuntime({ voiceInput: true, voiceOwner: 'controls', cameraSharing: false, cameraOwner: null, screenSharing: false });
    media.microphoneReady(true);
    media.setCall(callKnobsFor('speakers'), options.early);
    for (const [rms, count] of script) for (let i = 0; i < count; i++) {
      at++; options.midway?.(media, at);
      verdicts.push(rms > 0.01 ? 0.95 : 0.02); media.pushVoicePcm(chunk(rms, at), RATE); now += CHUNK_MS;
      for (let k = 0; k < 8; k++) await new Promise<void>(resolve => realSetTimeout(resolve, 0));
    }
  } finally {
    media.dispose();
    for (const name of names) { const descriptor = original.get(name); if (descriptor) Object.defineProperty(globalThis, name, descriptor); else Reflect.deleteProperty(globalThis, name); }
  }
  return run;
}
const VOICE = 0.1, QUIET = 0.0005;

test('one pause in the middle, then the end: the half goes early and is taken back, the whole goes early once and stays; the sentence itself is byte for byte the same as with it off', async () => {
  const script = [[QUIET, 6], [VOICE, 14], [QUIET, 7], [VOICE, 12], [QUIET, 30]] as const;
  for (const turnP of [0.05, 0.95]) {
    const on = await play(script, { early: true, turnP }), off = await play(script, { early: false, turnP });
    assert.deepEqual(off.early, []);
    assert.deepEqual(on.submits, off.submits, 'the same clips at the same moments');
    assert.deepEqual(on.signals, off.signals);
    assert.ok(on.submits.length >= 1);
    const last = on.early.at(-1)!, end = on.submits.at(-1)!;
    assert.ok(last.seconds! > 0.5, 'the last word is the sentence, not a take-back');
    assert.ok(end.at > last.at, `sent before the cut: ${last.at} / ${end.at}`);
    if (turnP < 0.5) {
      assert.deepEqual(on.early.map(item => item.seconds !== null), [true, false, true]);
      assert.ok(on.early[2].seconds! > on.early[0].seconds!, 'the whole sentence so far, not a piece');
    }
    // 200 ms of quiet after the voice detector let go, not later
    assert.ok(on.early[0].at <= 6 + 14 + 6, String(on.early[0].at));
  }
});

test('nothing is sent while her voice is out, and a guess left over when she starts is taken back', async () => {
  const speaking = await play([[VOICE, 14], [QUIET, 12]], { early: true, midway: (media, at) => { if (at === 1) media.setSpeaking(true); } });
  assert.deepEqual(speaking.early.filter(item => item.seconds !== null), []);
});

test('turning the switch off in the middle of a call takes back what is out and sends nothing more', async () => {
  const run = await play([[VOICE, 14], [QUIET, 6], [VOICE, 10], [QUIET, 8]], { early: true, midway: (media, at) => { if (at === 20) media.setCall(callKnobsFor('speakers'), false); } });
  assert.deepEqual(run.early.map(item => item.seconds !== null), [true, false]);
});

test('the watch: once per pause, at quietMs; no sentence, no clip', () => {
  const sent: (number | null)[] = [], state = { open: true, clip: true };
  const watch = EarlyThinkWatch.keep(null, VOICE_CALL_KNOBS, () => ({ clip: () => state.clip ? new ArrayBuffer(8) : null, open: () => state.open, send: clip => { sent.push(clip && clip.byteLength); } }))!;
  watch.chunk(false, false, 1000); assert.deepEqual(sent, [], 'no sentence is being said');
  watch.chunk(true, true, 50); watch.chunk(false, true, 150); assert.deepEqual(sent, []);
  watch.chunk(false, true, 50); watch.chunk(false, true, 500); assert.deepEqual(sent, [8]);
  watch.cut(); watch.chunk(false, false, 50); watch.chunk(true, true, 50); assert.deepEqual(sent, [8], 'cut: the host has the whole sentence, nothing to take back');
  state.open = false; watch.chunk(false, true, 400); assert.deepEqual(sent, [8]);
  state.open = true; state.clip = false; watch.chunk(false, true, 50); assert.deepEqual(sent, [8]);
  state.clip = true; watch.chunk(false, true, 50); watch.chunk(true, true, 50); assert.deepEqual(sent, [8, 8, null]);
  assert.equal(EarlyThinkWatch.keep(watch, null, () => { throw Error('no ports'); }), null);
});
