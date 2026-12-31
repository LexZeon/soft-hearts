/**
 * DeepSeek C-571: a body whose game arm cannot be aimed (no arm bones, or the window's reach picked no hand) has a rig whose
 * upper, elbow and wrist are null and whose rest and designed vectors are all zero. The arm's own timing (armSeconds → spanDegrees) and the readouts
 * (getState) must never go non-finite for it: NaN must not reach the stage's readouts.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Skeleton, SkinnedMesh } from 'three';
import { RpsMatch } from '../shared/initiative/rps-match';
import { RpsPerformance, rpsStageCue } from '../src/initiative/rps-performance';

/** A chest and a head with eyes, and arms only when `arms` is given: 'upper' (the upper arm alone), 'full' (right arm and fingers). */
function body(arms: 'none' | 'upper' | 'full'): SkinnedMesh {
  const mesh = new SkinnedMesh(), bones: Bone[] = [];
  const add = (name: string, parent: Bone | SkinnedMesh, x: number, y = 0, z = 0) => { const bone = new Bone(); bone.name = name; bone.position.set(x, y, z); parent.add(bone); bones.push(bone); return bone; };
  const chest = add('上半身', mesh, 0, 10);
  const head = add('頭', chest, 0, 5); add('左目', head, 0.3, 0.5, -0.4); add('右目', head, -0.3, 0.5, -0.4);
  if (arms !== 'none') {
    const upper = add('右腕', chest, -1, 2);
    if (arms === 'full') {
      const wrist = add('右手首', add('右ひじ', upper, -2, -0.6), -2, -0.5);
      for (const [i, name] of ['人指', '中指', '薬指', '小指'].entries()) { let parent = wrist; for (let j = 1; j <= 3; j++) parent = add('右' + name + j, parent, -0.1, 0, j === 1 ? 0.05 * (1 - i) : 0); }
    }
  }
  mesh.updateMatrixWorld(true); mesh.bind(new Skeleton(bones)); return mesh;
}

function ready() {
  const match = new RpsMatch({ id: 'a', origin: 'user', habits: null, firstTo: 1, maxRounds: 1, first: { hand: 'paper', intent: 'fair' },
    random: () => 0.9, nonce: () => 'n', style: { readChance: 0, teaseChance: 0 } }, 0);
  return match.view(1, null);
}

for (const [name, arms, only] of [['no arm bones, the window picked no hand', 'none', null], ['no arm bones, a hand picked', 'none', 'right'], ['the upper arm only (no elbow, no wrist)', 'upper', 'right'], ['no arm bones, the default side', 'none', undefined]] as const) {
  test(`${name}: presence and every readout stay finite through the whole game`, () => {
    for (const fps of [60, 30]) {
      const p = new RpsPerformance();
      if (only !== undefined) p.sideFor = () => only;
      const mesh = body(arms);
      p.cue(rpsStageCue(ready()));
      for (let i = 0; i < fps * 3; i++) {
        p.frame(1 / fps, mesh);
        const s = p.getState();
        for (const [key, value] of Object.entries(s)) if (typeof value === 'number') assert.ok(Number.isFinite(value) || (key === 'clearance' && value === Infinity), `${fps} fps frame ${i}: ${key} = ${value}`);
        assert.ok(!Number.isNaN(s.presence) && s.presence >= 0 && s.presence <= 1.0001, `presence ${s.presence}`);
      }
      assert.equal(p.getState().arm, false, 'no arm to aim');
      const rig = p.rigForTest();
      assert.ok(rig && !rig.upper && rig.restUpper.lengthSq() === 0, 'the zero-vector rig is the one under test');
      assert.equal(p.armAim()?.weight ?? 0, 0, 'nothing is written to an arm that is not there');
      p.cue(null);
      for (let i = 0; i < fps * 3; i++) p.frame(1 / fps, mesh);
      assert.ok(Number.isFinite(p.getState().presence));
      assert.equal(p.active, false, 'and the layer ends');
    }
  });
}
