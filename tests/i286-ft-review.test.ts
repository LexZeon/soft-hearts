/**
 * I286-FT counterexample review: two ways the face timeline (src/voice/face-timeline/) can still make her mouth or
 * face wrong, found by reading the sender and the receivers' own checker.
 *
 * DeepSeek review I286-FT (report in the private deepseek-reports folder); record: docs/claude/2026-12-08-i286-lipsync-plan.md.
 *
 * On the snapshot both findings fail:
 *  - a release timer that wakes more than `horizonMs` late makes `CueTimeline.due` send cues whose first sample is
 *    already past by more than the receivers' own -1000 ms check allows; the sender marks them sent, every receiver
 *    throws the whole cue away (shared/voice/speech-face-cue.ts), and a long cue loses the part that is still to be
 *    heard as well. The mouth is left with no loudness for the moment being played. Fix: trim the cue to the part the
 *    receivers still accept (or drop it when its sound has passed), never send one they will refuse.
 *  - a pause cut that lands on a sample boundary (a millisecond-time sum can sit 1e-9 ms before it) is treated as
 *    inside the previous sample: `CueTimeline.keepBack` splits at the previous step, the receivers keep that sample
 *    (they drop only from `cut - 1e-6 s`) and the sender sends it again after the resume. Up to one 40 ms level step
 *    (one 20 ms vowel frame) is played twice: once just before the cut, once just before the resumed sound. Fix: use
 *    the same tiny tolerance the receivers use when choosing the sample that holds the cut.
 *
 * Both fixes are in src/voice/face-timeline/timeline.ts.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { CueTimeline, FACE_TIMELINE, SpeechFaceSender } from '../src/voice/face-timeline';
import { LevelTrack } from '../shared/voice/level-track';
import { sanitizeSpeechFaceCue, type SpeechFaceCue } from '../shared/voice/speech-face-cue';

test('a release timer that wakes more than the horizon late: no cue the receivers refuse, and the part still to be heard reaches her mouth', () => {
  const knobs = { ...FACE_TIMELINE, horizonMs: 1_000, batchMs: 0 };
  let now = 0;
  const clock = { timer: null as (() => void) | null };
  const timers = { set(run: () => void) { clock.timer = run; return 1; }, clear() { clock.timer = null; } };
  const out: { cue: SpeechFaceCue; at: number }[] = [];
  const sender = new SpeechFaceSender({ now: () => now, timers: () => timers, emit: cue => out.push({ cue, at: now }), knobs });
  // A 2.4 s cue (60 levels of 40 ms) was scheduled: the release timer is due at 0.5 s.
  sender.chunk('v', 'r#0', { aheadMs: 1_500, stepMs: 40, levels: new Array(60).fill(0.4) });
  assert.ok(clock.timer, 'the sender is waiting to let the cue out');
  // The window was hidden and its timer woke 2.1 s late: it is now 2.6 s, the long cue is 1.1 s into its sound.
  now = 2_600;
  const fire = clock.timer!; clock.timer = null; fire();
  const refused = out.filter(({ cue }) => sanitizeSpeechFaceCue(cue) === null);
  assert.deepEqual(refused.map(({ cue }) => cue.kind), [], `the receivers would throw ${refused.length} of ${out.length} cues away`);
  const accepted = out.flatMap(({ cue, at }) => { const clean = sanitizeSpeechFaceCue(cue); return clean ? [{ cue: clean, at }] : []; });
  const isLevels = (cue: SpeechFaceCue): cue is Extract<SpeechFaceCue, { kind: 'levels' }> => cue.kind === 'levels';
  const long = accepted.find(({ cue }) => isLevels(cue) && cue.levels[0] === 0.4);
  assert.ok(long, 'the cue that is still being played after the late wake was sent');
  if (!isLevels(long.cue)) assert.fail('the cue is not a levels cue');
  const start = long.at + long.cue.aheadMs;
  assert.ok(start <= now, `the cue starts at this moment or before it (${start} <= ${now})`);
  assert.ok(start + long.cue.levels.length * 40 >= 3_900, `it still carries the sound to the cue's end (${start + long.cue.levels.length * 40})`);
  // What her mouth would hold now, through the receivers' own check and track: the loudness of the moment being played.
  const track = new LevelTrack(1_024);
  for (const { cue, at } of out) {
    const clean = sanitizeSpeechFaceCue(cue);
    if (clean?.kind === 'levels') track.add(clean.key, (at + clean.aheadMs) / 1000, clean.stepMs / 1000, clean.levels);
  }
  const level = track.at(now / 1000);
  assert.notEqual(level, null, 'her mouth has the loudness of the moment being heard');
  assert.ok(Math.abs(level! - 0.4) < 1e-6, `and it is that moment's loudness (${level})`);
});

test('a pause cut on a sample boundary (within the receivers\' tolerance) must not send the sample before it a second time', () => {
  const levels = [0.1, 0.2, 0.3, 0.4, 0.5];
  const add = (tl: CueTimeline) => tl.add({ kind: 'levels', key: 'r#0', aheadMs: 0, stepMs: 40, levels }, 0);
  // The cut is the boundary at 80 ms, but a sum of ms values can sit a hair before it.
  const tl = new CueTimeline();
  assert.equal(add(tl).length, 1, 'the short cue is sent at once');
  assert.equal(tl.hold(80 - 1e-9, 0)?.kind, 'hold');
  const back = tl.resume(1_000, 40)!;
  const tail = back.cues.find((cue): cue is Extract<SpeechFaceCue, { kind: 'levels' }> => cue.kind === 'levels')!;
  assert.deepEqual(tail.levels, [0.3, 0.4, 0.5], 'the re-sent run starts at the sample holding the cut');
  assert.ok(Math.abs(1_000 + tail.aheadMs - (80 + back.shift)) < 1e-6,
    `its first sample is heard at the cut (${1_000 + tail.aheadMs} instead of ${80 + back.shift})`);
  // A cut that really is inside the first sample still keeps it: the tolerance must not swallow a real step.
  const inner = new CueTimeline();
  assert.equal(add(inner).length, 1);
  inner.hold(79.9, 0);
  const innerBack = inner.resume(1_000, 40)!;
  const innerTail = innerBack.cues.find((cue): cue is Extract<SpeechFaceCue, { kind: 'levels' }> => cue.kind === 'levels')!;
  assert.deepEqual(innerTail.levels, [0.2, 0.3, 0.4, 0.5], 'a cut 0.1 ms before the boundary is inside the sample before it');
});
