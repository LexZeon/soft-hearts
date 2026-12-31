// Finger ownership round 4 (DeepSeek c611 §5; docs/claude/2026-12-20-finger-ownership.md「第四轮」): the hand chosen for a V or a hand at her
// cheek must be one that is free. A hand her action holds (her greeting's) used to be picked anyway: with the left free the beat raised the held
// right (one owner then kept that hand with her action, so nothing moved) and the player said played. Now the beat goes to the free hand the arm
// layer can draw, the right first; with no free hand able, it is not played and nothing moves. Small window's beats, 60 frames.
import assert from 'node:assert/strict';
import test from 'node:test';
import { beatOnAHand } from '../src/unbound/window-mode/beat-hand-side';
import { WindowBeats } from '../src/unbound/window-mode/window-beats';
import type { TurnHand } from '../src/unbound/window-mode/window-turn-hands';

const gates = { shown: true, asleep: false, armsHeld: false };
const can = (...sides: TurnHand[]) => (side: TurnHand) => sides.includes(side);
function raised(beats: WindowBeats): { left: number; right: number } {
  const seen = { left: 0, right: 0 };
  for (let k = 0; k < 60; k++) {
    const hands = beats.frame(1 / 60, { armsHeld: false, naturalBlink: 0 }).hands;
    if (hands?.left) seen.left++;
    if (hands?.right) seen.right++;
  }
  return seen;
}
const run = (word: 'v' | 'hand-cheek', draw: ((side: TurnHand) => boolean) | null, held: TurnHand[]) => {
  const beats = new WindowBeats();
  beats.canDraw = draw;
  const played = beats.play(word, gates, false, null, held);
  return { played, seen: raised(beats) };
};

test('the right hand held by her action: the beat goes to the free left hand', () => {
  for (const word of ['v', 'hand-cheek'] as const) {
    const r = run(word, can('left', 'right'), ['right']);
    assert.equal(r.played, true, word);
    assert.equal(r.seen.right, 0, `${word}: the held right hand is not raised`);
    assert.ok(r.seen.left > 20, `${word}: the left hand is (${JSON.stringify(r.seen)})`);
  }
});

test('no free hand can make it: not played, no hand moves (it used to say played)', () => {
  for (const word of ['v', 'hand-cheek'] as const) {
    for (const [draw, held] of [[can('right'), ['right']], [can('left', 'right'), ['left', 'right']], [null, ['left', 'right']]] as const) {
      const r = run(word, draw, [...held]);
      assert.equal(r.played, false, `${word}, held ${held.join('+')}`);
      assert.deepEqual(r.seen, { left: 0, right: 0 });
    }
  }
});

test('nothing held: as before (the right first, else the left); the left held: the right as before', () => {
  const v = { kind: 'hand-sign', sign: 'v' };
  assert.deepEqual(beatOnAHand(v, can('left', 'right')), v);
  assert.deepEqual(beatOnAHand(v, can('left', 'right'), ['left']), v);
  assert.deepEqual(beatOnAHand(v, can('left')), { ...v, side: 'left' });
  assert.deepEqual(beatOnAHand(v, null), v, 'nothing known, nothing held: as it is');
  assert.deepEqual(beatOnAHand(v, null, ['right']), { ...v, side: 'left' }, 'ability not known: a free hand is taken as able');
  const named = { kind: 'hand-face', where: 'cheek', side: 'right' };
  assert.equal(beatOnAHand(named, can('left', 'right'), ['right']), null, 'a beat that names its hand keeps it or is not played');
  const tilt = { kind: 'tilt' };
  assert.equal(beatOnAHand(tilt, can(), ['left', 'right']), tilt, 'a beat without a hand goes as it is');
});
