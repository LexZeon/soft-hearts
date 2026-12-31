import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Skeleton, SkinnedMesh } from 'three';
import { RpsMatch } from '../shared/initiative/rps-match';
import { type RpsHand } from '../shared/initiative/rps';
import { RpsPerformance, rpsStageCue } from '../src/initiative/rps-performance';

function model() {
  const mesh = new SkinnedMesh(), bones: Bone[] = [];
  function add(name: string, parent: Bone | SkinnedMesh, x: number, z = 0) {
    const bone = new Bone(); bone.name = name; bone.position.set(x, 0, z);
    parent.add(bone); bones.push(bone); return bone;
  }
  const chest = add('上半身', mesh, 0);
  const wrist = add('右手首', add('右ひじ', add('右腕', chest, -1), -1), -1);
  for (const [i, name] of ['人指', '中指', '薬指', '小指'].entries()) {
    let parent = wrist;
    for (let j = 1; j <= 3; j++) parent = add('右' + name + j, parent, -0.1, j === 1 ? 0.05 * (1 - i) : 0);
  }
  mesh.updateMatrixWorld(true); mesh.bind(new Skeleton(bones)); return mesh;
}

function game(hand: RpsHand) {
  const match = new RpsMatch({ id: 'a', origin: 'user', habits: null, firstTo: 1, maxRounds: 1, first: { hand, intent: 'fair' },
    random: () => 0.9, nonce: () => 'n', style: { readChance: 0, teaseChance: 0 } }, 0);
  const input = { round: 1, hand: 'rock', source: 'click' } as const;
  assert.equal(match.throwHand(input, 10), 'accepted');
  assert.equal(match.throwHand(input, 11), 'duplicate');
  const ready = match.view(12, null);
  const step = () => { const time = match.deadline()!; match.advance(time); return match.view(time, null); };
  step(); const reveal = step(), end = step();
  assert.equal(ready.revealed, null);
  assert.equal(reveal.phase, 'reveal'); assert.equal(end.phase, 'end');
  assert.equal(end.outcome, hand === 'paper' ? 'her' : hand === 'rock' ? 'draw' : 'user');
  assert.deepEqual(end.score, reveal.score);
  return { ready, reveal, end };
}

function play(p: RpsPerformance, mesh: SkinnedMesh | null, fps: number, frames: number) {
  for (let i = 0; i < frames; i++) p.frame(1 / fps, mesh);
}

for (const fps of [30, 60]) {
  for (const phase of ['ready', 'reveal', 'end'] as const) test('same game, new mesh during ' + phase + ' at ' + fps, () => {
    const view = game('paper')[phase], p = new RpsPerformance();
    p.cue(rpsStageCue(view)); play(p, model(), fps, fps);
    play(p, null, fps, 1);
    p.cue(rpsStageCue(view));
    const next = model(); play(p, next, fps, 1);
    assert.ok(p.getState().presence < 0.1);
    play(p, next, fps, 2 * fps - 1);
    assert.equal(p.armAim()?.weight, 1);
    assert.ok(p.activity(null)); assert.equal(p.getState().shape, phase === 'ready' ? 'rock' : 'paper');
  });
  for (const hand of ['rock', 'scissors', 'paper'] as const) test('first frame at end retains ' + hand + ' at ' + fps, () => {
    const { end } = game(hand), p = new RpsPerformance();
    p.cue(rpsStageCue(end)); play(p, model(), fps, fps * 2);
    assert.equal(p.getState().shape, hand);
    const fingers = p.armAim()?.fingers?.fingers;
    assert.ok(fingers); assert.equal(fingers[0][0][0], hand === 'rock' ? 80 : hand === 'paper' ? 2 : 0);
    assert.equal(fingers[3][0][0], hand === 'paper' ? 2 : 80);
  });
  test('clear before and after first frame suppresses the old result at ' + fps, () => {
    for (const seen of [0, fps]) {
      const p = new RpsPerformance(); p.cue(rpsStageCue(game('scissors').end)); play(p, model(), fps, seen);
      p.cue(null); play(p, model(), fps, 1);
      assert.equal(p.armAim(), null); assert.equal(p.activity(null), null); assert.equal(p.active, false);
    }
  });
}
