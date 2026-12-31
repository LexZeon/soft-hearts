import assert from 'node:assert/strict';
import test from 'node:test';
import { Bone, BufferGeometry, Float32BufferAttribute, MeshBasicMaterial, Skeleton, SkinnedMesh, Uint16BufferAttribute } from 'three';
import { measureBodyCapsules, measureBoneCapsules } from '../src/foundation/body-capsules';
import { prepareWindowCapsules } from '../src/unbound/window-mode/prepare-capsules';

/** Three joints in a row, a dozen points round each. */
function limb(): SkinnedMesh {
  const bones = [0, 1, 2].map(() => new Bone()), place: number[] = [], joint: number[] = [], weight: number[] = [];
  bones[0].add(bones[1]); bones[1].add(bones[2]); bones[1].position.y = bones[2].position.y = 2;
  for (let b = 0; b < 3; b++) for (let i = 0; i < 12; i++) { place.push(Math.cos(i), b * 2 + i / 12, Math.sin(i)); joint.push(b, 0, 0, 0); weight.push(1, 0, 0, 0); }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(place, 3));
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(joint, 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(weight, 4));
  const mesh = new SkinnedMesh(geometry, new MeshBasicMaterial());
  mesh.add(bones[0]); mesh.updateMatrixWorld(true); mesh.bind(new Skeleton(bones));
  return mesh;
}

test('a window that is covered or minimized gets its model as well: the pieces do not wait for timers, which the browser slows to one a second there, later one a minute', async t => {
  const mesh = limb(), timer = globalThis.setTimeout, now = performance.now.bind(performance);
  let asked = 0, slices = 0;
  // Such a page: no short timer comes. Every look at the clock is a full slice later, so each step wants to let the page go on.
  globalThis.setTimeout = (() => { asked++; return 0; }) as unknown as typeof setTimeout;
  performance.now = () => now() + 10 * ++slices;
  t.after(() => { globalThis.setTimeout = timer; performance.now = now; });
  let done: boolean | null = null;
  void prepareWindowCapsules(mesh, null, () => true).then(value => { done = value; });
  for (let turn = 0; turn < 2_000 && done === null; turn++) await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(done, true, `still waiting after 2000 turns (${asked} timers asked for)`);
  assert.ok(slices > 3, 'positive control: it was cut into pieces');
  const shape = (list: ReturnType<typeof measureBoneCapsules>) => list.map(c => [c.bone, c.a.toArray(), c.b.toArray(), c.r]);
  assert.deepEqual(shape(measureBodyCapsules(mesh)), shape(measureBoneCapsules(mesh)));
});
