// c606 review: the arm receipt reason still depends on which finger is misnumbered when another fault is present.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Bone, Float32BufferAttribute, Skeleton, SkinnedMesh, SphereGeometry, Uint16BufferAttribute } from 'three';
import { ArmReach } from '../src/unbound/arm-reach';

type Variant = { inverted: 'middle' | 'little' | 'ring' | 'none'; noIndex: boolean; halfWidthMiddle?: boolean };

function skeleton(variant: Variant) {
  const geometry = new SphereGeometry(1, 16, 12).translate(0, 10, 0);
  const mesh = new SkinnedMesh(geometry), bones: Bone[] = [];
  const add = (parent: Bone | null, name: string, x: number, y: number, z = 0) => {
    const b = new Bone(); b.name = name; b.position.set(x, y, z); (parent ?? mesh).add(b); bones.push(b); return b;
  };
  const chest = add(null, '上半身', 0, 7); add(chest, '頭', 0, 3);
  for (const [prefix, s] of [['左', 1], ['右', -1]] as const) {
    const v = s < 0 ? variant : { inverted: 'none' as const, noIndex: false };
    const upper = add(chest, `${prefix}腕`, s * 1.4, 1);
    const elbow = add(upper, `${prefix}ひじ`, s * 2.5, -0.6);
    const wrist = add(elbow, `${prefix}手首`, s * 2.1, -0.5);
    const joint = (finger: string, z: number, mode: 'normal' | 'inverted' | 'absent', half = false) => {
      if (mode === 'absent') return;
      if (mode === 'inverted') {
        const parent = add(wrist, `${prefix}${finger}２`, s * 0.2, 0, z);
        add(parent, `${prefix}${finger}１`, s * 0.45, 0, 0);
      } else {
        add(wrist, `${prefix}${finger}${half ? '1' : '１'}`, s * 0.65, 0, z);
      }
    };
    joint('人指', 0.22, v.noIndex ? 'absent' : 'normal');
    joint('中指', 0, v.inverted === 'middle' ? 'inverted' : 'normal', v.halfWidthMiddle === true);
    joint('小指', -0.22, v.inverted === 'little' ? 'inverted' : 'normal');
    joint('薬指', 0, v.inverted === 'ring' ? 'inverted' : 'normal');
  }
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4));
  mesh.updateMatrixWorld(true); mesh.bind(new Skeleton(bones));
  return { mesh, dispose: () => geometry.dispose() };
}

function rightReason(variant: Variant) {
  const { mesh, dispose } = skeleton(variant);
  const reach = new ArmReach(mesh);
  reach.set({ left: null, right: { pose: 'wave-small', weight: 1, wave: 0.5 } });
  reach.advance(1 / 30);
  const receipt = reach.receipts.get('right');
  dispose();
  return receipt?.reason;
}

test('a misnumbered middle or ring finger is "finger-numbering-unreadable" before a missing root or unclear names, like index/little', () => {
  // With the index root absent, a misnumbered little finger already reports unreadable first.
  assert.equal(rightReason({ inverted: 'little', noIndex: true }), 'finger-numbering-unreadable');
  // The same second fault with a misnumbered middle finger reports the missing root instead (order depends on the finger).
  assert.equal(rightReason({ inverted: 'middle', noIndex: true }), 'finger-numbering-unreadable');
  // With the middle named 中指1 (half-width), a misnumbered ring finger reports unclear names instead of unreadable numbering.
  assert.equal(rightReason({ inverted: 'ring', noIndex: false, halfWidthMiddle: true }), 'finger-numbering-unreadable');
});
