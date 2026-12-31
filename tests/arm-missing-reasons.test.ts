// DeepSeek c605 4.1 (docs/claude/2026-12-20-missing-hand-receipt-and-wave-wording.md): the arm layer builds no side for a hand in several cases, and the
// receipt used to call every one "no-hand-side", also a hand whose arm and two finger roots exist. Each case now names its real cause; a hand that is built
// never says missing. Synthetic skeletons only (the bones are built the way an MMD import has them); the right hand is varied, the left stays whole.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Float32BufferAttribute, Skeleton, SkinnedMesh, SphereGeometry, Uint16BufferAttribute } from 'three';
import { ArmReach } from '../src/unbound/arm-reach';
import { armAbilityOf } from '../src/unbound/arm-ability';
import { syntheticStandardBody } from './helpers/unbound-vrm';
import { syntheticVrm } from './helpers/synthetic-vrm';

type Variant = 'whole' | 'no-elbow' | 'no-roots' | 'index-only' | 'little-only' | 'half-width-middle' | 'wrist-on-chest' | 'no-middle';

function skeleton(variant: Variant) {
  const geometry = new SphereGeometry(1, 16, 12).translate(0, 10, 0);
  const mesh = new SkinnedMesh(geometry), bones: Bone[] = [];
  const add = (parent: Bone | null, name: string, x: number, y: number, z = 0) => {
    const bone = new Bone(); bone.name = name; bone.position.set(x, y, z); (parent ?? mesh).add(bone); bones.push(bone); return bone;
  };
  const chest = add(null, '上半身', 0, 7);
  add(chest, '頭', 0, 3);
  for (const [prefix, s] of [['左', 1], ['右', -1]] as const) {
    const v = s < 0 ? variant : 'whole';
    const upper = add(chest, `${prefix}腕`, s * 1.4, 1);
    const elbow = v === 'no-elbow' ? null : add(upper, `${prefix}ひじ`, s * 2.5, -0.6);
    const wrist = add(v === 'wrist-on-chest' ? chest : elbow ?? upper, `${prefix}手首`, s * 2.1, -0.5);
    if (v !== 'no-roots' && v !== 'little-only') add(wrist, `${prefix}人指１`, s * 0.65, 0, 0.22);
    if (v !== 'no-middle' && v !== 'index-only' && v !== 'no-roots' && v !== 'little-only') add(wrist, `${prefix}中指${v === 'half-width-middle' ? '1' : '１'}`, s * 0.65, 0);
    if (v !== 'no-roots' && v !== 'index-only') add(wrist, `${prefix}小指１`, s * 0.65, 0, -0.22);
  }
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4));
  mesh.updateMatrixWorld(true);
  mesh.bind(new Skeleton(bones));
  return { mesh, dispose: () => geometry.dispose() };
}
const asked = (reach: ArmReach, side: 'left' | 'right') => {
  reach.set({ left: side === 'left' ? { pose: 'wave-small', weight: 1, wave: 0.5 } : null, right: side === 'right' ? { pose: 'wave-small', weight: 1, wave: 0.5 } : null });
  reach.advance(1 / 30);
  return reach.receipts.get(side);
};

const cases: readonly [Variant, string | null][] = [
  ['no-elbow', 'no-arm-chain'], ['no-roots', 'no-finger-roots'], ['index-only', 'finger-roots-incomplete'], ['little-only', 'finger-roots-incomplete'],
  ['half-width-middle', 'finger-names-unclear'], ['wrist-on-chest', 'nonstandard-chain'], ['no-middle', null], ['whole', null],
];
for (const [variant, reason] of cases) test(`${variant}: ${reason ? `the right hand has no side because of ${reason}` : 'the right hand is built, never missing'}`, () => {
  const { mesh, dispose } = skeleton(variant);
  const reach = new ArmReach(mesh);
  const receipt = asked(reach, 'right');
  if (reason) { assert.equal(receipt?.state, 'missing'); assert.equal(receipt?.reason, reason); assert.deepEqual(armAbilityOf(reach).right, []); }
  else { assert.notEqual(receipt?.state, 'missing'); assert.equal(receipt?.reason, undefined); assert.ok(armAbilityOf(reach).right.includes('wave-small')); }
  assert.equal(asked(reach, 'left')?.state === 'missing', false, 'the whole left hand is built whatever the right is');
  dispose();
});

test('a VRM body with an arm chain and index/thumb roots only (DeepSeek c605 repro) is "finger-roots-incomplete", not "no-hand-side"', async () => {
  const { mesh, model } = await syntheticStandardBody('1.0', syntheticVrm({ face: 'full', fingers: false }));
  const receipt = asked(new ArmReach(mesh, model), 'right');
  assert.equal(receipt?.state, 'missing');
  assert.equal(receipt?.reason, 'finger-roots-incomplete');
});
