// Finger ownership round 3 (Codex T-1921, T-1923; docs/claude/2026-12-20-finger-ownership.md「第三轮」): her words name no hand, so a V or a
// hand at her cheek went to the right hand even when the arm layer could not draw it there (its wrist or fingers unclear): the beat was taken
// as played and neither wrist moved. Now it goes to the left hand when only that one can; with neither it is not played (false, nothing moves).
import assert from 'node:assert/strict';
import test from 'node:test';
import { beatOnAHand } from '../src/unbound/window-mode/beat-hand-side';
import { WindowBeats } from '../src/unbound/window-mode/window-beats';

const gates = { shown: true, asleep: false, armsHeld: false };
const only = (side: 'left' | 'right' | null) => (s: 'left' | 'right') => s === side;

function hands(beats: WindowBeats, frames = 60): { left: number; right: number } {
  const seen = { left: 0, right: 0 };
  for (let k = 0; k < frames; k++) {
    const h = beats.frame(1 / 60, { armsHeld: false, naturalBlink: 0 }).hands;
    if (h?.left) seen.left++;
    if (h?.right) seen.right++;
  }
  return seen;
}

test('beatOnAHand: right when it can, else left, else none; a beat without a hand goes as it is', () => {
  const v = { kind: 'hand-sign', sign: 'v' };
  assert.deepEqual(beatOnAHand(v, only('right')), v);
  assert.deepEqual(beatOnAHand(v, only('left')), { ...v, side: 'left' });
  assert.equal(beatOnAHand(v, only(null)), null);
  assert.deepEqual(beatOnAHand(v, null), v, 'not known yet: as it is');
  const named = { kind: 'hand-face', where: 'cheek', side: 'right' };
  assert.equal(beatOnAHand(named, only('left')), null, 'a beat that names its hand keeps it or is not played');
  const tilt = { kind: 'tilt' };
  assert.deepEqual(beatOnAHand(tilt, only(null)), tilt);
});

for (const word of ['v', 'hand-cheek'] as const) {
  test(`window beats: ${word} with the right hand unable goes to the left hand; with neither, false and no hand moves`, () => {
    const left = new WindowBeats(); left.canDraw = only('left');
    assert.equal(left.play(word, gates), true);
    const l = hands(left);
    assert.ok(l.left > 20 && l.right === 0, `left hand drawn: ${JSON.stringify(l)}`);

    const none = new WindowBeats(); none.canDraw = only(null);
    assert.equal(none.play(word, gates), false, 'no success when neither hand can move');
    assert.deepEqual(hands(none), { left: 0, right: 0 });

    const right = new WindowBeats(); right.canDraw = only('right');
    assert.equal(right.play(word, gates), true);
    const r = hands(right);
    assert.ok(r.right > 20 && r.left === 0, `healthy right unchanged: ${JSON.stringify(r)}`);
  });
}

test('window beats: her arms held (猜拳 on the left) still refuses a V before any hand is picked', () => {
  const beats = new WindowBeats(); beats.canDraw = only('left');
  assert.equal(beats.play('v', { ...gates, armsHeld: true }), false);
});

test('window beats: a head tilt is untouched by the hand check', () => {
  const beats = new WindowBeats(); beats.canDraw = only(null);
  assert.equal(beats.play('tilt', gates), true);
});
