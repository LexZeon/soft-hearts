/**
 * I-286 step 5 review (DeepSeek I286-S5): counterexamples around the system voice's new loudness (`mouthOnly` levels).
 *
 * The tests with "FAILS on the snapshot" in their comments reproduce what this review found and are fixed by
 * the review's patch, taken into main (the preview priority, the sparse-array normalisation and the hold's pump). The rest are checks
 * that found no fault: they lock the long-run chunking, `shadowLevels`' edges, a short call sound, the strict `mouthOnly` value, and the
 * hold's flag, so a later change cannot break them quietly.
 */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import { sanitizeShadowResult, sanitizeShadowRequest, shadowLevels, type ShadowRequest, type ShadowResult } from '../shared/voice/system-shadow';
import { sanitizeSpeechFaceCue, VOWEL_STRIDE, type SpeechFaceCue } from '../shared/voice/speech-face-cue';
import { SystemShadowHost } from '../electron/voice/system-shadow';
import type { ShadowEngine, ShadowSound } from '../electron/voice/system-shadow/engine';
import { SYSTEM_SHADOW, SystemShadowMouth, shadowCues, type ShadowRun } from '../src/voice/system-shadow';
import { CueTimeline } from '../src/voice/face-timeline';
import { SpeechOutput } from '../src/voice/speech';
import { VoiceOutput } from '../src/voice/VoiceOutput';
import { VoiceVowels } from '../src/voice/voice-vowels';
import { fiveVowels, RATE } from '../tests/helpers/synthetic-vowels';
import { engine } from '../tests/helpers/r02-speech-engine';

const HUIHUI = 'Microsoft Huihui - Chinese (Simplified, PRC)';
const voice = { ...DEFAULT_SETTINGS.voice, enabled: true, voiceURI: 'zh', rate: 1 };
const part = { voice: HUIHUI, lang: 'zh-CN', rate: 1 };

/** A shadow of `frames` 20 ms frames; frame n's first vowel and its loudness carry n (both 0..1). */
function shadowOf(frames: number, loud = true): ShadowResult {
  const out: number[] = [], levels: number[] = [];
  for (let n = 0; n < frames; n++) { out.push(n / frames, 0, 0, 0, 0, 0, 0); if (loud) levels.push(n / frames); }
  return { stepMs: 20, frames: out, words: [], durationMs: frames * 20, levels };
}

// ---- F2: a sparse answer/cue must still be one real number per sample (FAILS on the snapshot) ----

test('sanitizeShadowResult: holes in frames/levels become 0, never a hole the mouth reads as silence', () => {
  const frames = shadowOf(1).frames.slice();
  delete frames[6]; // a hole at the last field; length stays 7
  const levels = [0.5];
  delete levels[0];
  const got = sanitizeShadowResult({ stepMs: 20, frames, words: [], durationMs: 20, levels }, 4);
  assert.ok(got);
  assert.deepEqual(got.frames, [0, 0, 0, 0, 0, 0, 0], 'a hole is a number, not undefined');
  assert.deepEqual(got.levels, [0], 'a hole in the loudness is 0');
});

test('sanitizeSpeechFaceCue: holes in a cue\'s levels/frames become 0 (a cue crossing IPC is dense)', () => {
  const levels = [0.5, 0.5];
  delete levels[1];
  const loud = sanitizeSpeechFaceCue({ kind: 'levels', key: 'r#0', aheadMs: 0, stepMs: 40, levels });
  assert.deepEqual(loud, { kind: 'levels', key: 'r#0', aheadMs: 0, stepMs: 40, levels: [0.5, 0] });
  const frames = [1, 0, 0, 0, 0, 0, 1];
  delete frames[6];
  const vowels = sanitizeSpeechFaceCue({ kind: 'vowels', key: 'r#0', aheadMs: 0, stepMs: 20, frames });
  assert.deepEqual(vowels, { kind: 'vowels', key: 'r#0', aheadMs: 0, stepMs: 20, frames: [1, 0, 0, 0, 0, 0, 0] });
});

// ---- F1: a preview must not take the one shadow engine from a reply ----

function fakeShadowEngine(delayMs: number): ShadowEngine {
  const pcm = new Float32Array(RATE * 0.2);
  for (let n = 0; n < pcm.length; n++) pcm[n] = Math.sin(n / 9) * 0.3;
  let closed = false;
  const answer: ShadowSound = { sampleRate: RATE, pcm, words: [] };
  return {
    get alive() { return !closed; },
    voices: async () => [{ name: HUIHUI, lang: 'zh-CN' }],
    say: () => new Promise(resolve => setTimeout(() => resolve(answer), delayMs)),
    close: () => { closed = true; },
  };
}

test('host: a preview asked while a reply\'s shadow is being made is refused; the reply still gets its lips (FAILS on the snapshot)', async () => {
  const engine = fakeShadowEngine(40);
  const host = new SystemShadowHost({ engine: () => engine, startTimeoutMs: 1000, sayTimeoutMs: 1000 });
  try {
    const reply = host.read({ ...part, text: '这是她正在念的一句很长的话。' });
    await new Promise(resolve => setTimeout(resolve, 5));
    const preview = host.read({ ...part, text: '试听', preview: true });
    const [replyResult, previewResult] = await Promise.all([reply, preview]);
    assert.ok(replyResult, 'the reply keeps its shadow (its mouth keeps the vowels and loudness)');
    assert.equal(previewResult, null, 'the preview gives way; its own mouth keeps the beat');
  } finally { host.dispose(); }
});

test('host: a reply still wins over a preview and over an older reply; a preview never clears a waiting reply', async () => {
  const engine = fakeShadowEngine(40);
  const host = new SystemShadowHost({ engine: () => engine, startTimeoutMs: 1000, sayTimeoutMs: 1000 });
  try {
    const firstReply = host.read({ ...part, text: '旧回复。' });
    const waitingReply = host.read({ ...part, text: '新回复。' });
    await new Promise(resolve => setTimeout(resolve, 5));
    const preview = host.read({ ...part, text: '试听', preview: true });
    const [older, newer, previewResult] = await Promise.all([firstReply, waitingReply, preview]);
    assert.equal(older, null, 'a newer reply supersedes an older one, as before');
    assert.ok(newer, 'the newer reply is answered');
    assert.equal(previewResult, null, 'and the preview did not cancel the waiting reply');
  } finally { host.dispose(); }
});

test('host: a newer preview still replaces an older preview (the one clicked last is heard)', async () => {
  const engine = fakeShadowEngine(40);
  const host = new SystemShadowHost({ engine: () => engine, startTimeoutMs: 1000, sayTimeoutMs: 1000 });
  try {
    const older = host.read({ ...part, text: '第一个试听。', preview: true });
    await new Promise(resolve => setTimeout(resolve, 5));
    const newer = host.read({ ...part, text: '第二个试听。', preview: true });
    const [olderResult, newerResult] = await Promise.all([older, newer]);
    assert.equal(olderResult, null, 'the older preview is no longer heard');
    assert.ok(newerResult, 'the preview clicked last gets its lips, not the beat');
  } finally { host.dispose(); }
});

test('sanitizeShadowRequest: preview is carried only as exactly true (FAILS on the snapshot for the true case)', () => {
  assert.deepEqual(sanitizeShadowRequest({ ...part, text: '试听', preview: true }), { ...part, text: '试听', preview: true });
  for (const odd of [false, 'true', 1, {}]) assert.deepEqual(sanitizeShadowRequest({ ...part, text: '试听', preview: odd }), { ...part, text: '试听' }, String(odd));
});

test('VoiceOutput: a preview\'s shadow request carries preview:true; a reply\'s does not (FAILS on the snapshot)', async t => {
  async function ask(preview: boolean) {
    const e = engine(t);
    e.synth.getVoices = () => [{ voiceURI: 'zh', lang: 'zh-CN', name: HUIHUI }] as SpeechSynthesisVoice[];
    const asked: ShadowRequest[] = [];
    const output = new VoiceOutput({
      getTtsConfig: () => ({ ...DEFAULT_TTS_CONFIG, provider: 'system' }), getVoiceConfig: () => voice,
      api: { async synthesizeSpeech() {}, async cancelSpeech() {}, onSpeechEvent: () => () => {}, async systemVoiceShadow(request: ShadowRequest) { asked.push(request); return shadowOf(20); } },
      onSpeaking: () => {}, onError: () => {}, createId: () => 'p-1', now: e.now, timers: e.timers,
      wait: ms => new Promise<void>(resolve => e.timers.set(resolve, ms)),
      createSystem: (onSpeaking, hooks) => new SpeechOutput(onSpeaking, { ...hooks, timers: e.timers, now: e.now }),
    });
    t.after(() => output.dispose());
    const done = preview ? output.preview('你好呀。') : output.speak('你好呀，我在这里。', voice, { replyId: 'r-1', segmentIndex: 0 });
    await e.advance(10);
    const utterance = e.queued.at(-1)!;
    e.start(utterance); await e.advance(100); e.end(utterance); await e.advance(400);
    await done.catch(() => {});
    return asked;
  }
  const preview = await ask(true), reply = await ask(false);
  assert.equal(preview[0]?.preview, true, 'the preview says so');
  const replyRequest = reply[0];
  assert.ok(replyRequest, 'the reply asked for a shadow');
  assert.equal('preview' in replyRequest, false, 'a reply is not a preview');
});

// ---- F3: a held shadow does not re-arm the pump ----

test('mouth: a word boundary during a feed hold does not re-arm the paused pump (FAILS on the snapshot)', async () => {
  let now = 0, sets = 0;
  const waited: (() => void)[] = [];
  const mouth = new SystemShadowMouth({
    ask: async () => shadowOf(300), emit: () => {}, now: () => now,
    timers: () => ({ set: callback => { sets++; waited.push(callback); return waited.length; }, clear: () => {} }),
  });
  mouth.track({ type: 'part', text: '你好', voice: HUIHUI, lang: 'zh-CN', rate: 1 });
  await new Promise(resolve => setImmediate(resolve));
  mouth.track({ type: 'start' });
  assert.equal(sets, 1, 'the start arms the pump');
  mouth.track({ type: 'pause' });
  assert.equal(sets, 1, 'the pause disarms it');
  mouth.track({ type: 'word', charIndex: 0, name: 'word' });
  assert.equal(sets, 1, 'a late word does not arm it again while held');
  mouth.track({ type: 'resume' });
  assert.equal(sets, 2, 'the resume arms it again');
  mouth.cut();
});

// ---- No fault found: lock the long-run chunking, shadowLevels' edges, the short sound and the hold's flag ----

test('mouth: a run longer than MAX_VOWEL_FRAMES is split with each chunk\'s loudness under its own frames', async () => {
  const frames = 1500, shadow = shadowOf(frames), runs: ShadowRun[] = [];
  const mouth = new SystemShadowMouth({
    ask: async () => shadow, emit: run => runs.push(run), now: () => 0,
    knobs: { ...SYSTEM_SHADOW, horizonMs: 60_000 }, timers: () => ({ set: () => 1, clear: () => {} }),
  });
  mouth.track({ type: 'part', text: '这是一段很长的影子。', voice: HUIHUI, lang: 'zh-CN', rate: 1 });
  await new Promise(resolve => setImmediate(resolve));
  mouth.track({ type: 'start' });
  assert.equal(runs.length, 3, '600 + 600 + 300 frames');
  assert.deepEqual(runs.map(run => run.frames.length / VOWEL_STRIDE), [600, 600, 300]);
  assert.deepEqual(runs.map(run => run.aheadMs), [0, 12_000, 24_000], 'each chunk starts where its frames do');
  for (const run of runs) {
    assert.equal(run.levels.length, run.frames.length / VOWEL_STRIDE);
    for (let n = 0; n < run.levels.length; n++) assert.equal(run.levels[n], run.frames[n * VOWEL_STRIDE], `chunk frame ${n}`);
  }
  // And with no loudness (a step-4 answer) the same run is vowels only, never an unpaired levels cue.
  const quiet: SpeechFaceCue[] = [];
  const old = new SystemShadowMouth({
    ask: async () => shadowOf(frames, false), emit: run => quiet.push(...shadowCues('s#0', run)), now: () => 0,
    knobs: { ...SYSTEM_SHADOW, horizonMs: 60_000 }, timers: () => ({ set: () => 1, clear: () => {} }),
  });
  old.track({ type: 'part', text: '这是一段很长的影子。', voice: HUIHUI, lang: 'zh-CN', rate: 1 });
  await new Promise(resolve => setImmediate(resolve));
  old.track({ type: 'start' });
  assert.equal(quiet.filter(cue => cue.kind === 'levels').length, 0);
  assert.deepEqual(quiet.filter(cue => cue.kind === 'vowels').map(cue => cue.kind === 'vowels' ? cue.frames.length / VOWEL_STRIDE : 0), [600, 600, 300]);
  mouth.cut(); old.cut();
});

test('shadowLevels: 8k..96k, NaN/Infinity samples, frameCount 0/negative/longer than the sound stay finite and bounded', () => {
  for (const rate of [8000, 16_000, 22_050, 24_000, 44_100, 48_000, 96_000]) {
    const pcm = new Float32Array(rate); pcm.fill(0.25);
    const levels = shadowLevels(pcm, rate, 50);
    assert.equal(levels.length, 50);
    assert.ok(levels.every(level => Number.isFinite(level) && level >= 0 && level <= 1), `${rate} Hz`);
    assert.ok(Math.abs(levels[25] - 0.25) < 1e-3, `${rate} Hz: the middle of a steady 0.25 sound`);
  }
  const odd = new Float32Array(4800); odd.fill(0.3); odd[1] = Number.NaN; odd[2] = Number.POSITIVE_INFINITY; odd[3] = Number.NEGATIVE_INFINITY;
  const levels = shadowLevels(odd, 24_000, 10);
  assert.equal(levels.length, 10);
  assert.ok(levels.every(Number.isFinite), 'a bad sample never poisons a whole window');
  assert.deepEqual(shadowLevels(new Float32Array(0), 24_000, 0), []);
  assert.deepEqual(shadowLevels(odd, 24_000, -2), []);
  assert.equal(shadowLevels(odd, 24_000, 50).length, 50, 'frames past the sound are silence, not a crash');
  assert.ok(shadowLevels(odd, 24_000, 50).slice(20).every(level => level === 0));
});

test('VoiceVowels.whole: no PCM, a sound shorter than its 40 ms step, and 22.05/48 kHz clips stay one number per step', () => {
  const none = new VoiceVowels(() => 0).whole('v', 'filler#a', new Float32Array(0), 30);
  assert.equal(none.filter(cue => cue.kind === 'levels').length, 0, 'no sound: no loudness');
  const short = new VoiceVowels(() => 0).whole('v', 'filler#short', new Float32Array(240).fill(0.2), 30);
  const shortLoud = short.find((cue): cue is Extract<SpeechFaceCue, { kind: 'levels' }> => cue.kind === 'levels')!;
  assert.deepEqual([shortLoud.stepMs, shortLoud.levels.length], [40, 1], '10 ms: one 40 ms step');
  for (const rate of [22_050, 24_000, 48_000]) {
    const vowels = new VoiceVowels(() => 0, rate);
    const clip = new Float32Array(Math.round(rate * 0.1)); clip.fill(0.2); // 0.1 s: 2.5 steps
    const cues = vowels.whole('v', 'filler#b', clip, 30);
    const loud = cues.find((cue): cue is Extract<SpeechFaceCue, { kind: 'levels' }> => cue.kind === 'levels');
    assert.ok(loud, `${rate} Hz: the short sound still sends its loudness`);
    assert.equal(loud.stepMs, 40);
    assert.equal(loud.levels.length, Math.ceil(clip.length / (rate * 0.04)), `${rate} Hz: one number per 40 ms`);
    assert.ok(loud.levels.every(level => Number.isFinite(level) && level >= 0 && level <= 1));
  }
});

test('mouthOnly: only exactly true is marked; an object/array/string is a plain levels cue (the stage may read it, never a false mouth-only)', () => {
  const plain = { kind: 'levels', key: 'r#0', aheadMs: 0, stepMs: 40, levels: [0.2] };
  for (const odd of ['true', 1, false, null, {}, [], 0]) assert.deepEqual(sanitizeSpeechFaceCue({ ...plain, mouthOnly: odd }), plain, String(odd));
  assert.deepEqual(sanitizeSpeechFaceCue({ ...plain, mouthOnly: true }), { ...plain, mouthOnly: true });
});

test('hold: loudness added after the hold goes out again with its flag; a stop drops it', () => {
  const timeline = new CueTimeline();
  timeline.hold(90, 0); // cut at 90 ms, while held
  timeline.add({ kind: 'levels', key: 'r#0', aheadMs: 200, stepMs: 40, levels: [0.4, 0.5], mouthOnly: true }, 0);
  const back = timeline.resume(1000, 0)!;
  assert.ok(back.cues.length > 0);
  assert.ok(back.cues.every(cue => cue.kind === 'levels' && cue.mouthOnly === true), 'the flag survives the hold/resume');
  timeline.clear();
  assert.equal(timeline.due(2000).length, 0, 'a stop sends nothing later');
});
