// A beat handed to the performer ahead of time (it starts 0.2 s later) stays revocable until it starts: a stop, the reply's own error, a
// new reply or the user's send that interrupts it revokes it, on the same path that drops the beats still waiting (docs/claude/2026-12-15-codex-t1066-pending-beats.md).
// What already started is kept, and a reply that ends normally keeps its beats. Real path: voice mapping → bubble hold → bubbleLink → gate →
// full-screen player → performer → ProceduralGenerator (tests/helpers/pending-beats-world.ts); the window engine's WindowBeats below.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runPendingBeats, tiltStart, type PendingBeatCase } from './helpers/pending-beats-world';
import { UnboundBubbleHold, type HeldBubbleEvent } from '../electron/unbound/bubble-hold';
import { WindowBeats } from '../src/unbound/window-mode/window-beats';
import { WindowFace } from '../src/unbound/window-mode/window-face';
import { WindowStageFace } from '../src/unbound/window-mode/window-stage-face';
import { SpeechBeatsView, voiceTerminalStreamEvent } from '../src/brain/speech-beats-view';

const RATES = [60, 30] as const;
/** The tilt starts 400 ms in (handed over at 200 ms with the 0.2 s lead): F24 at 60 fps, F12 at 30 fps. */
const START = { 60: 24, 30: 12 } as const;
/** Captured on main before the fix: the second reply's own tilt in 'nextBeat' (frame and head+neck roll in degrees). The angles were taken
 * again when the performer stopped drawing its own blinks from its seeded stream (I-301, the face's one rhythm blinks for it): same frames,
 * 12.858 → 12.960 and 10.028 → 9.963. */
const NEXT_BEAT = { 60: { f: 28, roll: 12.959658931754529 }, 30: { f: 13, roll: 12.959658931754529 } } as const;
const runAt = (mode: PendingBeatCase, fps: number) => runPendingBeats(mode, fps, START[fps as 60 | 30]);
const stopFrame = (fps: number) => Math.round(0.283 * fps);

for (const fps of RATES) {
  test(`${fps} fps: the reference reply tilts at 400 ms, ~10°`, () => {
    const none = runAt('none', fps);
    assert.equal(tiltStart(none), START[fps]);
    assert.ok(Math.abs(none[START[fps]].roll! - 9.962643457297235) < 1e-9);
  });

  test(`${fps} fps: a stop, an error, a new reply or the user's send before the tilt starts revokes it`, () => {
    const none = runAt('none', fps);
    for (const mode of ['cancel', 'error', 'next', 'interrupt', 'interruptHeld', 'interruptNext', 'boundary'] as const) {
      const run = runAt(mode, fps);
      assert.equal(tiltStart(run), null, `${mode}: no head tilt after the reply was stopped (first at F${tiltStart(run)})`);
      const cut = mode === 'boundary' ? START[fps] : stopFrame(fps);
      assert.deepEqual(run.slice(0, cut).map(r => r.targets), none.slice(0, cut).map(r => r.targets), `${mode}: the frames before the stop are as before`);
      for (const row of run.slice(cut)) assert.ok(Math.abs(row.roll ?? 0) < 1e-6, `${mode}: F${row.f} rolls ${row.roll}`);
    }
  });

  test(`${fps} fps: a natural end, an older reply's stop, and a stop after the start change nothing about the tilt`, () => {
    const none = runAt('none', fps);
    for (const mode of ['done', 'oldError', 'late', 'started'] as const) {
      const run = runAt(mode, fps);
      assert.equal(tiltStart(run), START[fps], mode);
      const until = mode === 'late' ? Math.round(0.917 * fps) : mode === 'started' ? START[fps] + 1 : run.length;
      if (mode === 'done' || mode === 'oldError') continue; // whole runs compared against the pre-fix capture in the record (equal)
      assert.deepEqual(run.slice(0, until + 1).map(r => r.roll), none.slice(0, until + 1).map(r => r.roll), `${mode}: the started tilt keeps its frames up to the stop`);
    }
    const started = runAt('started', fps);
    assert.ok(started.slice(START[fps] + 2, START[fps] + 10).every(r => Math.abs(r.roll ?? 0) > 8), 'a tilt that started is not cut by the stop');
    const done = runAt('done', fps);
    assert.deepEqual(done.slice(0, START[fps] + 30).map(r => r.roll), none.slice(0, START[fps] + 30).map(r => r.roll), 'a natural end plays the handed tilt as before');
  });

  test(`${fps} fps: a new reply that brings its own tilt starts it on the same frame and angle as before`, () => {
    const run = runAt('nextBeat', fps);
    assert.equal(tiltStart(run), NEXT_BEAT[fps].f);
    assert.ok(Math.abs(run[NEXT_BEAT[fps].f].roll! - NEXT_BEAT[fps].roll) < 1e-9, `angle ${run[NEXT_BEAT[fps].f].roll}`);
    for (const row of run.slice(stopFrame(fps), NEXT_BEAT[fps].f)) assert.ok(Math.abs(row.roll ?? 0) < 1e-6, `the old reply's tilt never shows: F${row.f}`);
  });

  test(`${fps} fps: only the unstarted second tilt goes; the first one that already played is kept`, () => {
    const none = runAt('none', fps), overlap = runAt('overlap', fps);
    const second = overlap.findIndex(r => Math.abs(r.roll ?? 0) > 11);
    assert.equal(second, -1, `the second tilt never starts (it did at F${second})`);
    const to = Math.round(2.33 * fps);
    assert.deepEqual(overlap.slice(START[fps], to).map(r => r.roll), none.slice(START[fps], to).map(r => r.roll), 'the first tilt plays exactly as alone');
  });
}

test('the bubble hold tells the page which reply the user\'s send interrupted; a natural end is not marked', () => {
  const run = (follows: boolean, interrupt: boolean) => {
    const out: HeldBubbleEvent[] = [];
    const hold = new UnboundBubbleHold({ emit: e => out.push(e), setTimer: () => null, clearTimer() {}, now: () => 0 });
    hold.connect({ follows: () => follows, segmentEnd: () => null });
    const pass = (e: { id: string; type: string; text: string }) => { if (!hold.take(e)) out.push(e as HeldBubbleEvent); };
    pass({ id: 'a', type: 'delta', text: '字' });
    if (follows) hold.release('a', 'over');
    if (interrupt) hold.interrupt();
    const atSend = out.length;
    if (interrupt) pass({ id: 'a', type: 'error', text: '' }); // the stopped reply's own stop event
    else pass({ id: 'a', type: 'done', text: '' });
    return { out, atSend };
  };
  for (const follows of [false, true]) {
    const cut = run(follows, true), natural = run(follows, false);
    const ends = (o: HeldBubbleEvent[]) => o.filter(e => e.type === 'done' || e.type === 'error');
    assert.deepEqual(ends(cut.out), [{ id: 'a', type: 'done', text: '', interrupted: true }], `follows=${follows}: one end, marked, keeping the text`);
    assert.ok(ends(cut.out.slice(0, cut.atSend)).length === 1, `follows=${follows}: marked at the send itself, not after the old stream's stop`);
    assert.deepEqual(ends(natural.out), [{ id: 'a', type: 'done', text: '' }], `follows=${follows}: a natural end carries no mark`);
  }
});

test('window engine: a cancelled or new reply revokes the beat handed ahead; an ended one keeps it', () => {
  const gates = { shown: true, asleep: false, armsHeld: false };
  const roll = (release: 'cancelled' | 'new' | 'ended' | null) => {
    const face = new WindowFace();
    const beats = (face as unknown as { beats: WindowBeats }).beats;
    assert.equal(beats.play('tilt', gates), true);
    beats.frame(1 / 60, { armsHeld: false }); // handed over; it starts 0.2 s on
    // the stage's entry (speech-beats-wiring calls stage.speechBeatsRelease(reason)), with its other members stood in
    if (release) WindowStageFace.prototype.speechBeatsRelease.call({ face, motions: { speechBeatsReleased() {} }, mouthLog: { release() {} } } as never, release);
    let max = 0;
    for (let i = 0; i < 90; i++) max = Math.max(max, Math.abs(beats.frame(1 / 60, { armsHeld: false }).head.roll));
    return max;
  };
  const alone = roll(null);
  assert.ok(alone > 0.1, `the tilt plays (${alone})`);
  assert.equal(roll('ended'), alone, 'her speaking ended normally: the tilt plays as before');
  assert.equal(roll('cancelled'), 0, 'a stop revokes it');
  assert.equal(roll('new'), 0, 'a new reply revokes it');
});

for (const fps of RATES) {
  test(`${fps} fps: a call's reply superseded for the merged one (arriving 300 ms later) plays none of its unstarted beats; the merged reply's own tilt plays`, () => {
    const none = runAt('none', fps), arrives = Math.round(0.583 * fps);
    for (const mode of ['merged', 'mergedHeld'] as const) {
      const run = runAt(mode, fps);
      assert.deepEqual(run.slice(0, stopFrame(fps)).map(r => r.targets), none.slice(0, stopFrame(fps)).map(r => r.targets), `${mode}: as before until the merge`);
      for (const row of run.slice(stopFrame(fps), arrives + 1)) assert.ok(Math.abs(row.roll ?? 0) < 1e-6, `${mode}: the superseded reply's tilt shows at F${row.f} (${row.roll})`);
      const start = tiltStart(run);
      assert.ok(start !== null && start > arrives && start <= arrives + Math.ceil(0.25 * fps), `${mode}: the merged reply's tilt starts after it arrives (F${start})`);
    }
  });
}

test('companion window: a call\'s superseded reply ends marked interrupted and drops its beats; a complete one ends naturally', () => {
  assert.deepEqual(voiceTerminalStreamEvent({ replyId: 'a', complete: false, superseded: true }, 'x'), { id: 'a', kind: 'chat', type: 'done', text: '', interrupted: true });
  assert.deepEqual(voiceTerminalStreamEvent({ replyId: 'a', complete: true }, 'x'), { id: 'a', kind: 'chat', type: 'done', text: '' });
  assert.deepEqual(voiceTerminalStreamEvent({ replyId: 'a', complete: false }, 'x'), { id: 'a', kind: 'chat', type: 'error', text: 'x' });
  const releases: string[] = [];
  const view = () => new SpeechBeatsView({ now: () => 0, setTimer: () => null, clearTimer() {}, perform() {}, release: reason => { releases.push(reason); }, pacing: () => 'shown' });
  const cut = view(); cut.begin('a'); releases.length = 0;
  cut.end(voiceTerminalStreamEvent({ replyId: 'a', complete: false, superseded: true }, 'x'), 1);
  assert.ok(releases.includes('cancelled'), `the stage is told to drop what did not start: ${releases.join(',')}`);
  const natural = view(); natural.begin('a'); releases.length = 0;
  natural.end(voiceTerminalStreamEvent({ replyId: 'a', complete: true }, 'x'), 1);
  assert.ok(!releases.includes('cancelled'), `a natural end drops nothing: ${releases.join(',')}`);
});
