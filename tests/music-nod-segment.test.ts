import test from 'node:test';
import assert from 'node:assert/strict';
import { MusicNod } from '../src/stage/music-nod';
import { MUSIC_NEW_SONG_GAP_S } from '../src/stage/music-choice';

type Gap = 'off' | 'rollback' | 'silence' | 'short';
function segment(gap: Gap, fps: number) {
  const nod = new MusicNod();
  const step = (time: number, kick: boolean, quiet = false) => {
    nod.update({ time, rms: quiet ? 0 : kick ? .4 : .14, low: quiet ? 0 : kick ? .8 : .1, mid: quiet ? 0 : .2, high: quiet ? 0 : .1 });
    if (kick) nod.update({ time, rms: .4, low: .8, mid: .2, high: .1 }); // duplicate
    nod.frame(1 / fps, .7);
  };
  nod.setActive(true);
  for (let i = 0; i < fps * 6; i++) step(i / fps, i % (fps / 2) === 0);
  assert.ok(nod.getState().beat.lock > .8);
  const tail: number[] = [];
  const seconds = gap === 'short' ? .5 : MUSIC_NEW_SONG_GAP_S + 1;
  if (gap === 'off' || gap === 'short') {
    nod.setActive(false);
    for (let i = 0; i < fps * seconds; i++) {
      if (nod.busy) nod.frame(1 / fps, .7);
      tail.push(nod.getState().headX);
    }
    nod.setActive(true);
  } else if (gap === 'silence') {
    for (let i = 0; i < fps * seconds; i++) step(6 + i / fps, false, true);
  }
  const start = gap === 'rollback' ? 0 : 6 + seconds;
  const frames = [];
  for (let i = 0; i <= fps * 2; i++) {
    const kick = i === 0 || (i >= fps && i % (fps / 2) === 0);
    step(start + i / fps, kick);
    const { beat, headX } = nod.getState();
    frames.push({ t: i / fps, kick, kicks: beat.kicks, lock: beat.lock, headX });
  }
  return { frames, tail };
}

for (const gap of ['off', 'rollback', 'silence'] as const) {
  test('fresh nod phase on ' + gap + ', including first new pulse and unchanged release', () => {
    for (const fps of [30, 60, 120]) {
      const next = segment(gap, fps);
      assert.equal(next.frames[0].kicks, 1);
      assert.equal(next.frames[fps - 1].lock, 0);
      assert.equal(next.frames[fps].kicks, 2);
      assert.deepEqual(next.frames.filter(f => f.kick).map(f => f.kicks), [1, 2, 3, 4]);
      assert.ok(Math.max(...next.frames.slice(Math.floor(fps / 3), Math.ceil(.65 * fps)).map(f => f.headX)) < .005);
      assert.ok(next.frames[2 * fps].lock > 0);
      if (gap === 'off') {
        assert.ok(next.tail[0] > 0 && next.tail.at(-1) === 0);
        assert.ok(next.frames.slice(0, fps).every(f => f.headX === 0));
      }
    }
  });
}

test('a short break preserves the old rhythm and eased release', () => {
  const { frames } = segment('short', 60);
  // The old rhythm stays: the beat kept its lock and was not restarted (kicks go on counting from the first six seconds).
  assert.ok(frames[0].kicks > 4 && frames[0].lock > .5);
  assert.ok(Math.max(...frames.slice(20, 39).map(f => f.headX)) > .02);
});

test('stalled input does not mask the first equal-height kick after the gap', () => {
  const n = new MusicNod();
  n.setActive(true);
  const kick = { rms: .4, low: .8, mid: .2, high: .1 };
  n.update({ time: 1, ...kick });
  n.frame(1 / 60, .7);
  n.update({ time: 1 + MUSIC_NEW_SONG_GAP_S, ...kick });
  assert.equal(n.getState().engine.pulse, true);
  assert.equal(n.getState().beat.kicks, 1);
});
