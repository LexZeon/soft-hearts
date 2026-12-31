// DeepSeek review c596 items 3 and 4 (its repros, run here): the cheek-peek study credits a press only with what belongs to it.
// Item 3: press 1's late beam is not press 2's. Since c597 a press without a tracked hit point is never relaxed at all (every press the
// companion's touch input makes has one; tests/window-cheek-c597.test.ts), so the turn counting c596 added for them is gone. Item 4: another
// touch's answer is judged by when it was picked against the press's own answer, not by whether it was already on her face when the press began.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CheekPinchTracker, type CheekRegion } from '../src/mood/CheekPinch';
import { EMPTY_CONTACT, type MoodContact } from '../src/mood/mood-feedback';
import { WindowFace } from '../src/unbound/window-mode/window-face';
import { WindowPinch, setCheekPeekStudyEnabled } from '../src/unbound/window-mode/window-pinch';
import { touchFaceView } from '../shared/behaviors/touch-response/face';
import { faceView, syntheticRig } from './helpers/window-face-fixture';
import type { MoodView } from '../shared/mood/mood-runtime';

const empty = () => faceView({ intensity: 70 });
const hand = (): MoodContact => ({ ...EMPTY_CONTACT, contact: true, pinch: { x: 0.12, y: 0, side: 'right', pinching: true, hover: false } });
const beam = (id: string, at = 100, session?: string): MoodView =>
  ({ ...empty(), touchFace: touchFaceView(id, 'pinch', 'beam', at, 120000, 'face', session) });
const still = { face: false, head: false };

function study<T>(on: boolean, run: () => T): T {
  setCheekPeekStudyEnabled(on);
  try { return run(); } finally { setCheekPeekStudyEnabled(null); }
}

// ---- item 3: presses without a hit point

test('c596 item 3: a late beam from the previous press is not credited to the next press', () => study(true, () => {
  const w = new WindowPinch();
  w.frame(1 / 60, hand(), empty(), 1.6, still);          // press 1
  w.frame(1 / 60, EMPTY_CONTACT, empty(), 1.6, still);   // released before press 1's pick arrives
  const old = beam('touch-pinch-press-1');
  let last = w.frame(1 / 60, hand(), old, 1.6, still);   // press 2; press 1's beam arrives late
  for (let i = 0; i < 90; i++) last = w.frame(1 / 60, hand(), old, 1.6, still);
  assert.ok(last.lids > 0.4, `press 1's beam must not ease press 2's squint (lids ${last.lids})`);
}));

test('an answer for a press this window never saw is not credited to the press after it', () => study(true, () => {
  const w = new WindowPinch();
  for (let i = 0; i < 5; i++) w.frame(1 / 60, EMPTY_CONTACT, beam('touch-pinch-elsewhere'), 1.6, still); // no press seen yet
  let last = w.frame(1 / 60, hand(), beam('touch-pinch-elsewhere'), 1.6, still);
  for (let i = 0; i < 90; i++) last = w.frame(1 / 60, hand(), beam('touch-pinch-elsewhere'), 1.6, still);
  assert.ok(last.lids > 0.4, `lids ${last.lids}`);
}));

test('an answer naming a session is never credited to a press without a hit point', () => study(true, () => {
  const w = new WindowPinch();
  let last = w.frame(1 / 60, hand(), beam('touch-pinch-s1', 100, 's1'), 1.6, still);
  for (let i = 0; i < 90; i++) last = w.frame(1 / 60, hand(), beam('touch-pinch-s1', 100, 's1'), 1.6, still);
  assert.ok(last.lids > 0.4, `lids ${last.lids}`);
}));

// ---- item 4: another touch's answer during a tracked press

const env = { shown: true, adjusting: false, voiced: false, speaking: false };
const region: CheekRegion = { x: 100, y: 100, side: 'right', axisXX: 20, axisXY: 0, axisYX: 0, axisYY: 20, referenceWidth: 100 };
const pull = (id: string, at: number) => ({ ...empty(), touchFace: touchFaceView(id, 'pull', 'smile', at, 2500, 'hand') });

/** A tracked press at 1000; `before` is on her face when it begins, `during` arrives `wait` frames in, then the press's own beam at `own`. */
function tracked(on: boolean, opts: { before?: MoodView; during?: MoodView; wait?: number; own?: number }) {
  return study(on, () => {
    const stage = new WindowFace();
    stage.attach(syntheticRig());
    stage.setMood(opts.before ?? empty());
    for (let i = 0; i < 4; i++) stage.frame(1 / 60, env);
    const tracker = new CheekPinchTracker({
      onState() {}, onEvent() {},
      onFeedback(p) { stage.setContact({ ...EMPTY_CONTACT, contact: p.pinching, x: p.x, y: p.y, pinch: { ...p, spot: tracker.spot } }); },
    }, 'fixture-owner');
    assert.ok(tracker.press(100, 100, 1000, [region]));
    const session = tracker.state.sessionId!;
    const frames: Record<string, unknown>[] = [];
    const step = () => { stage.frame(1 / 60, env); frames.push({ ...stage.pinchReadout }); };
    for (let i = 0; i < (opts.wait ?? 0); i++) step();
    if (opts.during) stage.setMood(opts.during);
    for (let i = 0; i < 4; i++) step();
    stage.setMood({ ...empty(), touchFace: touchFaceView('touch-pinch-' + session, 'pinch', 'beam', opts.own ?? 1100, 120000, 'face') });
    for (let i = 0; i < 90; i++) step();
    return { lids: Number(stage.pinchReadout?.eyelids), frames };
  });
}

test('c596 item 4: a late answer of the earlier pull does not use up the press', () => {
  const { lids } = tracked(true, { during: pull('touch-old-pull', 900) });
  assert.ok(lids < 0.15, `the press keeps its peek after the late earlier pick (lids ${lids})`);
});

test('the same when it lands a few frames into the press, or replaces another earlier answer that was already on her face', () => {
  for (const wait of [1, 12]) assert.ok(tracked(true, { during: pull('touch-old-pull', 900), wait }).lids < 0.15, `wait ${wait}`);
  const r = tracked(true, { before: pull('touch-first', 800), during: pull('touch-second', 1099) });
  assert.ok(r.lids < 0.15, `two earlier pulls, both picked before the press's own answer (lids ${r.lids})`);
});

test('a touch picked at or after the press\'s own answer is a new touch during the press: it still spends it, even seen before that answer', () => {
  for (const at of [1100, 1101, 1500]) {
    const r = tracked(true, { during: pull('touch-new-pull', at) });
    assert.ok(r.lids > 0.4, `picked at ${at} (own answer at 1100): regular squint, got ${r.lids}`);
  }
});

test('with the study off, these scenarios are frame for frame what the study leaves alone', () => {
  for (const opts of [{ during: pull('touch-old-pull', 900) }, { during: pull('touch-new-pull', 1500) }, {}]) {
    const off = tracked(false, opts).frames, on = tracked(true, opts).frames;
    assert.equal(off.length, on.length);
    off.forEach((f, i) => { const { eyelids: _a, ...a } = f, { eyelids: _b, ...b } = on[i]!; assert.deepEqual(b, a); });
    assert.ok(Number(off.at(-1)!.eyelids) > 0.4, 'off: the squint is held to the end');
  }
});
