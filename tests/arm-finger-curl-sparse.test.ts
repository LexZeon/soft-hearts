// Codex T-1106 (docs/claude/2026-12-15-arm-gesture-capability.md): with no hand-shape table and a positive curl (the back of the hand to the
// cheek, a fingertip to the chin), each finger joint bends by its own joint's share. Before the fix the share came from the bone's place in the
// arm layer's filtered finger list, so an index without its last joint moved every later finger's shares by one (the middle's three joints
// 17.2°, 26.3°, 21.8° became 21.8°, 17.2°, 26.3°). The hand-shape path had the same slip for a finger missing its middle joint (its last joint
// took the middle joint's shape: a V's curled little finger 95° instead of 65°). Real ArmReach on the synthetic MMD body (tests/helpers/arm-body.ts) with a sphere head.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Float32BufferAttribute, Quaternion, Skeleton, SphereGeometry } from 'three';
import { ArmReach } from '../src/unbound/arm-reach';
import type { HandPose } from '../src/unbound/arm-reach-types';
import { armBody, boneOf } from './helpers/arm-body';

const FINGERS = ['人指', '中指', '薬指', '小指'];
const LATER = ['中指', '薬指', '小指'].flatMap(f => ['１', '２', '３'].map(d => `右${f}${d}`));

/** The right hand's finger rotations (local) after a held pose; `missing`: a right finger joint left out (e.g. '人指３'). */
function fingers(pose: HandPose, missing: string | null): Map<string, Quaternion> {
  const mesh = armBody(), bones = mesh.skeleton.bones.slice();
  for (const prefix of ['左', '右']) {
    const wrist = boneOf(mesh, `${prefix}手首`), s = prefix === '左' ? 1 : -1;
    FINGERS.forEach((finger, n) => {
      let parent = n === 2 ? wrist : boneOf(mesh, `${prefix}${finger}１`);
      for (const joint of n === 2 ? ['１', '２', '３'] : ['２', '３']) {
        if (prefix === '右' && `${finger}${joint}` === missing) continue;
        const bone = new Bone(); bone.name = `${prefix}${finger}${joint}`;
        bone.position.set(joint === '１' ? 0.65 * s : 0.35 * s, 0, joint === '１' ? 0.1 : 0);
        parent.add(bone); bones.push(bone); parent = bone;
      }
    });
  }
  mesh.updateMatrixWorld(true); mesh.skeleton.dispose(); mesh.bind(new Skeleton(bones));
  // Her own head surface (a skinned sphere on the head bone), so the face poses are hers to carry.
  const head = bones.indexOf(boneOf(mesh, '頭')), geometry = new SphereGeometry(0.95, 16, 12).translate(0, 15, 0), count = geometry.getAttribute('position').count;
  geometry.setAttribute('skinIndex', new Float32BufferAttribute(Array(count * 4).fill(0).map((_, i) => i % 4 ? 0 : head), 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(Array(count * 4).fill(0).map((_, i) => i % 4 ? 0 : 1), 4));
  mesh.geometry.dispose(); mesh.geometry = geometry;
  const reach = new ArmReach(mesh);
  assert.ok(reach.can('right', pose), `the sphere-headed body carries ${pose}`);
  reach.set({ left: null, right: { pose, wave: 0, weight: 1 } });
  for (let i = 0; i < 300; i++) reach.advance(1 / 60);
  reach.apply(() => {});
  const out = new Map(mesh.skeleton.bones.filter(b => b.name.startsWith('右') && b.name.includes('指')).map(b => [b.name, b.quaternion.clone()]));
  mesh.skeleton.dispose(); geometry.dispose();
  return out;
}

for (const pose of ['cheek-back', 'chin', 'cheek'] as const) {
  test(`${pose}: an index without its last joint leaves the middle, ring and little fingers' bend as on a complete hand`, () => {
    const complete = fingers(pose, null), short = fingers(pose, '人指３');
    let worst = 0, bent = 0;
    for (const name of LATER) {
      worst = Math.max(worst, complete.get(name)!.angleTo(short.get(name)!));
      bent = Math.max(bent, complete.get(name)!.angleTo(new Quaternion()));
    }
    assert.ok(bent > 0.005, `${pose} bends the fingers at all (max ${(bent * 180 / Math.PI).toFixed(3)}°)`);
    assert.ok(worst < 1e-6, `${pose}: later fingers differ by ${(worst * 180 / Math.PI).toFixed(3)}°`);
  });
}

test('vsign (a hand-shape table): a little finger without its middle joint bends its last joint by the last joint\'s shape, not the middle one\'s', () => {
  const complete = fingers('vsign', null), short = fingers('vsign', '小指２');
  const degrees = (q: Quaternion) => q.angleTo(new Quaternion()) * 180 / Math.PI;
  const want = degrees(complete.get('右小指３')!), got = degrees(short.get('右小指３')!);
  assert.ok(want > 50, `the V curls the little finger's last joint (${want.toFixed(1)}°)`);
  assert.ok(Math.abs(got - want) < 3, `last joint ${got.toFixed(1)}° on the short finger, ${want.toFixed(1)}° on the complete one`);
  for (const name of ['右人指３', '右中指３', '右薬指３']) assert.ok(complete.get(name)!.angleTo(short.get(name)!) < 1e-6, name);
});
