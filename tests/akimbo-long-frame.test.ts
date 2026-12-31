// Task AKIMBO review F4: a window throttled for more than a quarter second comes back with one long frame. The action player used to
// advance such a frame by 0.25 s (7.5 source frames), jumping the clip 23.7°/0.995 palm and the akimbo's contact 22.4°/0.55 palm at the
// end of its blend. The patch advances one source frame instead (the clip resumes from what was shown); the contact then moves within its
// ordinary per-frame step. This test fails on the snapshot and passes with patches/akimbo-long-frame.patch (and the contact patch).
import assert from 'node:assert/strict';
import test from 'node:test';
import { armSteps, palmSteps, runReview } from './helpers/akimbo-review-harness';

test('one 1.2 s frame after a throttle: one source frame, no jump in the arm or the contact', async () => {
  // 30 frames of idle before the action + 90 frames: at 60 fps the long frame lands at source frame ~45 (inside the contact's ease-in).
  const at = 120;
  const contact = await runReview('one', 60, { contact: true, longDt: { at, dt: 1.2 } });
  const plain = await runReview('one', 60, { contact: false, longDt: { at, dt: 1.2 } });
  const a = armSteps(contact.frames), p = palmSteps(contact.frames, contact.palm), a0 = armSteps(plain.frames), p0 = palmSteps(plain.frames, plain.palm);
  const f = contact.frames[at], before = contact.frames[at - 1], base = plain.frames[at];
  assert.ok(f && base, 'the long frame is recorded');
  assert.ok(f.source - before.source <= 1.5, `the long frame advances ${(f.source - before.source).toFixed(2)} source frames at once`);
  assert.ok(Math.abs(f.contactWeight - before.contactWeight) < 0.12, `contact weight jumps ${(f.contactWeight - before.contactWeight).toFixed(3)}`);
  // The long frame still moves her body by 1.2 s of idle (the plain arm steps 0.96° more than on the frame before), and the hand resting on
  // her waist rides it (12-09: the contact is laid after the body it rests on), with the elbow taking up her waist's move: at most three
  // times the plain extra over the contact's own step (measured One 60 fps: 2.91° → 5.66°, plain 0.72° → 1.68°). A clip jumping 7.5 source
  // frames, as before the fix, turns the arm 23.7°.
  const ordinary = a.step[at - 2], extra = Math.max(0, a0.step[at - 1] - a0.step[at - 2]);
  assert.ok(a.step[at - 1] < ordinary + 3 * extra + 0.5, `arm steps ${a.step[at - 1].toFixed(2)}° after the long frame (before it ${ordinary.toFixed(2)}°; plain ${a0.step[at - 2].toFixed(2)}° → ${a0.step[at - 1].toFixed(2)}°)`);
  assert.ok(p.step[at - 1] < 0.16, `palm steps ${p.step[at - 1].toFixed(3)} palm lengths after the long frame (plain ${p0.step[at - 1].toFixed(3)})`);
  await contact.close(); await plain.close();
});
