/**
 * I-286 step 3 (docs/claude/2026-12-08-i286-lipsync-plan.md): the vowel reader in front of the voice's PCM chunks (shared/voice/vowel-feed/):
 * the frames come out with the wall-clock time their sound plays, a new segment flushes the one before, a different voice forgets the
 * speaker, a cut drops what was held back. And the cue that carries them to her mouth is checked like every other speech-face cue.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { VowelFeed, FRAME_STRIDE, type VowelRun } from '../shared/voice/vowel-feed';
import { sanitizeSpeechFaceCue, VOWEL_STRIDE } from '../shared/voice/speech-face-cue';
import { fiveVowels, RATE, VOWEL_NAMES } from './helpers/synthetic-vowels';

const CHUNK = 2400; // 100 ms
const VOWELS = ['a', 'i', 'u', 'e', 'o'];
const topOf = (frames: number[], index: number) => { let best = 0; for (let v = 1; v < 5; v++) if (frames[index * FRAME_STRIDE + v] > frames[index * FRAME_STRIDE + best]) best = v; return VOWELS[best]; };

/** A player: chunks arrive every `everyMs` of wall clock; chunk k sounds at `startMs + k × 100`. Returns every run with when it was handed over. */
function play(feed: VowelFeed, key: string, audio: Float32Array, { startMs = 400, everyMs = 40, gapAfter = -1, gapMs = 0 } = {}) {
  WALL = 0;
  const runs: { key: string; at: number; aheadMs: number; frames: number[] }[] = [];
  const take = (list: VowelRun[]) => { for (const r of list) runs.push({ key: r.key, at: WALL, aheadMs: r.aheadMs, frames: r.frames }); };
  let k = 0;
  for (let s = 0; s < audio.length; s += CHUNK, k++) {
    WALL = k * everyMs;
    const sounds = startMs + k * 100 + (gapAfter >= 0 && k > gapAfter ? gapMs : 0);
    take(feed.push(key, audio.subarray(s, s + CHUNK), sounds - WALL));
  }
  take(feed.end());
  return runs;
}
let WALL = 0;
const newFeed = (voice = 'fish:one') => { const feed = new VowelFeed({ now: () => WALL }); feed.use(voice, RATE); return feed; };

test('each frame carries the wall-clock time its sound plays: the sound clock + the frame index × 20 ms', () => {
  const { audio } = fiveVowels();
  const runs = play(newFeed(), 'r#0', audio, { startMs: 400, everyMs: 40 });
  let frames = 0;
  for (const run of runs) for (let i = 0; i < run.frames.length / FRAME_STRIDE; i++, frames++) {
    const sounds = run.at + run.aheadMs + i * 20, index = Math.round((sounds - 400) / 20);
    assert.ok(Math.abs(sounds - (400 + index * 20)) < 1e-6, `frame at ${sounds} is not on the sound's 20 ms grid`);
  }
  assert.ok(frames >= Math.floor(audio.length / RATE * 50) - 2, `frames ${frames}`);
  const second = runs.flatMap(r => { const out: [number, string][] = []; for (let i = 0; i < r.frames.length / FRAME_STRIDE; i++) out.push([r.at + r.aheadMs + i * 20 - 400, topOf(r.frames, i)]); return out; });
  // the middle of the second "u" (round two, third vowel: 410 ms each plus 5 × 410): 2050 + 820 + 175
  const at = (ms: number) => second.find(([t]) => Math.abs(t - ms) < 10)?.[1];
  assert.equal(at(2050 + 2 * 410 + 175), 'u', 'the vowel is at the time it is sounding, not before or after');
  assert.equal(at(2050 + 4 * 410 + 175), 'o');
});

test('when PCM arrives well ahead of its sound, a frame is known before it sounds (never late)', () => {
  const runs = play(newFeed(), 'r#0', fiveVowels().audio, { startMs: 400, everyMs: 30 }); // 3.3× real time
  const late = runs.filter(r => r.aheadMs < 0);
  assert.ok(runs.length > 10);
  // only the first sound's frames can be late: they need `delayMs` of PCM and the first chunks come 30 ms apart
  assert.ok(late.every(r => r.at <= 400), `late frames only at the start: ${late.map(r => r.at).join(',')}`);
  assert.ok(runs.slice(Math.ceil(runs.length / 2)).every(r => r.aheadMs > 0), 'later frames always arrive ahead of their sound');
});

test('PCM that arrives only just ahead of its sound gives frames late by the reader delay; very old ones are dropped', () => {
  const feed = newFeed(), delay = feed.delayMs;
  assert.ok(delay >= 100 && delay <= 250, `reader delay ${delay}`);
  const runs = play(feed, 'r#0', fiveVowels().audio, { startMs: 120, everyMs: 100 }); // real time, 120 ms lead
  const aheads = runs.map(r => r.aheadMs);
  assert.ok(Math.min(...aheads) >= -delay - 40, `a frame is at most the delay late, got ${Math.min(...aheads)}`);
  assert.ok(Math.min(...aheads) < 0, 'with this lead frames are late: the mouth has to cover them by loudness');
});

test('a gap in the schedule (a late chunk) splits the frames into runs on the new time', () => {
  const { audio } = fiveVowels();
  const runs = play(newFeed(), 'r#0', audio, { startMs: 400, everyMs: 40, gapAfter: 9, gapMs: 300 });
  const sounds = runs.flatMap(r => { const out: number[] = []; for (let i = 0; i < r.frames.length / FRAME_STRIDE; i++) out.push(r.at + r.aheadMs + i * 20); return out; });
  assert.ok(sounds.some((t, n) => n > 0 && t - sounds[n - 1] > 250), 'a hole of about 300 ms where nothing was scheduled');
  for (const run of runs) assert.ok(run.frames.length % FRAME_STRIDE === 0);
});

test('a new segment key ends the one before: its held-back frames come out under the old key', () => {
  const feed = newFeed();
  const { audio } = fiveVowels();
  const first = audio.subarray(0, CHUNK * 5);
  let total = 0;
  for (let s = 0; s < first.length; s += CHUNK) total += feed.push('r#0', first.subarray(s, s + CHUNK), 300 + s / CHUNK * 100).reduce((n, r) => n + r.frames.length / FRAME_STRIDE, 0);
  const held = Math.round(first.length / RATE * 50) - total;
  assert.ok(held >= 5, `the reader holds ${held} frames back`);
  const out = feed.push('r#1', audio.subarray(CHUNK * 5, CHUNK * 6), 900);
  const old = out.filter(r => r.key === 'r#0').reduce((n, r) => n + r.frames.length / FRAME_STRIDE, 0);
  assert.equal(old, held, 'all of them, under the key they belong to');
  assert.equal(feed.end().every(r => r.key === 'r#1'), true);
});

test('the same voice keeps what it learned about the speaker; another voice starts again', () => {
  const { audio } = fiveVowels(230, 'woman');
  const flat = (runs: { frames: number[] }[]) => runs.flatMap(r => r.frames);
  const fresh = flat(play(newFeed('fish:a'), 'r#0', audio));
  const feed = newFeed('fish:a');
  play(feed, 'r#0', audio);
  feed.use('fish:a', RATE);
  assert.notDeepEqual(flat(play(feed, 'r#1', audio)), fresh, 'the same voice, second reply: tuned to her already');
  feed.use('fish:b', RATE);
  assert.deepEqual(flat(play(feed, 'r#2', audio)), fresh, 'another voice: as if never heard');
});

test('a cut drops what was held back, and the next reply is not mixed with it', () => {
  const feed = newFeed();
  const { audio } = fiveVowels();
  feed.push('r#0', audio.subarray(0, CHUNK), 300);
  feed.discard();
  assert.deepEqual(feed.end(), []);
  const fresh = play(newFeed(), 'r#1', audio);
  const after = play(feed, 'r#1', audio);
  assert.equal(after.length, fresh.length);
  assert.equal(after[0].frames.length, fresh[0].frames.length);
});

test('without a voice nothing is read; empty or odd chunks are ignored', () => {
  const feed = new VowelFeed({ now: () => 0 });
  assert.deepEqual(feed.push('r#0', new Float32Array(2400), 100), []);
  feed.use('v', RATE);
  assert.deepEqual(feed.push('r#0', new Float32Array(0), 100), []);
  assert.deepEqual(feed.push('r#0', new Float32Array(2400), Number.NaN), []);
  assert.deepEqual(feed.end(), []);
});

test('the cue is checked: whole frames only, values clamped, a reasonable time', () => {
  const frame = [1, 0, 0, 0, 0, 0, 1];
  const ok = sanitizeSpeechFaceCue({ kind: 'vowels', key: 'r#0', aheadMs: 120, stepMs: 20, frames: [...frame, ...frame] });
  assert.ok(ok && ok.kind === 'vowels' && ok.frames.length === 2 * VOWEL_STRIDE);
  assert.equal(VOWEL_STRIDE, FRAME_STRIDE);
  const clamped = sanitizeSpeechFaceCue({ kind: 'vowels', key: 'r#0', aheadMs: 0, stepMs: 20, frames: [2, -1, Number.NaN, 0, 0, 0, 0.5] });
  assert.deepEqual(clamped && clamped.kind === 'vowels' ? clamped.frames : null, [1, 0, 0, 0, 0, 0, 0.5]);
  for (const bad of [
    { kind: 'vowels', key: 'r#0', aheadMs: 0, stepMs: 20, frames: [1, 0, 0] },
    { kind: 'vowels', key: 'r#0', aheadMs: 0, stepMs: 20, frames: [] },
    { kind: 'vowels', key: 'r#0', aheadMs: -5000, stepMs: 20, frames: frame },
    { kind: 'vowels', key: 'r#0', aheadMs: 0, stepMs: 1, frames: frame },
    { kind: 'vowels', key: '', aheadMs: 0, stepMs: 20, frames: frame },
    { kind: 'vowels', key: 'r#0', aheadMs: 0, stepMs: 20, frames: new Array(FRAME_STRIDE * 601).fill(0) },
    { kind: 'vowels', key: 'r#0', aheadMs: 0, stepMs: 20 },
  ]) assert.equal(sanitizeSpeechFaceCue(bad), null);
  void VOWEL_NAMES;
});
