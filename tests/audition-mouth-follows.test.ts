/**
 * 2026-12-19 (Codex T-1529, T-1528, T-1518; docs/claude/2026-12-19-audition-mouth-and-stale-start.md): after a reply was read aloud (by
 * this window or the other), a voice audition in the control window played while her mouth kept the reply's track: shut in frames 54-83
 * (every weight 0), or open on nothing. An audition that brought no loudness never opened the mouth at all. Now an audition tells her
 * mouth that it begins ('begin', before its first data), whatever came before, in either order of the two windows.
 */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import type { ShadowRequest, ShadowResult } from '../shared/voice/system-shadow';
import { sanitizeSpeechFaceCue, type SpeechFaceCue } from '../shared/voice/speech-face-cue';
import { UnboundMouth } from '../src/unbound/mouth';
import { WindowStageFace } from '../src/unbound/window-mode/window-stage-face';
import { ShownSentence } from '../shared/behaviors/part-mix/closed-mouth';
import { SpeechOutput } from '../src/voice/speech';
import { VoiceOutput } from '../src/voice/VoiceOutput';
import { engine, type Utterance } from './helpers/r02-speech-engine';

const HZ = 60, DT = 1 / HZ;
let NOW = 0;
type Kind = 'single' | 'five';
const make = (kind: Kind) => {
  const influences = [0, 0, 0, 0, 0];
  const mouth = kind === 'single' ? new UnboundMouth(influences, 0, {}, { clock: () => NOW, seed: 1 })
    : new UnboundMouth(influences, 0, { i: 1, u: 2, e: 3, o: 4 }, { clock: () => NOW, seed: 1 });
  return { influences, mouth };
};
function run(mouth: UnboundMouth, seconds: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < Math.round(seconds * HZ); i++) { NOW += DT; mouth.restore(); mouth.apply(DT); out.push(mouth.open); }
  return out;
}
const levels = (key: string, ms: number, value: number, aheadMs = 0) => ({ kind: 'levels', key, aheadMs, stepMs: 40, levels: new Array(Math.round(ms / 40)).fill(value) });
const tone = (key: string, ms: number, aheadMs = 0) => ({ kind: 'levels', key, aheadMs, stepMs: 40, levels: Array.from({ length: Math.round(ms / 40) }, (_, n) => (n % 6 < 3 ? 0.25 : 0.04)) });
const max = (v: readonly number[]) => Math.max(...v);

/** A reply of 0.4 s read aloud (it ends on its own, no stop), then `gap` seconds of nothing, then the audition's cues. */
function afterReply(kind: Kind, gap: number, begin: boolean, data: 'loud' | 'zero' | 'none') {
  NOW = 0;
  const { mouth } = make(kind);
  mouth.speaking(true);
  mouth.voiceCue({ kind: 'start', key: 'r1#0', text: 'x', voiced: true });
  mouth.voiceCue(tone('r1#0', 400));
  run(mouth, 0.4); mouth.speaking(false);
  run(mouth, gap);
  if (begin) mouth.voiceCue({ kind: 'begin', key: 'preview:p1#0' });
  if (data === 'loud') mouth.voiceCue(tone('preview:p1#0', 1500));
  if (data === 'zero') mouth.voiceCue(levels('preview:p1#0', 1500, 0));
  mouth.speaking(true);
  return mouth;
}

for (const kind of ['single', 'five'] as const) for (const gap of [0.7, 1.5]) {
  test(`${kind} mouth, audition ${gap}s after a reply: the new voice's loudness opens the lips`, () => {
    const mouth = afterReply(kind, gap, true, 'loud');
    const open = run(mouth, 1.2);
    assert.ok(max(open) > 0.5, `opens on the audition's syllables: ${max(open)}`);
    assert.equal(mouth.lastReading.source, 'voice');
    assert.ok(Math.min(...open.slice(10)) < 0.2, 'and still closes between syllables');
  });
  test(`${kind} mouth, audition ${gap}s after a reply with no loudness: the beat opens the lips`, () => {
    const mouth = afterReply(kind, gap, true, 'none');
    const open = run(mouth, 0.4); // inside the 1.2 s the reply's last level still counts as "voiced"
    assert.ok(max(open) > 0.2, `the beat, not the reply's silence: ${max(open)}`);
    assert.equal(mouth.lastReading.source, 'beat');
  });
  test(`${kind} mouth, audition ${gap}s after a reply with explicitly zero loudness: the lips stay shut`, () => {
    const mouth = afterReply(kind, gap, true, 'zero');
    assert.ok(max(run(mouth, 1.2)) < 0.01);
  });
}

test('an audition after another audition: the second one is followed, in either window order', () => {
  NOW = 0;
  const { mouth } = make('single');
  mouth.speaking(true);
  mouth.voiceCue({ kind: 'begin', key: 'preview:a#0' }); mouth.voiceCue(levels('preview:a#0', 800, 0));
  assert.ok(max(run(mouth, 0.5)) < 0.01, 'the first audition is explicit silence');
  mouth.voiceCue({ kind: 'begin', key: 'preview:b#0' }); mouth.voiceCue(tone('preview:b#0', 1200));
  assert.ok(max(run(mouth, 0.6)) > 0.5, 'the second brings loudness');
  mouth.voiceCue({ kind: 'begin', key: 'preview:c#0' });
  assert.ok(max(run(mouth, 0.6)) > 0.2, 'the third brings none: the beat');
});

test('a late stop does not shut the audition: the old reading\'s keyed stop, and an unkeyed stop from a reading', () => {
  const mouth = afterReply('single', 0.7, true, 'loud');
  run(mouth, 0.3);
  mouth.voiceCue({ kind: 'stop', key: 'r1#0' });
  mouth.voiceCue({ kind: 'stop' });
  assert.ok(max(run(mouth, 0.9)) > 0.5, 'the audition keeps its lips');
});

test('a late unkeyed stop does not clear an audition that is explicitly silent into the beat', () => {
  const mouth = afterReply('single', 0.7, true, 'zero');
  run(mouth, 0.2);
  mouth.voiceCue({ kind: 'stop' });
  assert.ok(max(run(mouth, 0.6)) < 0.01, 'still the audition\'s own silence, not the beat');
});

test('a reply that still sounds keeps its lips when an audition is relayed from the other window (I286-S4 stays)', () => {
  NOW = 0;
  const { mouth } = make('single');
  mouth.speaking(true);
  mouth.voiceCue({ kind: 'start', key: 'r2#0', text: 'x', voiced: true });
  mouth.voiceCue(levels('r2#0', 3000, 0));
  run(mouth, 0.5);
  mouth.voiceCue({ kind: 'begin', key: 'preview:p2#0' }); mouth.voiceCue(tone('preview:p2#0', 1000));
  assert.ok(max(run(mouth, 0.8)) < 0.01, 'the reply\'s silence is still followed');
});

test('a model without a mouth takes the cue without trouble', () => {
  const mesh = { morphTargetDictionary: {}, morphTargetInfluences: [] } as unknown as Parameters<typeof UnboundMouth.forMesh>[0];
  const none = UnboundMouth.forMesh(mesh);
  const stage = { face: { speechCue() {} }, body: { mouth: none }, pace: { wake() {} }, shownSentence: new ShownSentence() };
  assert.doesNotThrow(() => WindowStageFace.prototype.speechFaceCue.call(stage as never, { kind: 'begin', key: 'preview:p#0' }));
});

test('the begin cue is well-formed or nothing', () => {
  assert.deepEqual(sanitizeSpeechFaceCue({ kind: 'begin', key: 'preview:p#0', extra: 1 }), { kind: 'begin', key: 'preview:p#0' });
  assert.equal(sanitizeSpeechFaceCue({ kind: 'begin' }), null);
  assert.equal(sanitizeSpeechFaceCue({ kind: 'begin', key: 'x'.repeat(201) }), null);
});

const HUIHUI = 'Microsoft Huihui - Chinese (Simplified, PRC)';
function shadow(frames: number): ShadowResult {
  const out: number[] = [];
  for (let n = 0; n < frames; n++) out.push(n / 1000, 0, 0, 0, 0, 0, 1);
  return { stepMs: 20, frames: out, words: [], durationMs: frames * 20, levels: [] };
}
/** A system voice on the fake engine: the speech-face cues of a preview or a reply, with or without the silent shadow. */
async function faces(t: TestContext, preview: boolean, withShadow: boolean): Promise<SpeechFaceCue[]> {
  const e = engine(t);
  e.synth.getVoices = () => [{ voiceURI: 'zh', lang: 'zh-CN', name: HUIHUI }] as SpeechSynthesisVoice[];
  const out: SpeechFaceCue[] = [];
  const voice = { ...DEFAULT_SETTINGS.voice, enabled: true, voiceURI: 'zh', rate: 1 };
  const output = new VoiceOutput({
    getTtsConfig: () => ({ ...DEFAULT_TTS_CONFIG, provider: 'system' }), getVoiceConfig: () => voice,
    api: { async synthesizeSpeech() {}, async cancelSpeech() {}, onSpeechEvent: () => () => {}, async systemVoiceShadow(_r: ShadowRequest) { return withShadow ? shadow(100) : null; } },
    onSpeaking: () => {}, onError: () => {}, onSpeechFace: cue => out.push(cue),
    createId: () => 'p-1', now: e.now, timers: e.timers,
    wait: ms => new Promise<void>(resolve => e.timers.set(resolve, ms)),
    createSystem: (onSpeaking, hooks) => new SpeechOutput(onSpeaking, { ...hooks, timers: e.timers, now: e.now }),
  });
  t.after(() => output.dispose());
  const done = preview ? output.preview('你好呀。') : output.speak('你好呀，我在这里。', voice, { replyId: 'r-1', segmentIndex: 0 });
  await e.advance(10);
  const u = e.queued.at(-1) as Utterance;
  e.start(u); await e.advance(300);
  e.end(u); await e.advance(400);
  await done.catch(() => {});
  return out;
}

test('a system-voice audition announces itself once, before its first data; with no shadow it still announces itself', async t => {
  for (const withShadow of [true, false]) {
    const cues = await faces(t, true, withShadow);
    const begins = cues.filter(c => c.kind === 'begin');
    assert.equal(begins.length, 1, `shadow ${withShadow}: one begin`);
    assert.equal((begins[0] as { key: string }).key, 'preview:p-1#0');
    const firstData = cues.findIndex(c => c.kind === 'levels' || c.kind === 'vowels');
    if (withShadow) assert.ok(firstData > cues.indexOf(begins[0]!), 'begin comes before the first data');
    else assert.equal(firstData, -1);
  }
});

test('a reply never sends a begin', async t => {
  assert.equal((await faces(t, false, true)).filter(c => c.kind === 'begin').length, 0);
});
