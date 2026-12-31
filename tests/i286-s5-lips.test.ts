/**
 * I-286 step 5 (docs/claude/2026-12-08-i286-lipsync-plan.md, 「第 5 步」): seen in the real render, the system voice's lips stayed open
 * through a phrase and only changed shape: the shadow sent vowels but no loudness, so on the beat the opening was 1 - closedness alone. Now
 * every vowel-only path also sends its loudness for her mouth only (`mouthOnly` levels): the shadow, a cloud preview, a call's short sound.
 * Checked here: the flag survives the checker and the timeline; the stage's accents never read such levels (I-073 unchanged); and her
 * mouth opens and closes per syllable with them where it held open without.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { sanitizeSpeechFaceCue, type SpeechFaceCue } from '../shared/voice/speech-face-cue';
import { CueTimeline, SpeechFaceSender } from '../src/voice/face-timeline';
import { VoiceVowels } from '../src/voice/voice-vowels';
import { SpeechFace } from '../src/voice/speech-face/layer';
import { VoiceMouthDrive } from '../src/unbound/voice-mouth';
import { fiveVowels, RATE } from './helpers/synthetic-vowels';

type Levels = Extract<SpeechFaceCue, { kind: 'levels' }>;

test('the checker keeps mouthOnly only as true; a plain levels cue stays as it was', () => {
  const plain = { kind: 'levels', key: 'r#0', aheadMs: 0, stepMs: 40, levels: [0.2] };
  assert.deepEqual(sanitizeSpeechFaceCue({ ...plain, mouthOnly: true }), { ...plain, mouthOnly: true });
  assert.deepEqual(sanitizeSpeechFaceCue(plain), plain);
  for (const odd of ['yes', 1, false, null]) assert.deepEqual(sanitizeSpeechFaceCue({ ...plain, mouthOnly: odd }), plain, String(odd));
});

test('the timeline keeps the flag, also for the part a hold kept back', () => {
  const tl = new CueTimeline();
  const [out] = tl.add({ kind: 'levels', key: 'r#0', aheadMs: 0, stepMs: 40, levels: [0.1, 0.2, 0.3, 0.4, 0.5], mouthOnly: true }, 0);
  assert.equal((out as Levels).mouthOnly, true);
  tl.add({ kind: 'levels', key: 'r#0', aheadMs: 200, stepMs: 40, levels: [0.6], mouthOnly: true }, 0);
  tl.hold(90, 10);
  const back = tl.resume(3_000, 50)!;
  assert.ok(back.cues.length > 0 && back.cues.every(cue => cue.kind === 'levels' && cue.mouthOnly === true));
  const plain = new CueTimeline().add({ kind: 'levels', key: 'r#0', aheadMs: 0, stepMs: 40, levels: [0.1] }, 0);
  assert.equal('mouthOnly' in plain[0], false, 'a plain cue gets no flag');
});

test('a cloud preview\'s chunk sends its loudness for her mouth only; a reply\'s as before', () => {
  let now = 0;
  const out: SpeechFaceCue[] = [];
  const sender = new SpeechFaceSender({ now: () => now, emit: cue => out.push(cue) });
  sender.chunk('v', 'preview:p#0', { aheadMs: 0, stepMs: 40, levels: [0.2, 0.3] }, true);
  sender.chunk('v', 'r#0', { aheadMs: 0, stepMs: 40, levels: [0.4] });
  now = 10;
  const levels = out.filter((cue): cue is Levels => cue.kind === 'levels');
  assert.deepEqual(levels.map(cue => [cue.key, cue.mouthOnly === true]), [['preview:p#0', true], ['r#0', false]]);
  sender.clear();
});

test('a call\'s short sound (paid voice) sends its loudness for her mouth only, then its vowels, under its own key', () => {
  const vowels = new VoiceVowels(() => 0);
  const clip = fiveVowels().audio.subarray(0, RATE * 0.6);
  const cues = vowels.whole('v', 'filler#a', clip, 30);
  const first = cues[0] as Levels;
  assert.equal(first.kind, 'levels'); assert.equal(first.mouthOnly, true); assert.equal(first.key, 'filler#a'); assert.equal(first.aheadMs, 30);
  assert.equal(first.levels.length, Math.ceil(clip.length / (RATE * 0.04)), 'one per 40 ms');
  assert.ok(Math.max(...first.levels) > 0.05, 'the vowels are loud');
  assert.ok(cues.slice(1).every(cue => cue.kind === 'vowels'));
  assert.deepEqual(new VoiceVowels(() => 0).whole('v', 'filler#b', new Float32Array(0), 0).filter(cue => cue.kind === 'levels'), [], 'no sound: no loudness');
});

/** Syllable-like loudness (4 per second, 40 ms steps) with a real pause in [1.2, 1.6) s, for `seconds`. */
function syllables(seconds: number): number[] {
  const out: number[] = [];
  for (let t = 0; t < seconds - 1e-9; t += 0.04) out.push(t >= 1.2 && t < 1.6 ? 0.005 : Math.round((0.05 + 0.3 * Math.abs(Math.sin(Math.PI * 4 * t))) * 1e4) / 1e4);
  return out;
}

test('the stage\'s accents never read mouth-only loudness: the system voice with its shadow accents exactly as without it', () => {
  const ledger = (withShadow: boolean) => {
    const face = new SpeechFace(undefined, 4);
    face.setContext({ values: { D: 80, N: 85, O: 70, E: 50, C: 50 }, baseline: { D: 50, N: 50, O: 50, E: 50, C: 50 },
      dispositions: { lively: 100, restrained: 0, volatile: 100, shy: 100, clingy: 100 } });
    if (withShadow) face.cue({ kind: 'levels', key: 's#0', aheadMs: 0, stepMs: 40, levels: syllables(6), mouthOnly: true });
    face.cue({ kind: 'start', key: 's#0', text: '真的超级好看！你说是不是？哈哈，好开心～', voiced: true });
    for (let i = 0; i < 360; i++) face.frame(1 / 60, { face: true, head: true, speaking: true, available: { smileEyes: true, browUp: true, jitome: true, blush: true, head: true } });
    return face.ledger.map(r => [r.family, r.outcome, r.timing, r.at.toFixed(4)]);
  };
  const before = ledger(false);
  assert.ok(before.length > 0);
  assert.deepEqual(ledger(true), before);
});

/** Her mouth's opening over 3 s at 60 fps for the system voice: vowel frames (an あ; shut in the pause), and with `loud` their loudness too. */
function openings(loud: boolean): number[] {
  const drive = new VoiceMouthDrive();
  drive.cue({ kind: 'start', key: 's#0', text: 'x', voiced: false }, 0);
  const frames: number[] = [];
  for (let n = 0; n < 150; n++) frames.push(...(n >= 60 && n < 80 ? [0.2, 0.2, 0.2, 0.2, 0.2, 1, 0.9] : [0.9, 0.05, 0.02, 0.02, 0.01, 0.1, 0.9]));
  drive.cue({ kind: 'vowels', key: 's#0', aheadMs: 0, stepMs: 20, frames }, 0);
  if (loud) drive.cue({ kind: 'levels', key: 's#0', aheadMs: 0, stepMs: 40, levels: syllables(3), mouthOnly: true }, 0);
  const out: number[] = [];
  for (let i = 0; i < 180; i++) out.push(drive.frame(1 / 60, i / 60, true));
  return out;
}

test('her mouth with the shadow\'s loudness opens and closes per syllable and shuts in the pause; with vowels alone it held open', () => {
  const swing = (values: number[]) => { const part = values.slice(10, 70); return Math.max(...part) - Math.min(...part); };
  const pause = (values: number[]) => Math.max(...values.slice(80, 90)); // 1.33 to 1.5 s: inside the pause
  const loud = openings(true), quiet = openings(false);
  assert.ok(swing(loud) > 0.25, `per syllable: the opening swings ${swing(loud).toFixed(3)}`);
  assert.ok(swing(quiet) < 0.05, `vowels alone: it held at ${quiet[40].toFixed(3)} (swing ${swing(quiet).toFixed(3)})`);
  assert.ok(pause(loud) < 0.05, `the pause shuts her lips: ${pause(loud).toFixed(3)}`);
});
