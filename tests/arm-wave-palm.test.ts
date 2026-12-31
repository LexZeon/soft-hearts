// Codex T-1103 (docs/claude/2026-12-15-arm-gesture-capability.md): the small wave puts the palm's pad on its goal with every finger layout, on both
// hands: complete, an index without its last joint, roots only, no middle root. Before the fix the arm layer took the palm from a place in its
// filtered finger list (the middle's second joint, or the wrist), 19.8 / 30.8 mm off. Real ArmReach on the synthetic MMD body (tests/helpers/arm-body.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Quaternion, Skeleton, Vector3 } from 'three';
import { ArmReach } from '../src/unbound/arm-reach';
import { MMD_UNIT_M } from '../shared/unbound/world';
import { armBody, boneOf } from './helpers/arm-body';

for (const [side, prefix, sign] of [['left', '左', 1], ['right', '右', -1]] as const) {
  for (const hand of ['complete', 'short index', 'roots only', 'missing middle']) {
    test(side + ' small wave reaches with the palm: ' + hand, () => {
      const mesh = armBody();
      const bone = (name: string) => boneOf(mesh, prefix + name);
      const world = (name: string) => bone(name).getWorldPosition(new Vector3()).multiplyScalar(MMD_UNIT_M);
      const bones = mesh.skeleton.bones.slice();
      if (hand === 'missing middle') {
        const middle = bone('中指１');
        middle.removeFromParent();
        bones.splice(bones.indexOf(middle), 1);
      }
      if (hand !== 'roots only') {
        for (const finger of ['人指', '中指', '小指']) {
          if (hand === 'missing middle' && finger === '中指') continue;
          let parent = bone(finger + '１');
          for (const joint of ['２', '３']) {
            if (hand === 'short index' && finger === '人指' && joint === '３') continue;
            const child = new Bone();
            child.name = prefix + finger + joint;
            child.position.x = sign * (joint === '２' ? 0.45 : 0.3);
            parent.add(child);
            bones.push(child);
            parent = child;
          }
        }
        mesh.updateMatrixWorld(true);
        mesh.skeleton.dispose();
        mesh.bind(new Skeleton(bones));
      }
      const reach = new ArmReach(mesh);
      const goal = world('腕').add(new Vector3(-0.02 * sign, -0.06, 0.2));
      const wave = { pose: 'wave-small', wave: 0, weight: 1 } as const;
      reach.set({ left: side === 'left' ? wave : null, right: side === 'right' ? wave : null });
      for (let i = 0; i < 300; i++) reach.advance(1 / 60);
      reach.apply(() => {});
      // Reconstruct the pad centre from the posed bones, without using the solver's offset.
      const knuckle = hand === 'missing middle' ? world('人指１').lerp(world('小指１'), 0.5) : world('中指１');
      const pad = new Vector3(0, -0.01, 0).applyQuaternion(bone('手首').getWorldQuaternion(new Quaternion()));
      const miss = world('手首').lerp(knuckle, 0.55).add(pad).distanceTo(goal);
      mesh.skeleton.dispose();
      mesh.geometry.dispose();
      assert.ok(miss < 0.001, 'palm miss (mm): ' + miss * 1000);
    });
  }
}
