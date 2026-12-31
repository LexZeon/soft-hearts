// DeepSeek review c597 items 2 to 4 (its repros, run here) on the cheek-peek study (default off).
// Item 2: an answer picked before the press's own answer is an earlier touch's late answer; it does not spend the press, also after the press's
// own answer was recognised. Items 3 and 4: a press without a tracked hit point has no identity, so it is never relaxed (the turn counting that
// guessed which anonymous answer was whose is gone). Every press the companion's touch input makes has a hit point (tests/cheek-pinch-dom.test.ts).
import assert from 'node:assert/strict';
import test from 'node:test';
import { CheekPinchTracker, type CheekRegion } from '../src/mood/CheekPinch';
import { EMPTY_CONTACT, type MoodContact } from '../src/mood/mood-feedback';
import { WindowFace } from '../src/unbound/window-mode/window-face';
import { WindowPinch, setCheekPeekStudyEnabled } from '../src/unbound/window-mode/window-pinch';
import { touchFaceView } from '../shared/behaviors/touch-response/face';
import { faceView, syntheticRig } from './helpers/window-face-fixture';
import type { MoodView } from '../shared/mood/mood-runtime';

const env = { shown: true, adjusting: false, voiced: false, speaking: false };
const region: CheekRegion = { x: 100, y: 100, side: 'right', axisXX: 20, axisXY: 0, axisYX: 0, axisYY: 20, referenceWidth: 100 };
const empty = () => faceView({ intensity: 70 });
const pull = (id: string, at: number) => ({ ...empty(), touchFace: touchFaceView(id, 'pull', 'smile', at, 2500, 'hand') });
const beam = (id: string, at = 100): MoodView => ({ ...empty(), touchFace: touchFaceView(id, 'pinch', 'beam', at, 120000, 'face') });
const hand = (): MoodContact => ({ ...EMPTY_CONTACT, contact: true, pinch: { x: 0.12, y: 0, side: 'right', pinching: true, hover: false } });
const still = { face: false, head: false };

function study<T>(on: boolean, run: () => T): T {
  setCheekPeekStudyEnabled(on);
  try { return run(); } finally { setCheekPeekStudyEnabled(null); }
}

// ---- item 2: after the press's own answer was recognised

/** A tracked press at 1000 whose own beam (picked 1100) shows and eases for 20 frames; then `between` shows for 5 frames; then the own beam again. */
function afterOwn(on: boolean, between: (session: string) => MoodView, hz = 60) {
  return study(on, () => {
    const stage = new WindowFace();
    stage.attach(syntheticRig());
    stage.setMood(empty());
    for (let i = 0; i < 4; i++) stage.frame(1 / hz, env);
    const tracker = new CheekPinchTracker({ onState() {}, onEvent() {},
      onFeedback(p) { stage.setContact({ ...EMPTY_CONTACT, contact: p.pinching, x: p.x, y: p.y, pinch: { ...p, spot: tracker.spot } }); } }, 'c597-owner');
    assert.ok(tracker.press(100, 100, 1000, [region]));
    const session = tracker.state.sessionId!;
    const own = beam('touch-pinch-' + session, 1100);
    const frames: Record<string, unknown>[] = [];
    const step = () => { stage.frame(1 / hz, env); frames.push({ ...stage.pinchReadout }); };
    for (let i = 0; i < 4; i++) step();
    stage.setMood(own);
    for (let i = 0; i < hz / 3; i++) step();
    stage.setMood(between(session));
    for (let i = 0; i < 5; i++) step();
    stage.setMood(own);
    for (let i = 0; i < hz * 1.5; i++) step();
    return { lids: Number(stage.pinchReadout?.eyelids), frames };
  });
}

test('c597 item 2: an earlier touch\'s answer arriving late, after the press\'s own answer was recognised, does not spend the press', () => {
  for (const hz of [30, 60]) {
    const { lids } = afterOwn(true, () => pull('touch-old-pull', 900), hz);
    assert.ok(lids < 0.15, `${hz} fps: picked at 900, before the own answer at 1100 (lids ${lids})`);
  }
  const press = afterOwn(true, () => beam('touch-pinch-earlier-press', 950));
  assert.ok(press.lids < 0.15, `an earlier press's late beam does not spend it either (lids ${press.lids})`);
});

test('after the own answer: a touch picked at or after it, a cleared face or a new pick of its own answer still ends the peek', () => {
  for (const at of [1100, 1101, 1500]) {
    const { lids } = afterOwn(true, () => pull('touch-new-pull', at));
    assert.ok(lids > 0.4, `picked at ${at}: a new touch during the press (lids ${lids})`);
  }
  assert.ok(afterOwn(true, () => empty()).lids > 0.4, 'her beam cleared');
  assert.ok(afterOwn(true, session => beam('touch-pinch-' + session, 1300)).lids > 0.4, 'her own answer picked again');
});

test('with the study off, the late earlier answer changes nothing the study leaves alone, frame for frame', () => {
  const off = afterOwn(false, () => pull('touch-old-pull', 900)).frames, on = afterOwn(true, () => pull('touch-old-pull', 900)).frames;
  assert.equal(off.length, on.length);
  off.forEach((f, i) => { const { eyelids: _a, ...a } = f, { eyelids: _b, ...b } = on[i]!; assert.deepEqual(b, a); });
  assert.ok(Number(off.at(-1)!.eyelids) > 0.4, 'off: the squint is held to the end');
});

// ---- items 3 and 4: a press without a tracked hit point

test('c597 item 3: an unseen earlier press\'s answer arriving during a press without a hit point does not relax it', () => study(true, () => {
  const w = new WindowPinch();
  let last = w.frame(1 / 60, hand(), beam('touch-pinch-earlier'), 1.6, still);
  for (let i = 0; i < 90; i++) last = w.frame(1 / 60, hand(), beam('touch-pinch-earlier'), 1.6, still);
  assert.ok(last.lids > 0.4, `lids ${last.lids}`);
}));

test('c597 item 4: an old answer shown again after many presses does not relax a press without a hit point', () => study(true, () => {
  const w = new WindowPinch();
  w.frame(1 / 60, hand(), empty(), 1.6, still);
  w.frame(1 / 60, hand(), beam('touch-pinch-A'), 1.6, still);
  w.frame(1 / 60, EMPTY_CONTACT, empty(), 1.6, still);
  for (const id of ['B', 'C', 'D', 'E', 'F', 'G', 'H', 'I']) {
    w.frame(1 / 60, hand(), empty(), 1.6, still);
    w.frame(1 / 60, hand(), beam('touch-pinch-' + id), 1.6, still);
    w.frame(1 / 60, EMPTY_CONTACT, empty(), 1.6, still);
  }
  w.frame(1 / 60, hand(), empty(), 1.6, still);
  let last = w.frame(1 / 60, hand(), beam('touch-pinch-A'), 1.6, still);
  for (let i = 0; i < 90; i++) last = w.frame(1 / 60, hand(), beam('touch-pinch-A'), 1.6, still);
  assert.ok(last.lids > 0.4, `lids ${last.lids}`);
}));

test('a press without a hit point is never relaxed, even by the first answer after it: frame for frame what the study off gives', () => {
  for (const hz of [30, 60]) {
    const run = (on: boolean) => study(on, () => {
      const w = new WindowPinch(), out = [];
      for (let i = 0; i < hz * 2; i++) out.push(w.frame(1 / hz, hand(), i < 3 ? empty() : beam('touch-pinch-only', 200), 1.6, still));
      w.frame(1 / hz, EMPTY_CONTACT, empty(), 1.6, still);
      for (let i = 0; i < hz * 2; i++) out.push(w.frame(1 / hz, hand(), beam('touch-pinch-next', 400), 1.6, still));
      return out;
    });
    const on = run(true), off = run(false);
    assert.deepEqual(on, off, `${hz} fps`);
    assert.ok(on.at(-1)!.lids > 0.4);
  }
});
