/**
 * I-286 step 4: the system voice's shadow, window side. Where the frames fall (./align.ts: the start, then the smallest of the last word
 * readings; a feed pause holds and the resume shifts), what goes out and when (SystemShadowMouth: nothing without a well-formed shadow for
 * the utterance being heard), the facts SpeechOutput gives (and that a failing listener never touches the speech), VoiceOutput: with no
 * shadow her face gets exactly the cues of before, and the call filler in the system voice.
 */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import type { ShadowRequest, ShadowResult } from '../shared/voice/system-shadow';
import { ShadowAligner, SYSTEM_SHADOW, SystemShadowMouth, type ShadowRun } from '../src/voice/system-shadow';
import { SpeechOutput, type SystemSpeechTrack } from '../src/voice/speech';
import { VoiceOutput } from '../src/voice/VoiceOutput';
import type { SpeechFaceCue } from '../src/voice/speech-face/cues';
import { CallControls } from '../src/voice/voice-call/call-controls';
import { engine, type Utterance } from './helpers/r02-speech-engine';
import { until as waitUntil } from './helpers/until';

const HUIHUI = 'Microsoft Huihui - Chinese (Simplified, PRC)';
/** A shadow of `frames` 20 ms frames (frame n's first number is n/1000, to find it again; its loudness the same marker) and word marks. */
function shadow(frames: number, words: number[] = [], loud = true): ShadowResult {
  const out: number[] = [], levels: number[] = [];
  for (let n = 0; n < frames; n++) { out.push(n / 1000, 0, 0, 0, 0, 0, 1); if (loud) levels.push(n / 1000); }
  return { stepMs: 20, frames: out, words, durationMs: frames * 20, levels };
}
type Levels = Extract<SpeechFaceCue, { kind: 'levels' }>;
type Vowels = Extract<SpeechFaceCue, { kind: 'vowels' }>;
/** I-286 step 5: each vowels cue goes with a mouth-only levels cue of the same frames (same key, time and step; the loudness of each frame). */
function assertPaired(faces: SpeechFaceCue[]) {
  const vowels = faces.filter((cue): cue is Vowels => cue.kind === 'vowels');
  const loud = faces.filter((cue): cue is Levels => cue.kind === 'levels' && cue.mouthOnly === true);
  assert.equal(loud.length, vowels.length, 'one loudness cue per vowels cue');
  vowels.forEach((v, i) => {
    const l = loud[i];
    assert.deepEqual([l.key, l.aheadMs, l.stepMs], [v.key, v.aheadMs, v.stepMs]);
    assert.deepEqual(l.levels, v.frames.filter((_, k) => k % 7 === 0), 'the loudness of the same frames');
  });
}
/** Which shadow frame a run's frame k is (by the marker). */
const frameOf = (run: ShadowRun, k = 0) => Math.round(run.frames[k * 7] * 1000);

test('aligner: from the start the frames go out a horizon ahead, a stretch at a time, never twice when nothing moved', () => {
  const a = new ShadowAligner();
  a.setShadow(shadow(150), 10);
  assert.deepEqual(a.due(0), [], 'nothing before the start');
  a.start(1000);
  const [first] = a.due(1000);
  assert.equal(first.aheadMs, 0); assert.equal(frameOf(first), 0);
  assert.equal(first.frames.length / 7, SYSTEM_SHADOW.horizonMs / 20, 'one horizon');
  assert.deepEqual(first.levels, first.frames.filter((_, k) => k % 7 === 0), 'the loudness of the same frames (I-286 step 5)');
  const [next] = a.due(1250);
  assert.equal(frameOf(next), 60, 'continues where the last stretch ended');
  assert.equal(next.aheadMs, 1000 + 60 * 20 - 1250);
  assert.deepEqual(next.levels, next.frames.filter((_, k) => k % 7 === 0));
  assert.deepEqual(a.due(1250), [], 'nothing new');
  a.due(2000);
  const tail = a.due(3000);
  assert.equal(frameOf(tail[0]) + tail[0].frames.length / 7, 150, 'up to the last frame and no further');
});

test('aligner: each word boundary is a reading of the gap; the smallest of the last few wins (the browser reports late, never early)', () => {
  const a = new ShadowAligner();
  a.setShadow(shadow(150, [0, 1, 0, 3, 4, 500, 6, 7, 1000, 8, 9, 1500]), 10);
  a.start(1000);
  a.due(1000);
  a.word(1080, 0); // the engine's first word 80 ms after its start event
  assert.equal(a.offset, 1080, 'the first reading replaces the start');
  a.word(1620, 3); // reported 40 ms late
  assert.equal(a.offset, 1080, 'a late report does not drag the vowels late');
  a.word(2060, 6); // reported a little earlier than the first reading says: the sound is earlier than thought
  assert.equal(a.offset, 1060);
  const [moved] = a.due(2100);
  assert.equal(moved.aheadMs + 2100, 1060 + frameOf(moved) * 20, 'frames re-timed with the new gap');
  assert.ok(frameOf(moved) * 20 <= 2100 - 1060 - SYSTEM_SHADOW.backMs + 20, 'from just behind the sound: what is to come replaces the old copy');
  a.word(2600, 5); // not a word start in the shadow: no reading
  assert.equal(a.offset, 1060);
  a.word(Number.NaN, 8);
  assert.equal(a.offset, 1060);
});

test('aligner: a held voice sends nothing; the resume shifts the gap by the pause and the words after it set it again', () => {
  const a = new ShadowAligner();
  a.setShadow(shadow(200, [0, 1, 0, 3, 4, 500, 6, 7, 2000]), 10);
  a.start(0); a.due(0);
  a.hold(800);
  assert.deepEqual(a.due(1500), [], 'held: nothing goes out');
  a.word(1600, 3);
  assert.equal(a.offset, 0, 'no reading while held');
  a.resume(2800);
  assert.equal(a.offset, 2000, 'two seconds later');
  const [run] = a.due(2800);
  assert.equal(run.aheadMs + 2800, 2000 + frameOf(run) * 20);
  a.word(4010, 6);
  assert.equal(a.offset, 2010, 'the first word after the resume is the only reading');
});

test('aligner: without word marks (macOS) a boundary is placed by the share of characters said, inside the voiced stretch', () => {
  const s = shadow(100);
  for (let n = 0; n < 10; n++) s.frames[n * 7 + 5] = 1; // the first 200 ms are shut lips (silence)
  const a = new ShadowAligner();
  a.setShadow(s, 10);
  a.start(0);
  a.word(1100, 5); // half the text: frame 10 + 45 = 55 → 1100 ms
  assert.equal(a.offset, 0);
  a.word(Number.NaN, 5);
  a.word(500, 12); // outside the text
  assert.equal(a.offset, 0);
});

/** A SystemShadowMouth on a manual clock. */
function mouth(ask: (request: ShadowRequest) => Promise<unknown>, knobs = SYSTEM_SHADOW) {
  let now = 0;
  const due: { at: number; callback: () => void; id: number }[] = [];
  let ids = 0;
  const runs: ShadowRun[] = [], asked: ShadowRequest[] = [];
  const m = new SystemShadowMouth({
    ask: request => { asked.push(request); return ask(request); }, emit: run => runs.push(run), now: () => now, knobs,
    timers: () => ({ set: (callback, ms) => { due.push({ at: now + ms, callback, id: ++ids }); return ids; }, clear: h => { const i = due.findIndex(d => d.id === h); if (i >= 0) due.splice(i, 1); } }),
  });
  const flush = () => new Promise(resolve => setImmediate(resolve));
  return {
    m, runs, asked, flush,
    async advance(ms: number) { const end = now + ms; for (;;) { due.sort((x, y) => x.at - y.at); const next = due[0]; if (!next || next.at > end) break; due.shift(); now = next.at; next.callback(); } now = end; await flush(); },
  };
}
const part = (text = '你好呀，在吗？'): SystemSpeechTrack => ({ type: 'part', text, voice: HUIHUI, lang: 'zh-CN', rate: 1 });

test('mouth: a shadow here before the start goes out at the start; then a stretch at each pump until the end', async () => {
  const h = mouth(async () => shadow(200, [0, 2, 0]));
  h.m.track(part()); await h.flush();
  assert.deepEqual(h.asked, [{ voice: HUIHUI, lang: 'zh-CN', rate: 1, text: '你好呀，在吗？' }]);
  assert.equal(h.runs.length, 0, 'nothing before the sound');
  h.m.track({ type: 'start' });
  assert.equal(h.runs.length, 1); assert.equal(h.runs[0].aheadMs, 0);
  await h.advance(SYSTEM_SHADOW.pumpMs);
  assert.equal(h.runs.length, 2, 'the next stretch');
  h.m.track({ type: 'end' });
  await h.advance(2000);
  assert.equal(h.runs.length, 2, 'ended: nothing more');
});

test('mouth: no shadow, a failed or malformed one, a long text or the knob off: nothing goes out and the speech is never touched', async () => {
  const cases: [string, (r: ShadowRequest) => Promise<unknown>, SystemSpeechTrack, typeof SYSTEM_SHADOW?][] = [
    ['none', async () => null, part()],
    ['rejected', () => Promise.reject(new Error('x')), part()],
    ['thrown', () => { throw new Error('sync'); }, part()],
    ['malformed', async () => ({ stepMs: 20, frames: [1, 2, 3], words: [], durationMs: 1 }), part()],
    ['marks beyond the text', async () => shadow(10, [0, 99, 0]), part()],
    ['no voice', async () => shadow(10), { type: 'part', text: '你好', voice: null, lang: 'zh-CN', rate: 1 }],
    ['too long', async () => shadow(10), part('长'.repeat(201))],
    ['off', async () => shadow(10), part(), { ...SYSTEM_SHADOW, enabled: false }],
  ];
  for (const [name, ask, fact, knobs] of cases) {
    const h = mouth(ask, knobs);
    assert.doesNotThrow(() => { h.m.track(fact); h.m.track({ type: 'start' }); h.m.track({ type: 'word', charIndex: 0, name: 'word' }); }, name);
    await h.flush(); await h.advance(1000);
    assert.equal(h.runs.length, 0, name);
  }
});

test('mouth: a shadow that comes after its utterance ended, or after the next began, is dropped; a late one starts from now', async () => {
  let answer!: (value: unknown) => void;
  const h = mouth(() => new Promise(resolve => { answer = resolve; }));
  h.m.track(part('第一句。')); h.m.track({ type: 'start' });
  const first = answer;
  h.m.track(part('第二句。'));
  first(shadow(100)); await h.flush();
  assert.equal(h.runs.length, 0, 'the first sentence\'s shadow never times the second');
  h.m.track({ type: 'start' });
  await h.advance(500);
  answer(shadow(100)); await h.flush();
  assert.equal(h.runs.length, 1);
  assert.equal(frameOf(h.runs[0]), Math.floor((500 - SYSTEM_SHADOW.backMs) / 20), 'late: from just behind the sound, not its beginning');
  h.m.track({ type: 'end' });
  let after!: (value: unknown) => void;
  const g = mouth(() => new Promise(resolve => { after = resolve; }));
  g.m.track(part()); g.m.track({ type: 'start' }); g.m.track({ type: 'end' });
  after(shadow(100)); await g.flush();
  assert.equal(g.runs.length, 0, 'ended before it came: dropped');
});

test('mouth: the sentence boundary is not a word; a feed pause stops the pump and the resume re-times', async () => {
  const h = mouth(async () => shadow(300, [0, 1, 0, 2, 3, 400]));
  h.m.track(part()); await h.flush();
  h.m.track({ type: 'start' });
  h.m.track({ type: 'word', charIndex: 0, name: 'sentence' });
  await h.advance(400);
  h.m.track({ type: 'word', charIndex: 2, name: 'word' }); // on time
  const before = h.runs.length;
  h.m.track({ type: 'pause' });
  await h.advance(3000);
  assert.equal(h.runs.length, before, 'held: nothing goes out');
  h.m.track({ type: 'resume' });
  const run = h.runs.at(-1)!;
  assert.ok(h.runs.length > before);
  assert.equal(run.aheadMs + 3400, 3000 + frameOf(run) * 20, 'the rest is three seconds later');
});

test('SpeechOutput tells the shadow the facts of each utterance, and a throwing listener changes nothing of the speech', async t => {
  async function run(onTrack?: (fact: SystemSpeechTrack) => void) {
    const e = engine(t);
    e.synth.getVoices = () => [{ voiceURI: 'zh', lang: 'zh-CN', name: HUIHUI }] as SpeechSynthesisVoice[];
    const speaking: boolean[] = [];
    const output = new SpeechOutput(value => speaking.push(value), { timers: e.timers, now: e.now, onTrack });
    const done = output.speak('你好呀。我在。', { ...DEFAULT_SETTINGS.voice, enabled: true, voiceURI: 'zh', rate: 1.5, volume: 1 });
    await e.advance(10);
    const u = e.queued[0] as Utterance & { onboundary: ((event?: unknown) => void) | null };
    e.start(u); await e.advance(50);
    u.onboundary?.({ charIndex: 0, name: 'sentence' }); u.onboundary?.({ charIndex: 4, name: 'word' });
    await e.advance(50);
    e.end(u); await e.advance(400);
    await done;
    return { log: e.log, speaking };
  }
  const facts: SystemSpeechTrack[] = [];
  const heard = await run(fact => facts.push(fact));
  assert.deepEqual(facts, [
    { type: 'part', text: '你好呀。我在。', voice: HUIHUI, lang: 'zh-CN', rate: 1.5 },
    { type: 'start' }, { type: 'word', charIndex: 0, name: 'sentence' }, { type: 'word', charIndex: 4, name: 'word' }, { type: 'end' },
  ]);
  const plain = await run();
  const listenerError = new Error('listener');
  const attempted: SystemSpeechTrack[] = [];
  const throwing = await run(fact => { attempted.push(fact); throw listenerError; }).catch(error => {
    if (error !== listenerError) throw error;
    assert.fail(`the shadow listener's error escaped during ${attempted.at(-1)?.type} and interrupted speech`);
  });
  assert.deepEqual(attempted, facts, 'a listener failure must not suppress later speech facts');
  assert.deepEqual(heard, plain); assert.deepEqual(throwing, plain, 'the same engine calls and the same speaking facts');
});

/** VoiceOutput in the system voice on the fake engine; `shadowApi`: what api.systemVoiceShadow is (absent: none). */
async function systemReading(t: TestContext, shadowApi?: (request: ShadowRequest) => Promise<unknown>, preview = false) {
  const e = engine(t);
  e.synth.getVoices = () => [{ voiceURI: 'zh', lang: 'zh-CN', name: HUIHUI }] as SpeechSynthesisVoice[];
  const faces: SpeechFaceCue[] = [];
  const voice = { ...DEFAULT_SETTINGS.voice, enabled: true, voiceURI: 'zh', rate: 1 };
  const output = new VoiceOutput({
    getTtsConfig: () => ({ ...DEFAULT_TTS_CONFIG, provider: 'system' }), getVoiceConfig: () => voice,
    api: { async synthesizeSpeech() {}, async cancelSpeech() {}, onSpeechEvent: () => () => {}, ...(shadowApi ? { systemVoiceShadow: shadowApi } : {}) },
    onSpeaking: () => {}, onError: () => {}, onSpeechFace: cue => faces.push(cue), createId: () => 'p-1', now: e.now, timers: e.timers,
    wait: ms => new Promise<void>(resolve => e.timers.set(resolve, ms)),
    createSystem: (onSpeaking, hooks) => new SpeechOutput(onSpeaking, { ...hooks, timers: e.timers, now: e.now }),
  });
  t.after(() => output.dispose());
  const done = preview ? output.preview('你好呀。') : output.speak('你好呀，我在这里。', voice, { replyId: 'r-1', segmentIndex: 0 });
  await e.advance(10);
  const u = e.queued.at(-1) as Utterance & { onboundary: ((event?: unknown) => void) | null };
  e.start(u); await e.advance(300);
  u.onboundary?.({ charIndex: 4, name: 'word' }); await e.advance(700);
  e.end(u); await e.advance(400);
  await done.catch(() => {});
  return faces;
}

test('VoiceOutput: with no shadow (none, failed, too slow, absent) her face gets exactly the cues of before', async t => {
  const before = await systemReading(t);
  assert.ok(before.some(cue => cue.kind === 'start'));
  assert.equal(before.filter(cue => cue.kind === 'vowels').length, 0);
  for (const api of [async () => null, () => Promise.reject(new Error('x')), () => new Promise<unknown>(() => {}), async () => ({ broken: true })])
    assert.deepEqual(await systemReading(t, api), before);
});

test('VoiceOutput: with the shadow, the same cues plus vowels under the sentence\'s key', async t => {
  const before = await systemReading(t);
  const asked: ShadowRequest[] = [];
  const faces = await systemReading(t, async request => { asked.push(request); return shadow(150, [0, 2, 0, 4, 8, 400]); });
  assert.deepEqual(asked, [{ voice: HUIHUI, lang: 'zh-CN', rate: 1, text: '你好呀，我在这里。' }]);
  const vowels = faces.filter((cue): cue is Extract<SpeechFaceCue, { kind: 'vowels' }> => cue.kind === 'vowels');
  assert.ok(vowels.length >= 2, 'a stretch at the start and more as she speaks');
  assert.ok(vowels.every(cue => cue.key === 'r-1#0'));
  assertPaired(faces);
  assert.deepEqual(faces.filter(cue => cue.kind !== 'vowels' && !(cue.kind === 'levels' && cue.mouthOnly)), before, 'every other cue as before');
  const quiet = await systemReading(t, async () => shadow(150, [0, 2, 0, 4, 8, 400], false));
  assert.equal(quiet.filter(cue => cue.kind === 'levels' && cue.mouthOnly).length, 0, 'a shadow without loudness: vowels only (step 4)');
  assert.ok(quiet.some(cue => cue.kind === 'vowels'));
});

test('VoiceOutput: a preview in the system voice sends its vowels and their loudness for her mouth only, nothing else, to her face', async t => {
  assert.deepEqual((await systemReading(t, undefined, true)).map(cue => cue.kind), ['begin', 'stop'], 'a preview sent nothing but its mouth-only beginning and, when it played out, its own keyed end (2026-12-19, T-1601)');
  const faces = await systemReading(t, async () => shadow(100, [0, 1, 0]), true);
  assert.ok(faces.length > 0 && faces.every(cue => cue.kind === 'begin' || cue.kind === 'stop' || cue.kind === 'vowels' || (cue.kind === 'levels' && cue.mouthOnly === true)));
  assertPaired(faces);
});

test('a call filler in the system voice: its vowels from the engine\'s start; without the shadow, none', async () => {
  for (const withShadow of [true, false]) {
    const g = globalThis as Record<string, unknown>, saved = { u: g.SpeechSynthesisUtterance, s: g.speechSynthesis };
    const spoken: { text: string; onstart?: () => void; onend?: () => void }[] = [];
    g.SpeechSynthesisUtterance = class { voice: unknown = null; lang = ''; rate = 1; volume = 1; onstart?: () => void; onend?: () => void; onerror?: () => void; constructor(readonly text: string) {} };
    g.speechSynthesis = { getVoices: () => [{ voiceURI: 'zh', lang: 'zh-CN', name: HUIHUI, default: true }], speak: (u: { text: string }) => { spoken.push(u); }, cancel: () => {} };
    const faces: SpeechFaceCue[] = [], asked: ShadowRequest[] = [];
    let hangUp = () => {};
    const view = { on: true, owner: 'controls', since: 1, ended: null, fillers: { provider: 'system', paid: false, ready: true, missing: 0, voiceKey: 'k' } };
    try {
      const controls = new CallControls({
        windowKind: 'controls',
        api: {
          getVoiceCall: async () => view as never, setVoiceCall: async () => view as never, onVoiceCall: callback => { hangUp = () => callback({ ...view, on: false, ended: 'user' } as never); return () => {}; },
          voiceCallFiller: async () => ({ id: 'oh', delayMs: 0, voiceKey: undefined }), voiceCallFillerClips: async () => null, prepareVoiceCallFillers: async () => ({ generated: 0, failed: 0 }),
          noteJournalFact: async () => undefined,
          ...(withShadow ? { systemVoiceShadow: async (request: ShadowRequest) => { asked.push(request); return shadow(40); } } : {}),
        },
        audio: { acquire: async () => { throw new Error('no audio in this test'); }, sinkChanged() {} } as never,
        voice: () => ({ enabled: true, rate: 1, volume: 1, voiceURI: 'zh' }) as never,
        media: () => ({ setCall: () => {}, setEchoGuard: () => {} }),
        replyBusy: () => false, notify: () => {}, mouth: () => {}, speechFace: cue => faces.push(cue),
      });
      await controls.init(null);
      controls.heard({ type: 'pause', quietMs: 0 } as never);
      await waitUntil(() => spoken.length);
      await new Promise(resolve => setTimeout(resolve, 10));
      assert.equal(faces.length, 0, 'nothing before the sound');
      spoken[0].onstart!();
      const vowels = faces.filter(cue => cue.kind === 'vowels');
      if (withShadow) {
        assert.equal(asked[0]?.text, spoken[0].text); assert.equal(asked[0]?.voice, HUIHUI);
        assert.ok(vowels.length > 0 && vowels.every(cue => cue.kind === 'vowels' && cue.key === 'filler#oh'));
        assertPaired(faces);
        assert.ok(faces.every(cue => cue.kind === 'vowels' || (cue.kind === 'levels' && cue.mouthOnly === true)), 'a filler moves her mouth only');
      } else assert.equal(faces.length, 0);
      spoken[0].onend!();
      hangUp();
    } finally { g.SpeechSynthesisUtterance = saved.u; g.speechSynthesis = saved.s; }
  }
});
