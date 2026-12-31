/**
 * I286-S3 review (反例审查): reproductions for three defects found in step 3 of I-286.
 *
 * Run from this folder with the repository's node + tsx:
 *   node node_modules/tsx/dist/cli.mjs --test tests/i286-s3-review.test.ts
 * (or copy it into tests/ and change the imports `../` to `../`). Three tests fail on the
 * snapshot and pass once patches/0001..0003 are applied:
 *  - unclear vowels still moved the opening through the `closed` channel (0001),
 *  - a cut/new reply left the last `closed` value shaping the next one (0002),
 *  - a PCM chunk over 12 s produced one cue the checker refuses whole (0003).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { VoiceMouthDrive, VOICE_MOUTH } from '../src/unbound/voice-mouth';
import { VowelFeed } from '../shared/voice/vowel-feed';
import { sanitizeSpeechFaceCue } from '../shared/voice/speech-face-cue';

const HZ = 60, DT = 1 / HZ;
const ORDER = ['a', 'i', 'u', 'e', 'o'] as const;
type Vowel = (typeof ORDER)[number];
/** One 20 ms frame: `v` open (1 - closed), the rest 0, then closed and confidence. */
const row = (v: Vowel, closed = 0, confidence = 0.9) => ORDER.flatMap(x => (x === v ? [1 - closed] : [0])).concat([closed, confidence]);
const frames = (v: Vowel, count: number, closed = 0, confidence = 0.9) => Array.from({ length: count }, () => row(v, closed, confidence)).flat();
const levels = (key = 'r#0') => ({ kind: 'levels', key, aheadMs: 0, stepMs: 40, levels: new Array(75).fill(0.3) });
const start = (key = 'r#0') => ({ kind: 'start', key, text: 'x', voiced: true });
const vowelsCue = (aheadMs: number, flat: number[], key = 'r#0') => ({ kind: 'vowels', key, aheadMs, stepMs: 20, frames: flat });

/**
 * `old`: the segment already sounding (36 frames, 0.6 s). Then `cut` (stop or a new key) and a new
 * reply whose first frames are judged against a drive that never heard the old one.
 */
function runWithOldVowels(cut: 'stop' | 'turn') {
  let now = 100;
  const old = new VoiceMouthDrive(1);
  old.cue(start(), now); old.cue(levels(), now);
  old.cue(vowelsCue(0, frames('u', 100, 0.9, 0.9)), now);
  for (let i = 0; i < 36; i++) { now += DT; old.frame(DT, now, true); }
  if (cut === 'stop') old.cue({ kind: 'stop' }, now);
  const newStart = now;
  old.cue(start('s#0'), now); old.cue(levels('s#0'), now);
  const after: number[] = [], trust: number[] = [];
  for (let i = 0; i < 24; i++) { now += DT; after.push(old.frame(DT, now, true)); trust.push(old.vowelTrust); }

  let same = newStart;
  const fresh = new VoiceMouthDrive(1);
  fresh.cue(start('s#0'), same); fresh.cue(levels('s#0'), same);
  const expected: number[] = [];
  for (let i = 0; i < 24; i++) { same += DT; expected.push(fresh.frame(DT, same, true)); }
  return { after, expected, trust };
}

test('unclear vowels leave the mouth exactly as the old one: a confidence under the clarity floor must not move the lips through `closed`', () => {
  // clarity = confidence / max(0.2, open); with closed 0.9 that is confidence / 0.2. Half the floor, whatever the knob is set to.
  const murkyConfidence = VOICE_MOUTH.clarityLow * 0.2 * 0.5;
  const plain = (() => {
    let now = 200;
    const drive = new VoiceMouthDrive(1);
    drive.cue(start(), now); drive.cue(levels(), now);
    const out: number[] = [];
    for (let i = 0; i < 120; i++) { now += DT; out.push(drive.frame(DT, now, true)); }
    return { out, trust: drive.vowelTrust };
  })();
  const murky = (() => {
    let now = 200;
    const drive = new VoiceMouthDrive(1);
    drive.cue(start(), now); drive.cue(levels(), now);
    // The reader recognises no vowel (confidence under the floor) but believes the lips are nearly shut (closed 0.9).
    drive.cue(vowelsCue(0, frames('u', 100, 0.9, murkyConfidence)), now);
    const out: number[] = [];
    for (let i = 0; i < 120; i++) { now += DT; out.push(drive.frame(DT, now, true)); }
    return { out, trust: drive.vowelTrust };
  })();
  assert.equal(murky.trust, 0, 'under the clarity floor the shape is not trusted');
  assert.deepEqual(murky.out, plain.out, 'an unclear read changed the opening: the `closed` mix ignored the trust');
});

test('after a cut or a new reply the next one starts from the old mouth, not from the last segment\'s `closed`', () => {
  for (const cut of ['stop', 'turn'] as const) {
    const { after, expected, trust } = runWithOldVowels(cut);
    for (let i = 0; i < after.length; i++) {
      assert.ok(Math.abs(after[i] - expected[i]) < 1e-12, `${cut}: frame ${i} is ${after[i]} instead of ${expected[i]}: the old closed value leaks into the new segment`);
    }
    assert.equal(trust[0], 0, `${cut}: the old read is not trusted after the cut`);
  }
});

test('a PCM chunk longer than 12 s is split into cues the checker accepts, with every frame kept', () => {
  const feed = new VowelFeed({ now: () => 0 });
  feed.use('fish:one', 24000);
  const seconds = 12.5, samples = new Float32Array(24000 * seconds); // silence is read too (closed frames)
  const runs = [...feed.push('r#0', samples, 200), ...feed.end()];
  const total = runs.reduce((n, r) => n + r.frames.length / 7, 0);
  assert.equal(total, Math.ceil(seconds / 0.02), 'every 20 ms of the chunk has a frame');
  for (const run of runs) {
    assert.ok(run.frames.length / 7 <= 600, `a run of ${run.frames.length / 7} frames is over the 600-frame cue cap`);
    assert.ok(sanitizeSpeechFaceCue({ kind: 'vowels', key: run.key, aheadMs: run.aheadMs, stepMs: run.stepMs, frames: run.frames }), 'a run the mouth would refuse whole');
  }
});

test('the last 160 ms a segment held back is handed over at the time it sounds, not at "done"', () => {
  let wall = 0;
  const feed = new VowelFeed({ now: () => wall });
  feed.use('fish:one', 24000);
  const chunk = 2400, audio = new Float32Array(24000); // 1 s in ten 100 ms chunks
  let frames = 0;
  for (let k = 0; k < 10; k++) {
    wall = k * 40; // PCM 2.5x faster than it plays
    const ahead = 400 + k * 100 - wall; // chunk k sounds 400 ms + k*100 ms after the start
    for (const run of feed.push('r#0', audio.subarray(k * chunk, (k + 1) * chunk), ahead)) frames += run.frames.length / 7;
  }
  wall = 360; // the last chunk has just arrived; playback is at 360 ms
  const tail = feed.end();
  const tailFrom = 400 + (1000 - 160); // the last 160 ms of the voice: 42 frames of 20 ms
  assert.ok(tail.length > 0, 'the held frames came out');
  assert.ok(Math.abs(wall + tail[0].aheadMs - tailFrom) < 1e-6, `the first held frame sounds at ${wall + tail[0].aheadMs} ms, not ${tailFrom} ms`);
  assert.equal(tail[0].stepMs, 20, 'the held frames are one per 20 ms');
  assert.equal(tail.reduce((n, r) => n + r.frames.length / 7, 0), 8, 'the last 160 ms is 8 frames');
  assert.equal(frames + tail.reduce((n, r) => n + r.frames.length / 7, 0), 50, 'all 50 frames of the 1 s voice');
});

test('a late frame (its sound already passed) is never used at the wrong moment; an early one waits for its time', () => {
  const plain = (() => {
    let now = 400;
    const drive = new VoiceMouthDrive(1);
    drive.cue(start(), now); drive.cue(levels(), now);
    const out: number[] = [];
    for (let i = 0; i < 90; i++) { now += DT; out.push(drive.frame(DT, now, true)); }
    return out;
  })();
  let now = 400;
  const drive = new VoiceMouthDrive(1);
  drive.cue(start(), now); drive.cue(levels(), now);
  drive.cue(vowelsCue(-500, frames('u', 50)), now); // 0.5 s late: entirely behind the mouth
  const late: number[] = [];
  for (let i = 0; i < 90; i++) { now += DT; late.push(drive.frame(DT, now, true)); }
  assert.deepEqual(late, plain, 'frames whose sound is past moved the mouth');
  assert.equal(drive.vowelTrust, 0);

  let early = 500;
  const ahead = new VoiceMouthDrive(1);
  ahead.cue(start(), early); ahead.cue(levels(), early);
  ahead.cue(vowelsCue(400, frames('i', 60)), early); // 0.4 s ahead
  const before: number[] = [];
  for (let i = 0; i < 18; i++) { early += DT; before.push(ahead.frame(DT, early, true)); }
  assert.equal(ahead.vowelTrust, 0, 'a vowel 0.4 s ahead is not shown yet');
  assert.deepEqual(before, plain.slice(0, 18), 'a frame ahead of its sound changed the old mouth early');
  for (let i = 0; i < 30; i++) { early += DT; ahead.frame(DT, early, true); }
  assert.ok(ahead.vowelTrust > 0.8, 'and it is shown once its moment comes');
});
