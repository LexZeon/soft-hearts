import test from 'node:test';
import assert from 'node:assert/strict';
import { PERFORMANCE_KNOBS, quietContentRollOn, setQuietContentRollEnabled as setContentRollStudyEnabled, setReactionStudyEnabled } from '../shared/behaviors/performance';
import { WindowBeats } from '../src/unbound/window-mode/window-beats';

const gates = { shown: true, asleep: false, faceOwned: false, armsHeld: false };

test('the quieter content roll is off by default, in the knob table', () => {
  assert.equal(PERFORMANCE_KNOBS.reaction.quietContentRoll, false);
  assert.equal(quietContentRollOn(), false);
  assert.ok(PERFORMANCE_KNOBS.reaction.quietContentRollScale > 0 && PERFORMANCE_KNOBS.reaction.quietContentRollScale < 1);
  setContentRollStudyEnabled(true);
  assert.equal(quietContentRollOn(), true);
  setContentRollStudyEnabled(null);
  assert.equal(quietContentRollOn(), false);
});

test('only a new accepted solo content phrase softens its roll, including the held return', () => {
  function sample(word: string, study?: boolean, stop = 'return') {
    if (study !== undefined) setContentRollStudyEnabled(study);
    else setContentRollStudyEnabled(null);
    const beats = new WindowBeats(), owner = {};
    assert.ok(beats.play(word, gates, true));
    const reaction = beats.reaction!;
    const frames = [];
    for (let f = 3; f <= 180; f++) {
      if (f === 40 && study !== undefined) setContentRollStudyEnabled(!study); // freeze at acceptance
      const a = reaction.step(1 / 60, { ...beats.reactionCue, owner, actor: 'a', voice: f >= 39 && f < 78,
        x: f < 54 || (stop === 'return' && f >= 90) ? 0 : .88, blocked: stop === 'held' && f === 70 });
      frames.push({ ...a, open: reaction.openForReturn, moving: reaction.moving });
    }
    return frames;
  }
  try {
    setReactionStudyEnabled(true);
    const baseline = sample('content');
    assert.deepEqual(sample('content', false), baseline);
    for (const word of ['smile-warm', 'smile-small']) assert.deepEqual(sample(word, true), sample(word, false));
    for (const stop of ['return', 'held', 'timeout']) {
      const a = sample('content', false, stop), b = sample('content', true, stop);
      assert.ok(a.some(r => Math.abs(r.roll) > .04));
      assert.equal(a.at(-1)!.moving, false);
      if (stop === 'held') assert.ok(b.slice(67).every(r => !r.moving && !r.roll));
      assert.deepEqual(b.map(r => r.moving), a.map(r => r.moving));
      for (let i = 0; i < a.length; i++) {
        const { roll, ...rest } = a[i], { roll: candidate, ...same } = b[i];
        assert.deepEqual(same, rest);
        assert.ok(Math.abs(candidate - PERFORMANCE_KNOBS.reaction.quietContentRollScale * roll) < 1e-12, stop + ' F' + (i + 3));
      }
    }
    setContentRollStudyEnabled(true);
    const beats = new WindowBeats();
    assert.equal(beats.play('content', { ...gates, faceOwned: true }), false);
    assert.equal(beats.reaction, null);
    assert.ok(beats.play('smile-small', gates, true));
    assert.ok(beats.play('content', gates, true));
    assert.equal(beats.reaction, null);
    setReactionStudyEnabled(false);
    const off = new WindowBeats();
    assert.ok(off.play('content', gates, true));
    assert.equal(off.reaction, null);
  } finally {
    setContentRollStudyEnabled(null);
    setReactionStudyEnabled(null);
  }
});
