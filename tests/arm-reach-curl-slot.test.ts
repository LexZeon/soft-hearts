// Codex T-1106 fix test (docs/claude/2026-12-15-arm-gesture-capability.md): the back of the hand to the cheek from straight fingers. A full hand
// keeps the curl formula on all 12 joints; a hand whose index lacks its last joint keeps each of its 11 joints as on the full hand (before the
// fix the right middle root was 18.15 deg where 13.61 deg was expected). Real ArmReach on the synthetic MMD body with a sphere head.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Float32BufferAttribute, Quaternion, Skeleton, SphereGeometry } from 'three';
import { armBody, boneOf } from './helpers/arm-body';
import { ArmReach } from '../src/unbound/arm-reach';
import { substeps } from '../src/unbound/dynamics';

function posedHand(short: boolean) {
  const mesh = armBody(), wrist = boneOf(mesh, '右手首'), bones = mesh.skeleton.bones.slice();
  const add = (name: string, parent: Bone, x: number, z = 0) => {
    const b = new Bone();
    b.name = name; b.position.set(x, 0, z); parent.add(b); bones.push(b);
    return b;
  };
  // ui-zh-ok: MMD bone names in a synthetic hand.
  for (const digit of ['人', '中', '薬', '小']) {
    const name = '右' + digit + '指';
    const first = digit === '薬' ? add(name + '１', wrist, -0.65, 0.1) : boneOf(mesh, name + '１');
    const second = add(name + '２', first, -0.45);
    if (!short || digit !== '人') add(name + '３', second, -0.3);
  }
  mesh.updateMatrixWorld(true);
  mesh.skeleton.dispose(); mesh.bind(new Skeleton(bones));
  const head = bones.indexOf(boneOf(mesh, '頭')), g = new SphereGeometry(0.95, 16, 12).translate(0, 15, 0);
  const n = g.getAttribute('position').count;
  g.setAttribute('skinIndex', new Float32BufferAttribute(Array(n).fill(head), 1));
  g.setAttribute('skinWeight', new Float32BufferAttribute(Array(n).fill(1), 1));
  mesh.geometry.dispose(); mesh.geometry = g;
  const reach = new ArmReach(mesh);
  assert(reach.available);
  reach.set({ left: null, right: { pose: 'cheek-back', weight: 1, wave: 0 } });
  const { count, h } = substeps(1 / 60);
  for (let i = 0; i < count * 150; i++) reach.advance(h);
  reach.apply(() => {});
  assert(reach.raised > 0.9);
  const angles = new Map<string, number>();
  for (const b of bones) if (/^右[人中薬小]指[１２３]$/u.test(b.name)) angles.set(b.name, b.quaternion.angleTo(new Quaternion()) * 180 / Math.PI);
  g.dispose(); mesh.skeleton.dispose();
  return { angles, weight: reach.raised };
}

test('missing index distal joint leaves the curl of every surviving joint unchanged', () => {
  const full = posedHand(false), short = posedHand(true);
  assert.equal(full.angles.size, 12);
  assert.equal(short.angles.size, 11);
  assert.equal(short.weight, full.weight);
  for (const [name, value] of full.angles) {
    const expected = 75 * 0.55 ** 2 * [0.6, 1, 0.8]['１２３'.indexOf(name.slice(-1))] * full.weight;
    assert(Math.abs(value - expected) < 1e-6, name + ' full');
  }
  for (const [name, value] of short.angles) {
    const ref = full.angles.get(name)!;
    assert(Math.abs(value - ref) < 1e-6, name + ' missing index tip: ' + value + ' vs ' + ref);
  }
});
