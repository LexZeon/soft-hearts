/**
 * I-283 (on 萤 in the dev app: "嘴巴动的也不行"): her talking mouth
 * follows the voice. With a cloud voice's levels (the speech-face cue 'levels'), a pause shuts the lips and a loud syllable opens them
 * wider than a soft one; without levels (the system voice) the old beat keeps going but its pace and height drift. Each test here fails
 * on the old fixed beat (0.23 + |sin(12 t)| × 0.45 whatever was said).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { UnboundMouth } from '../src/unbound/mouth';
import { VOICE_MOUTH, VoiceMouthDrive, levelOpening, seeded } from '../src/unbound/voice-mouth';
import { FLAP_PEAK } from '../shared/behaviors/part-mix/mouth';
import { LevelTrack } from '../shared/voice';
import { WindowStageFace } from '../src/unbound/window-mode/window-stage-face';
import { ShownSentence } from '../shared/behaviors/part-mix/closed-mouth';

const HZ = 60, DT = 1 / HZ;
/** The levels' real clock (seconds), moved by `run` and by a hitch. */
let NOW = 0;
/** A mouth on a bare morph array (index 2 is あ), no lips measured: the opening as the drive gives it, gain 1. */
const bareMouth = () => { const influences = [0, 0, 0]; return { influences, mouth: new UnboundMouth(influences, 2, {}, { clock: () => NOW }) }; };
/** Run `seconds` of frames; the open value per frame. */
function run(mouth: UnboundMouth, seconds: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < Math.round(seconds * HZ); i++) { NOW += DT; mouth.restore(); mouth.apply(DT); out.push(mouth.open); }
  return out;
}
const levels = (key: string, aheadMs: number, values: number[]) => ({ kind: 'levels', key, aheadMs, stepMs: 40, levels: values });
const repeat = (value: number, seconds: number) => new Array(Math.round(seconds / 0.04)).fill(value);
const max = (v: readonly number[]) => v.reduce((m, x) => Math.max(m, x), -Infinity);
const min = (v: readonly number[]) => v.reduce((m, x) => Math.min(m, x), Infinity);

test('the opening for a level: shut under the gate, full at the top, a soft syllable still parts the lips', () => {
  assert.equal(levelOpening(0, 0.2), 0);
  assert.equal(levelOpening(0.2 * VOICE_MOUTH.gate * 0.99, 0.2), 0, 'under the gate the lips meet');
  assert.ok(Math.abs(levelOpening(0.2 * VOICE_MOUTH.full, 0.2) - FLAP_PEAK) < 1e-9, 'full swing at `full` of the reference');
  assert.equal(levelOpening(0.5, 0.2), FLAP_PEAK, 'never past the flap peak');
  const soft = levelOpening(0.2 * 0.35, 0.2), loud = levelOpening(0.2 * 0.65, 0.2);
  assert.ok(soft > 0.15 && soft < loud && loud < FLAP_PEAK, `soft ${soft}, loud ${loud}`);
  assert.ok(levelOpening(0.004, 0) === 0 && levelOpening(0.004, 0.001) === 0, 'a quiet hiss is not blown up into talking');
  assert.ok(levelOpening(0.012, 0) > 0, 'a soft voice with no reference yet still moves the lips (reference floor)');
});

test('the level track answers "what is heard at t" and when its newest sample ends', () => {
  const track = new LevelTrack(16);
  assert.equal(track.at(0), null); assert.equal(track.lastAt, -Infinity);
  track.add('r#0', 1, 0.04, [0.1, 0.3]);
  assert.equal(track.at(0.99), null);
  assert.ok(Math.abs(track.at(1.01)! - 0.1) < 1e-6 && Math.abs(track.at(1.05)! - 0.3) < 1e-6);
  assert.equal(track.at(1.081), null, 'after the last window: nothing');
  assert.ok(Math.abs(track.lastAt - 1.08) < 1e-9);
  track.add('r#1', 1.04, 0.04, [0.5]);
  assert.ok(Math.abs(track.at(1.05)! - 0.5) < 1e-6, 'the newest report wins where two overlap');
  track.clear(); assert.equal(track.at(1.05), null); assert.equal(track.lastAt, -Infinity);
  const small = new LevelTrack(4); small.add('k', 0, 0.04, [1, 1, 1, 1, 1, 1]);
  assert.equal(small.at(0.01), null, 'a full track drops its oldest samples'); assert.equal(small.at(0.21), 1);
});

test('with a cloud voice the lips follow its loudness: shut in a pause while the voice still "speaks", wider on a loud syllable', () => {
  const { mouth } = bareMouth();
  mouth.speaking(true);
  // 0.4 s loud, 0.4 s silence, 0.4 s soft, all scheduled at once (as a cloud reply's chunk is).
  mouth.voiceCue(levels('r1#0', 0, [...repeat(0.2, 0.4), ...repeat(0, 0.4), ...repeat(0.06, 0.4)]));
  const open = run(mouth, 1.2);
  const loud = open.slice(6, 24), pause = open.slice(Math.round(0.58 * HZ), Math.round(0.72 * HZ)), soft = open.slice(Math.round(0.95 * HZ), Math.round(1.15 * HZ));
  assert.ok(max(loud) > 0.6, `loud opens wide: ${max(loud)}`);
  assert.ok(max(pause) < 0.01, `a pause shuts the lips (the old beat never went under 0.23): ${max(pause)}`);
  assert.ok(max(soft) > 0.1 && max(soft) < max(loud) - 0.1, `soft opens less: ${max(soft)} vs ${max(loud)}`);
  assert.equal(mouth.lastReading.source, 'voice');
});

test('a reply scheduled at once: late syllables still open and close, and a soft phrase after a pause is still mouthed', () => {
  // The first live run (萤 in full screen, a real Fish reading of 8 s sent as one chunk) held the lips wide open from the fourth second:
  // the reference sank from when the chunk was scheduled. Now it is the loudness heard around the moment.
  const { mouth } = bareMouth();
  mouth.speaking(true);
  const alternating = (low: number, high: number, seconds: number) => { const out: number[] = []; while (out.length * 0.04 < seconds) out.push(...repeat(low, 0.24), ...repeat(high, 0.24)); return out; };
  mouth.voiceCue(levels('r5#0', 0, [...repeat(0.2, 0.3), ...alternating(0.1, 0.2, 6), ...repeat(0, 2.5), ...alternating(0.03, 0.05, 1.2)]));
  run(mouth, 5.2);
  const late = run(mouth, 1);
  assert.ok(max(late) - min(late) > 0.15 && min(late) > 0.1, `the sixth second still moves with the syllables: ${min(late).toFixed(2)}..${max(late).toFixed(2)}`);
  run(mouth, 0.5 + 2.6);
  const soft = run(mouth, 1);
  assert.ok(max(soft) > 0.45, `a soft phrase after a pause gets its own swing: ${max(soft).toFixed(2)}`);
  const track = new LevelTrack(8); track.add('p', 1, 0.04, [0.1, 0.4, 0.2]);
  assert.ok(Math.abs(track.peak(0, 2) - 0.4) < 1e-6 && Math.abs(track.peak(1.085, 2) - 0.2) < 1e-6 && track.peak(1.2, 2) === 0 && track.peak(0, 0.99) === 0);
});

test('a hitch in the frames does not leave her lips behind the voice (the levels keep the real clock, not a sum of capped frame times)', () => {
  const { mouth } = bareMouth();
  mouth.speaking(true);
  mouth.voiceCue(levels('r6#0', 0, [...repeat(0, 1), ...repeat(0.2, 1), ...repeat(0, 1)]));
  run(mouth, 0.5);
  NOW += 0.6; mouth.restore(); mouth.apply(0.1); // the machine stalled 0.6 s; the loop caps its delta at 0.1 s
  const heard = run(mouth, 0.3); // real time 1.1..1.4 s: the loud second is playing
  assert.ok(max(heard.slice(6)) > 0.6, `open while the loud second plays: ${max(heard.slice(6)).toFixed(2)}`);
  run(mouth, 0.65);
  const after = run(mouth, 0.3); // real time 2.05..2.35 s: silence again
  // the sound ends at 2.0 s (the lips at 1.95): from 2.15 s on every frame is shut (C-477: not only the last one)
  assert.ok(max(after.slice(6)) < 0.01, `shut when it has ended, not late: ${max(after.slice(6)).toFixed(3)}`);
});

test('levels ahead of now wait for their time; a gap with no samples inside a reply is silence, not a flap', () => {
  const { mouth } = bareMouth();
  mouth.speaking(true);
  mouth.voiceCue(levels('r2#0', 300, repeat(0.2, 0.3)));
  const early = run(mouth, 0.24); // the lips lead the sound by leadS (0.05 s)
  assert.ok(max(early) < 0.01, `closed until the sound is heard (no beat meanwhile): ${max(early)}`);
  const heard = run(mouth, 0.34);
  assert.ok(max(heard) > 0.6, `opens when it is heard: ${max(heard)}`);
  const gap = run(mouth, 0.4); // the next chunk is late; the flag is still on
  // its sound ends at 0.6 s (the lips at 0.55): from 0.78 s on every frame is shut (C-477: not only the last one)
  assert.ok(max(gap.slice(12)) < 0.01, `a late chunk: the lips close and stay closed: ${max(gap.slice(12)).toFixed(3)}`);
  mouth.voiceCue(levels('r2#1', 0, repeat(0.2, 0.2)));
  assert.ok(max(run(mouth, 0.2)) > 0.6, 'and open again when it lands');
});

test('a stop forgets what was still ahead; the mouth goes back to the beat only when no levels came for a while', () => {
  const { mouth } = bareMouth();
  mouth.speaking(true);
  mouth.voiceCue(levels('r3#0', 0, repeat(0.2, 5)));
  run(mouth, 0.3);
  mouth.voiceCue({ kind: 'stop' });
  mouth.speaking(false);
  const after = run(mouth, 0.6);
  // the held mouth fades out after the flag goes off (speech-hold.ts, about 0.12 at 0.3 s); from half a second on it is shut (C-477: not only the last frame)
  assert.ok(max(after.slice(30)) < 0.01, `stopped: shut from 0.5 s on: ${max(after.slice(30)).toFixed(3)}`);
  assert.ok(after.at(-1)! === 0, "and fully shut");
  mouth.speaking(true); // a system-voice line now: no levels
  const beat = run(mouth, 1);
  assert.equal(mouth.lastReading.source, 'beat');
  assert.ok(min(beat.slice(20)) > 0.15 && max(beat) > 0.5, `the beat: ${min(beat.slice(20))}..${max(beat)}`);
  mouth.voiceCue({ kind: 'levels', key: 'x', aheadMs: 0, stepMs: 1, levels: [1] }); // malformed (step under 5 ms): ignored
  run(mouth, 0.1); assert.equal(mouth.lastReading.source, 'beat');
});

test('without levels the beat drifts: its swings come at changing intervals and heights, the same way every run', () => {
  const swings = (seed?: number) => {
    const drive = new VoiceMouthDrive(seed), opens: number[] = [];
    for (let i = 0; i < 8 * HZ; i++) opens.push(drive.frame(DT, i * DT, true));
    const peaks: { t: number; v: number }[] = [];
    for (let i = 1; i < opens.length - 1; i++) if (opens[i] > opens[i - 1] && opens[i] >= opens[i + 1]) peaks.push({ t: i * DT, v: opens[i] });
    return { opens, peaks };
  };
  const { opens, peaks } = swings();
  assert.ok(min(opens) >= VOICE_MOUTH.beatBase - 1e-9 && max(opens) <= FLAP_PEAK + 1e-9, 'inside the old flap range');
  const gaps = peaks.slice(1).map((p, i) => p.t - peaks[i].t), heights = peaks.map(p => p.v);
  assert.ok(peaks.length >= 22 && peaks.length <= 38, `about 3–5 swings a second: ${peaks.length} in 8 s`);
  assert.ok(max(gaps) - min(gaps) > 0.05, `the pace drifts (the old beat: every 0.262 s): ${min(gaps).toFixed(3)}..${max(gaps).toFixed(3)}`);
  assert.ok(max(heights) - min(heights) > 0.08, `each swing its own height: ${min(heights).toFixed(3)}..${max(heights).toFixed(3)}`);
  assert.deepEqual(swings().opens, opens, 'the same seed, the same mouth');
  assert.notDeepEqual(swings(7).opens, opens, 'another seed, another rhythm');
  const r = seeded(1), values = Array.from({ length: 1000 }, r);
  assert.ok(min(values) >= 0 && max(values) < 1 && Math.abs(values.reduce((a, b) => a + b, 0) / 1000 - 0.5) < 0.05);
});

test('the companion window hands every speech-face cue to her mouth too (not only to the face accents)', () => {
  const heard: unknown[] = [], faced: unknown[] = [];
  const self = { face: { speechCue: (cue: unknown) => faced.push(cue) }, body: { mouth: { voiceCue: (cue: unknown) => heard.push(cue) } }, pace: { wake: () => {} }, shownSentence: new ShownSentence() };
  const cue = levels('r4#0', 0, [0.1]);
  WindowStageFace.prototype.speechFaceCue.call(self as never, cue);
  assert.deepEqual(heard, [cue]); assert.deepEqual(faced, [cue]);
  WindowStageFace.prototype.speechFaceCue.call({ ...self, body: null } as never, cue); // no body yet: nothing breaks
});
