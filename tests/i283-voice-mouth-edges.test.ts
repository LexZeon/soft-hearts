/**
 * I-283 follow-up (C-477 review, 2026-12-06): the edges the first file does not pin.
 *  - two replies close together (different keys): the old reply's loudness must not become the new one's reference;
 *  - a reply in a voice that sends no levels right after a reply that did must move the mouth (the beat), not be held
 *    shut by the old reply's "recent levels";
 *  - a segment of one reply that sends no levels (a fallback voice) must move the mouth too;
 *  - LevelTrack keeps each report's own step when a later report uses a different one, and `lastAt` follows the
 *    samples that are really there after a prune.
 * The first three and the two LevelTrack counterexamples fail on the I-283 code as shipped (C-477 report); the ring-wrap
 * and leadS tests pass now and keep the edges they cover.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { UnboundMouth } from '../src/unbound/mouth';
import { LevelTrack } from '../shared/voice';

const HZ = 60, DT = 1 / HZ;
/** The levels' real clock (seconds), moved by `run` only. */
let NOW = 0;
/** A mouth on a bare morph array (index 2 is あ), no lips measured: the opening as the drive gives it, gain 1. */
const bareMouth = () => { const influences = [0, 0, 0]; return { influences, mouth: new UnboundMouth(influences, 2, {}, { clock: () => NOW }) }; };
/** Run `seconds` of frames; the open value per frame. */
function run(mouth: UnboundMouth, seconds: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < Math.round(seconds * HZ); i++) { NOW += DT; mouth.restore(); mouth.apply(DT); out.push(mouth.open); }
  return out;
}
const levels = (key: string, aheadMs: number, values: number[], stepMs = 40) => ({ kind: 'levels', key, aheadMs, stepMs, levels: values });
const repeat = (value: number, seconds: number) => new Array(Math.round(seconds / 0.04)).fill(value);
const max = (v: readonly number[]) => v.reduce((m, x) => Math.max(m, x), -Infinity);
const min = (v: readonly number[]) => v.reduce((m, x) => Math.min(m, x), Infinity);
const start = (key: string) => ({ kind: 'start', key, text: '嗯。', voiced: true });

/** A quiet reply (0.05 RMS) after a loud one (0.3) that has just ended, and the same quiet reply alone: the peak of
 * its first 0.8 s. */
function quietReplyAfterLoud(withLoud: boolean): number[] {
  NOW = 0;
  const { mouth } = bareMouth();
  mouth.speaking(true);
  if (withLoud) {
    mouth.voiceCue(levels('R1#0', 0, [...repeat(0, 0.4), ...repeat(0.3, 0.6)])); // 0.4 s silent, 0.6 s loud, ends at 1.0 s
    run(mouth, 1.0);
    run(mouth, 0.3); // she has finished; the next reply comes 0.3 s later
  } else run(mouth, 1.3); // the same clock, no old reply
  mouth.voiceCue(start('R2#0'));
  mouth.voiceCue(levels('R2#0', 0, repeat(0.05, 1.2)));
  return run(mouth, 0.8);
}

test('a quiet reply right after a loud one keeps its own reference, not the finished reply\'s loudness', () => {
  const polluted = quietReplyAfterLoud(true), clean = quietReplyAfterLoud(false);
  assert.ok(max(clean) > 0.5, `the quiet reply alone opens wide: ${max(clean).toFixed(3)}`);
  assert.ok(max(polluted) > max(clean) - 0.05,
    `the new reply opens as it does alone: ${max(polluted).toFixed(3)} vs ${max(clean).toFixed(3)} (the old 0.3 is still its reference)`);
});

test('a reply with no levels right after a cloud reply is mouthed with the beat, not held shut', () => {
  NOW = 0;
  const { mouth } = bareMouth();
  mouth.speaking(true);
  mouth.voiceCue(levels('R1#0', 0, repeat(0.2, 1.0)));
  run(mouth, 1.0); // the cloud reply finishes; no stop cue on a normal end
  mouth.speaking(false); mouth.speaking(true); // the next reply starts, in a voice that sends no levels
  mouth.voiceCue(start('R2#0'));
  const out = run(mouth, 1.2);
  assert.equal(mouth.lastReading.source, 'beat', 'no levels from this reply: the beat moves the lips');
  assert.ok(min(out.slice(Math.round(0.3 * HZ), Math.round(0.9 * HZ))) > 0.15,
    `the lips keep moving through the new reply: ${min(out.slice(Math.round(0.3 * HZ), Math.round(0.9 * HZ))).toFixed(3)}`);
});

test('a segment of one reply that sends no levels is mouthed with the beat instead of held shut by the last one', () => {
  NOW = 0;
  const { mouth } = bareMouth();
  mouth.speaking(true);
  mouth.voiceCue(levels('R1#0', 0, repeat(0.2, 1.0)));
  run(mouth, 1.0); // its first segment had levels; the next one falls back to another voice
  mouth.speaking(false); mouth.speaking(true);
  mouth.voiceCue(start('R1#1'));
  const out = run(mouth, 1.2);
  assert.equal(mouth.lastReading.source, 'beat', 'the segment sends no levels: the beat moves the lips');
  assert.ok(min(out.slice(Math.round(0.3 * HZ), Math.round(0.9 * HZ))) > 0.15,
    `the segment is not held shut by the previous one's levels: ${min(out.slice(Math.round(0.3 * HZ), Math.round(0.9 * HZ))).toFixed(3)}`);
});

test('each levels report keeps its own step: a later coarse report does not widen the windows already in the track', () => {
  const track = new LevelTrack(16);
  track.add('a', 0, 0.04, [0.5, 0.5]); // a's last window: [0.04, 0.08)
  track.add('b', 10, 0.5, [0.1]); // a later report, a coarser step
  assert.equal(track.at(0.5), null, 'no sample of a covers 0.5 s');
  assert.equal(track.peak(0.2, 0.3), 0, 'a\'s windows do not reach 0.2 s');
  assert.ok(Math.abs(track.span('a')!.to - 0.08) < 1e-9, `a's span ends at 0.08 (${track.span('a')!.to})`);
  assert.ok(Math.abs(track.at(10.2)! - 0.1) < 1e-6, 'the coarse report still answers inside its own window');
  assert.ok(Math.abs(track.lastAt - 10.5) < 1e-9, `lastAt is the coarse sample's end (${track.lastAt})`);
});

test('lastAt follows the samples that are really there after a prune empties the track', () => {
  const track = new LevelTrack(8);
  track.add('a', 100, 0.04, [0.5]);
  track.prune(200); // a long hitch: every sample is older than keepS
  assert.equal(track.lastAt, -Infinity);
  track.add('b', 0, 0.04, [0.1]);
  assert.ok(Math.abs(track.lastAt - 0.04) < 1e-9, `lastAt is the sample now in the track (${track.lastAt})`);
});

test('the ring still answers at/lastAt/peak after it has wrapped', () => {
  const track = new LevelTrack(16);
  for (let k = 0; k < 8; k++) track.add(`k${k}`, k * 2, 0.04, Array.from({ length: 10 }, (_, i) => (k * 10 + i) / 100));
  assert.equal(track.length, 16);
  assert.ok(Math.abs(track.lastAt - 14.4) < 1e-9, `lastAt ${track.lastAt}`);
  assert.ok(Math.abs(track.at(track.lastAt - 0.01)! - 0.79) < 1e-6, 'the newest sample still answers');
  assert.ok(Math.abs(track.peak(track.lastAt - 0.05, track.lastAt) - 0.79) < 1e-6, 'peak still finds it');
  assert.equal(track.at(5), null, 'the samples the ring overwrote are gone');
  track.prune(12.5); // drops the older half of what is left
  assert.equal(track.length, 10);
  assert.ok(Math.abs(track.lastAt - 14.4) < 1e-9, `lastAt after prune ${track.lastAt}`);
  assert.equal(track.at(12), null, 'the pruned samples are gone');
});

test('the mouth leads the sound by leadS: it is already opening just before the first loud sample is heard', () => {
  NOW = 0;
  const { mouth } = bareMouth();
  mouth.speaking(true);
  mouth.voiceCue(levels('R1#0', 200, repeat(0.2, 0.4))); // heard from 0.2 s on
  const early = run(mouth, 0.16); // frames up to 0.167 s: only leadS (0.05) makes the mouth read the 0.2 s sample now
  const first = early.findIndex(value => value > 0.05);
  assert.ok(first >= 0 && (first + 1) / HZ < 0.2,
    `the lips lead the sound: the first opening frame is ${first < 0 ? 'never' : `${((first + 1) / HZ).toFixed(3)} s`} (the sound starts at 0.2 s)`);
});
