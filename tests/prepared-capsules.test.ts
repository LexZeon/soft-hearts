import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, BufferGeometry, Float32BufferAttribute, Group, Skeleton, SkinnedMesh } from 'three';
import { prepareOwnBoneCapsules } from '../src/foundation/capsule-batches';
import { setBodyCapsuleSource, measureBodyCapsules } from '../src/foundation/body-capsules';
import { prepareWindowCapsules } from '../src/unbound/window-mode/prepare-capsules';

function rod() {
  const frame = new Group(), bone = new Bone(), tip = new Bone();
  frame.add(bone); bone.add(tip); tip.position.y = 12;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(Array.from({ length: 12 }, (_, i) => [0, i + 1, 0]).flat(), 3));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(new Float32Array(12).fill(1), 1));
  geometry.setAttribute('skinIndex', new Float32BufferAttribute(new Float32Array(12), 1));
  const mesh = new SkinnedMesh(geometry);
  mesh.bind(new Skeleton([bone]));
  return { mesh, frame, tip, bone };
}

test('first use keeps the live joint and radius scale even after preparing a different fit', () => {
  const { mesh, frame, tip, bone } = rod();
  const work = prepareOwnBoneCapsules([mesh]);
  let last = work.next();
  while (!last.done) last = work.next();
  tip.position.y = 1;
  bone.scale.setScalar(2);
  const fit = last.value(frame);
  assert.equal(fit.length, 1);
  // The shorter child loses to the centre. Sorted distance at rank 10 is 11 - 6.5.
  assert.deepEqual(fit[0].b.toArray(), [0, 6.5, 0]);
  assert.equal(fit[0].r, 9);
});

test('a superseded load never publishes a partial fit', async () => {
  const { mesh } = rod();
  let calls = 0, kept = false;
  setBodyCapsuleSource(mesh, () => { kept = true; return []; });
  assert.equal(await prepareWindowCapsules(mesh, null, () => ++calls < 2), false);
  measureBodyCapsules(mesh);
  assert.ok(kept);
});
