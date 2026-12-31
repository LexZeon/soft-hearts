import test from 'node:test';
import assert from 'node:assert/strict';
import { UnboundMouth } from '../src/unbound/mouth';
import { composeFeedMouth } from '../shared/behaviors/part-mix/mouth';

type Scene = 'stop' | 'loud' | 'next' | 'hold' | 'stall' | 'system' | 'feed' | 'filler';
function trace(fps: number, scene: Scene) {
  let t = 1;
  const dt = 1 / fps, weights = [0, .27];
  const m = new UnboundMouth(weights, 0, { i: 1 }, { clock: () => t });
  function speak(key: string, value: number) {
    m.voiceCue({ kind: 'levels', key, aheadMs: 0, stepMs: 40, levels: Array(25).fill(value) });
    m.voiceCue({ kind: 'start', key, text: 'x', voiced: true });
  }
  m.speaking(true);
  if (scene !== 'stall') speak('r#0', scene === 'loud' || scene === 'hold' ? .3 : 0);
  for (let i = 0; i < fps / 2; i++) { t += dt; m.restore(); m.apply(dt); }
  const initial = weights[0];
  m.speaking(false);
  if (scene === 'hold') m.voiceCue({ kind: 'hold', aheadMs: 0 });
  else if (scene !== 'stall') m.voiceCue({ kind: 'stop' });
  const out = [];
  for (let i = 1; i <= fps; i++) {
    t += dt;
    if (i === fps / 10) {
      if (scene === 'next' || scene === 'hold') { speak(scene === 'next' ? 'new#0' : 'r#0', .3); m.speaking(true); }
      if (scene === 'filler') m.fillerSound(.6);
      if (scene === 'system' || scene === 'stall') m.speaking(true);
    }
    m.restore();
    assert.deepEqual(weights, [0, .27]);
    m.apply(dt, scene === 'feed' ? lip => composeFeedMouth(lip, .41, 1) : null);
    out.push({ t: i / fps, aa: weights[0], manual: weights[1], held: m.voiced, talk: m.talk });
  }
  m.restore();
  assert.deepEqual(weights, [0, .27]);
  return { initial, out };
}

for (const fps of [10, 20, 60]) {
  test('explicit stop does not reopen a quiet mouth at ' + fps + ' fps', () => {
    const fixed = trace(fps, 'stop');
    assert.equal(fixed.initial, 0);
    assert.equal(Math.max(...fixed.out.map(f => f.aa)), 0);
    const loud = trace(fps, 'loud');
    assert.ok(loud.out.every((f, i) => f.aa <= (i ? loud.out[i - 1].aa : loud.initial)));
  });
  test('feed, existing morph, stall, pause and fresh speech at ' + fps + ' fps', () => {
    assert.ok(trace(fps, 'feed').out.every(f => f.aa === .41 && f.manual === .27));
    // A stall (no stop at all) and a held voice keep the beat they always had: the hold still opens the mouth.
    assert.ok(trace(fps, 'stall').out.some(f => f.aa > .1));
    for (const s of ['next', 'hold', 'system', 'filler'] as const) assert.ok(trace(fps, s).out[fps / 10 - 1].aa > 0);
  });
}

test('a stop that arrives late, while a new system-voice reply is already speaking, does not shut that reply', () => {
  let t = 1;
  const weights = [0, 0], m = new UnboundMouth(weights, 0, {}, { clock: () => t });
  m.speaking(true);
  m.speaking(false);
  m.speaking(true);
  m.voiceCue({ kind: 'stop' });
  let top = 0;
  for (let i = 0; i < 60; i++) { t += 1 / 60; m.restore(); m.apply(1 / 60); top = Math.max(top, weights[0]); }
  assert.ok(top > .1);
});
