import assert from 'node:assert/strict';
import test from 'node:test';
import { WindowBeats } from '../src/unbound/window-mode/window-beats';

const selected = { shown: true, asleep: false, armsHeld: false, faceOwned: true };

for (const word of ['smile-warm', 'surprise', 'laugh']) {
  test('T-720: a selected expression keeps a new ' + word + ' out, including through a pause', () => {
    const beats = new WindowBeats();
    assert.equal(beats.play(word, selected, 'line'), false);
    assert.equal(beats.active, false);
    assert.deepEqual(beats.played, []);
    for (let i = 0; i < 120; i++) {
      const out = beats.frame(1 / 60, { armsHeld: false, speaking: i < 30 || i >= 90 });
      assert.deepEqual(out.slots, {});
      assert.deepEqual(out.named, {});
    }
    assert.equal(beats.play(word, { ...selected, faceOwned: false }), true);
    assert.deepEqual(beats.played, [word]);
  });
}

test('a picked face holds only the expression beats; gestures and head motion play, an unpicked face plays all', () => {
  const beats = new WindowBeats();
  assert.equal(beats.play('smile-warm', selected), false);
  assert.equal(beats.play('smile-warm', { ...selected, faceOwned: false }), true);
  assert.equal(beats.play('tilt', selected), true);
  assert.equal(beats.play('v', selected), true);
  assert.equal(beats.play('v', { ...selected, armsHeld: true }), false);
  assert.equal(beats.play('tilt', { ...selected, shown: false }), false);
});
