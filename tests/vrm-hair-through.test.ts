// docs/claude/2026-12-24-hair-through.md: long hair on a natively loaded VRM stays out of her back and shoulders, falls down when her
// head is tipped, rests on the table she sleeps on, and hangs exactly as before when she just stands. Synthetic VRM only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, BufferAttribute, BufferGeometry, Group, Matrix4, MeshBasicMaterial, Quaternion, Scene, Skeleton, SkinnedMesh, Vector3 } from 'three';
import { measureHairPlaces } from '../src/stage/vrm-spring/hair-colliders';
import type { LoadedModel } from '../src/stage/model-adapter/types';
import { VrmSpringPhysics } from '../src/stage/vrm-spring/vrm-springs';
import { nearestOnSegment } from '../src/stage/vrm-spring/spring-rig';
import { restHairOn, tipShare } from '../src/stage/vrm-spring/hair-rest';
import { SleepProps } from '../src/stage/sleep-props';
import { syntheticStandardBody } from './helpers/unbound-vrm';
import { syntheticVrm } from './helpers/synthetic-vrm';
import { PHYSICS_ON } from './helpers/vrm-spring-harness';

const M = 12.5;

/** The synthetic VRM with a body of some volume, her springs on; `plain`: without any runtime collider (the file's own only). */
async function hairOn(plain = false, bare = false) {
  const body = await syntheticStandardBody('1.0', syntheticVrm({ body: 'full', skirt: true }));
  body.mesh.updateMatrixWorld(true);
  // `bare`: a file with no colliders for its hair at all.
  const model = bare && body.model.physics.kind === 'vrm-spring' ? { ...body.model, bone: body.model.bone.bind(body.model), physics: { ...body.model.physics, groups: [] } } : body.model;
  const springs = plain || bare ? VrmSpringPhysics.of(model, { bodyColliders: !plain })! : body.springs!;
  springs.surfaceOwner = body.mesh;
  springs.configure(PHYSICS_ON);
  const head = body.model.bone('head')!;
  const hair = springs.rig.chains.find(chain => chain.name.startsWith('Hair'))!;
  const tip = () => { const j = hair.joints[hair.joints.length - 1]; return j.axis.clone().multiplyScalar(j.length).applyMatrix4(j.bone.matrixWorld); };
  const run = (seconds: number, pose?: (share: number) => void) => {
    for (let i = 1; i <= Math.round(seconds * 60); i++) {
      pose?.(Math.min(1, i / 60));
      body.mesh.updateMatrixWorld(true); springs.frame(1 / 60); body.mesh.updateMatrixWorld(true);
    }
  };
  return { body, springs, head, hair, tip, run };
}

test('the rig: hair gets capsules only where the file leaves her open; the file\'s own stay, her head keeps its own ball, the hem only her legs', async () => {
  const w = await hairOn(), p = await hairOn(true);
  try {
    const rig = w.springs.rig, added = w.hair.colliderIndices.map(i => rig.colliders[i]).filter(c => c.added);
    assert.ok(w.hair.fromHead);
    assert.ok(added.length >= 3, `her back and shoulders (${added.length})`);
    assert.ok(!added.some(c => c.bone === w.head), 'the file has a ball on her head: none of ours there');
    const own = (r: typeof rig) => r.colliders.filter(c => !c.added).map(c => [c.radiusM, ...c.offset.toArray()]);
    assert.deepEqual(own(rig), own(p.springs.rig), 'the file\'s colliders exactly as written');
    for (const chain of rig.chains.filter(c => c.name.startsWith('Skirt'))) {
      assert.ok(!chain.fromHead);
      assert.equal(chain.colliderIndices.filter(i => rig.colliders[i].added).length, 5, 'hips, thighs, shins only');
    }
  } finally { w.body.dispose(); p.body.dispose(); }
});

test('standing as modelled, her hair hangs exactly as it did without the new capsules', async () => {
  const w = await hairOn(), p = await hairOn(true);
  try {
    w.run(3); p.run(3);
    assert.ok(w.tip().distanceTo(p.tip()) / M < 0.002, `${(w.tip().distanceTo(p.tip()) / M * 100).toFixed(2)} cm`);
  } finally { w.body.dispose(); p.body.dispose(); }
});

/** How far the hair's tail is inside her chest tube (synthetic-vrm-body.ts: radius 12 cm round x = z = 0, y 1.17..1.31), metres. */
const inChest = (tip: Vector3) => Math.max(0, 0.12 - tip.clone().divideScalar(M).distanceTo(nearestOnSegment(tip.clone().divideScalar(M), new Vector3(0, 1.17, 0), new Vector3(0, 1.31, 0), new Vector3())));

test('her chin up and back again: the hair does not go into her back', async () => {
  const depth = async (plain: boolean) => {
    const w = await hairOn(plain, true);
    try {
      w.run(1);
      let worst = 0;
      for (let i = 0; i < 120; i++) { w.run(1 / 60, () => { w.head.rotation.x = -0.5 * Math.min(1, i / 40); }); worst = Math.max(worst, inChest(w.tip())); }
      return worst;
    } finally { w.body.dispose(); }
  };
  const before = await depth(true), after = await depth(false);
  assert.ok(before > 0.03, `without them it is inside (${(before * 100).toFixed(1)} cm)`);
  assert.ok(after < before / 2, `with them ${(after * 100).toFixed(1)} cm, without ${(before * 100).toFixed(1)} cm`);
});

test('her head tipped to the side: the hair falls, instead of sticking out where her head holds it', async () => {
  const w = await hairOn();
  try {
    w.run(1);
    w.run(3, share => { w.head.rotation.z = 80 * Math.PI / 180 * share; });
    const j = w.hair.joints[w.hair.joints.length - 1], root = j.bone.getWorldPosition(new Vector3()), end = j.axis.clone().multiplyScalar(j.length).applyMatrix4(j.bone.matrixWorld);
    const fromDown = end.sub(root).normalize().angleTo(new Vector3(0, -1, 0)) * 180 / Math.PI;
    assert.ok(fromDown < 30, `${fromDown.toFixed(0)}° from straight down`);
  } finally { w.body.dispose(); }
});

test('upright and a little bowed, the pull is the author\'s; only past that it turns downward', () => {
  const turned = (degrees: number) => tipShare(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), degrees * Math.PI / 180));
  assert.equal(turned(0), 0); assert.equal(turned(29), 0); assert.equal(turned(70), 1);
  assert.ok(turned(48) > 0.2 && turned(48) < 0.8);
});

test('asleep on the desk: the hair comes to rest on its top, and the desk gone lets it hang again', async () => {
  const w = await hairOn();
  try {
    w.run(2);
    const low = w.tip().y, top = low + 0.03 * M, scene = new Scene(), props = new SleepProps(scene, w.body.mesh);
    const at = w.tip();
    props.place({ desk: { center: { x: at.x, y: 0, z: at.z }, width: 0.5 * M, depth: 0.5 * M, height: top, yaw: 0 } });
    for (let i = 0; i < 90; i++) { props.frame(1 / 60, { pillow: 0, desk: 1, press: 0, pressX: 0 }); w.run(1 / 60); }
    assert.ok(w.tip().y > top - 0.005 * M, `on the top (${((w.tip().y - top) / M * 100).toFixed(1)} cm)`);
    props.dispose(); restHairOn(w.body.mesh, []);
    w.run(3);
    assert.ok(Math.abs(w.tip().y - low) < 0.01 * M, 'back where it hung');
  } finally { w.body.dispose(); }
});

// 2026-12-26 (docs/claude/2026-12-25-sleepy-way-round11.md): a public VRoid sample's long hair has hit radii of 4 to 10 cm; asleep on her side it hung that far over her.
test('hair whose file keeps it a hand off her back lies on what is under it once she lies, and is as thick as before when she is up', async () => {
  const w = await hairOn(true);
  try {
    for (const j of w.hair.joints) (j as { hitRadius: number }).hitRadius = 0.08;
    w.run(2); const low = w.tip(), top = low.y + 0.02 * M, put = (y: number) => restHairOn(w.body.mesh, [{ matrix: new Matrix4().makeTranslation(low.x, y, low.z), inverse: new Matrix4().makeTranslation(-low.x, -y, -low.z), halfX: M, halfZ: M, top: 0 }]);
    put(top); w.run(3); const over = (w.tip().y - top) / M;
    assert.ok(over > 0.005 && over < 0.03, `${(over * 100).toFixed(1)} cm over what it lies on`);
    restHairOn(w.body.mesh, []); w.run(3); assert.ok(w.tip().distanceTo(low) < 0.01 * M, 'up again it hangs as it did');
  } finally { restHairOn(w.body.mesh, []); w.body.dispose(); }
});

// A VRoid's back hair is one sheet on one row of bones: the row lay on the floor, the sheet stood on its edge over her.
test('a sheet of back hair lies flat as she lies on her side, either side, its upper edge away from her; upright it is not turned, and it never turns at once', async () => {
  for (const way of [1, -1]) {
    const w = await hairOn();
    try {
      w.run(1); const last = w.hair.joints[w.hair.joints.length - 1].bone, side = new Vector3(1, 0, 0).applyQuaternion(last.getWorldQuaternion(new Quaternion()).invert());
      const width = () => side.clone().applyQuaternion(last.getWorldQuaternion(new Quaternion())), upright = w.head.quaternion.clone(), stands = width();
      const over = (share: number) => { w.head.quaternion.copy(upright).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), way * 1.5 * share)); };
      over(1); w.body.mesh.updateMatrixWorld(true); const at = w.hair.joints[0].bone.getWorldPosition(new Vector3()), floor = at.y - 0.03 * M; over(0);
      restHairOn(w.body.mesh, [{ matrix: new Matrix4().makeTranslation(at.x, floor, at.z), inverse: new Matrix4().makeTranslation(-at.x, -floor, -at.z), halfX: 2 * M, halfZ: 2 * M, top: 0 }]);
      let was = width(), step = 0; for (let i = 1; i <= 240; i++) { over(Math.min(1, i / 90)); w.run(1 / 60); const now = width(); step = Math.max(step, now.angleTo(was)); was = now; }
      const lies = width(), along = w.tip().sub(last.getWorldPosition(new Vector3())).normalize();
      assert.ok(Math.abs(along.y) < 0.8, `${way}: it lies (${along.y.toFixed(2)})`); assert.ok(Math.abs(lies.y) < 0.5, `${way}: lying, its width is level (${lies.y.toFixed(2)})`); assert.ok(step < 0.2, `${way}: ${step.toFixed(2)} rad in a frame`);
      restHairOn(w.body.mesh, []); for (let i = 90; i >= 0; i--) { over(i / 90); w.run(1 / 60); } w.run(3); assert.ok(width().angleTo(stands) < 0.03, 'up again it is as it was');
    } finally { restHairOn(w.body.mesh, []); w.body.dispose(); }
  }
});

test('her hair physics switched off, as shipped: one piece with her head while she is up, but it hangs while she lies on something, eased both ways', async () => {
  const w = await hairOn();
  try {
    w.springs.configure({ ...PHYSICS_ON, hair: { ...PHYSICS_ON.hair, enabled: false } }); w.run(2);
    const root = () => w.hair.joints[0].bone.getWorldPosition(new Vector3()), drop = () => { const d = w.tip().sub(root()); return -d.y / d.length(); }, bow = (share: number) => { w.head.rotation.x = share * 1.2; };
    const upright = w.head.quaternion.clone(); bow(1); w.run(1); const stiff = drop();
    assert.equal(w.springs.running, false, 'up: nothing runs, as before');
    assert.ok(stiff < 0.6, `held by her head it sticks out (${stiff.toFixed(2)})`);
    const at = w.tip(); restHairOn(w.body.mesh, [{ matrix: new Matrix4().makeTranslation(at.x, -5 * M, at.z), inverse: new Matrix4().makeTranslation(-at.x, 5 * M, -at.z), halfX: M, halfZ: M, top: 0 }]);
    let was = w.tip(), step = 0; for (let i = 0; i < 180; i++) { w.run(1 / 60); step = Math.max(step, w.tip().distanceTo(was)); was = w.tip(); }
    assert.ok(drop() > stiff + 0.25, `lying: it hangs (${drop().toFixed(2)}, held ${stiff.toFixed(2)})`);
    assert.ok(step < 0.03 * M, `eased (${(step / M * 100).toFixed(1)} cm a frame at most)`);
    restHairOn(w.body.mesh, []); w.run(3); assert.ok(Math.abs(drop() - stiff) < 0.02 && !w.springs.running, 'up again: one piece with her head, nothing running'); w.head.quaternion.copy(upright);
  } finally { restHairOn(w.body.mesh, []); w.body.dispose(); }
});

/** A bare skeleton in file metres: bones by name, parented and placed in the world. */
function bones(spec: readonly [string, string | null, number, number, number][]) {
  const object = new Group(), made = new Map<string, Bone>(), world = new Map<string, Vector3>();
  for (const [name, parent, x, y, z] of spec) {
    const bone = new Bone(); bone.name = name; world.set(name, new Vector3(x, y, z));
    bone.position.copy(world.get(name)!).sub(parent ? world.get(parent)! : new Vector3());
    (parent ? made.get(parent)! : object).add(bone); made.set(name, bone);
  }
  object.updateMatrixWorld(true);
  return { object, made };
}

test('her back on a bone no standard place names (VRoid\'s upper chest, a coat\'s rigid helper) is measured too', () => {
  const { object, made } = bones([['spine', null, 0, 1, 0], ['chest', 'spine', 0, 1.15, 0], ['upperChest', 'chest', 0, 1.25, 0], ['coatBack', 'upperChest', 0, 1.3, 0],
    ['neck', 'upperChest', 0, 1.45, 0], ['head', 'neck', 0, 1.55, 0]]);
  const list = [...made.values()], positions: number[] = [], indices: number[] = [], weights: number[] = [];
  for (const [name, y] of [['upperChest', 1.28], ['coatBack', 1.38]] as const) for (let k = 0; k < 24; k++) {
    const a = k / 24 * Math.PI * 2;
    positions.push(0.12 * Math.cos(a), y, 0.12 * Math.sin(a)); indices.push(list.indexOf(made.get(name)!), 0, 0, 0); weights.push(1, 0, 0, 0);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(indices), 4));
  geometry.setAttribute('skinWeight', new BufferAttribute(new Float32Array(weights), 4));
  const mesh = new SkinnedMesh(geometry, new MeshBasicMaterial()); object.add(mesh); object.updateMatrixWorld(true); mesh.bind(new Skeleton(list));
  const slots: Record<string, string> = { upperBody: 'spine', upperBody2: 'chest', neck: 'neck', head: 'head' };
  const model = { meshes: [mesh], bone: (slot: string) => made.get(slots[slot]) } as unknown as Pick<LoadedModel, 'bone' | 'meshes'>;
  const places = measureHairPlaces(model, new Set(), 1);
  const covered = (y: number) => places.some(place => place.surface.some(v => Math.abs(v.y - y) < 0.01));
  assert.ok(covered(1.28), 'her upper chest');
  assert.ok(covered(1.38), 'a rigid bone under it');
});

test('what stands up from her head (cat ears, a sprig of hair) keeps following her head when it tips; what hangs falls', () => {
  const { object, made } = bones([['head', null, 0, 1.5, 0], ['ear1', 'head', 0.06, 1.62, 0], ['ear2', 'ear1', 0.06, 1.68, 0], ['ear3', 'ear2', 0.06, 1.74, 0], ['ear4', 'ear3', 0.06, 1.8, 0]]);
  const joint = (name: string) => ({ bone: made.get(name)!, hitRadius: 0.01, stiffness: 1, gravityPower: 0, gravityDir: [0, -1, 0] as const, dragForce: 0.4 });
  const model = { object, meshes: [], bone: (slot: string) => slot === 'head' ? made.get('head') : undefined,
    physics: { kind: 'vrm-spring', chains: [{ name: 'Ear', joints: ['ear1', 'ear2', 'ear3', 'ear4'].map(joint), colliderGroups: [] }], colliders: 0 } } as unknown as LoadedModel;
  const springs = VrmSpringPhysics.of(model)!;
  springs.configure(PHYSICS_ON);
  for (let i = 0; i <= 240; i++) {
    made.get('head')!.rotation.z = 80 * Math.PI / 180 * Math.min(1, i / 60);
    object.updateMatrixWorld(true); springs.frame(1 / 60); object.updateMatrixWorld(true);
  }
  for (const name of ['ear1', 'ear2', 'ear3']) assert.ok(made.get(name)!.quaternion.angleTo(new Quaternion()) < 3 * Math.PI / 180,
    `${name} turned ${(made.get(name)!.quaternion.angleTo(new Quaternion()) * 180 / Math.PI).toFixed(0)}° from where her head holds it`);
});

test('a chest deeper than it is wide gets nothing that stands out past her sides', () => {
  const { object, made } = bones([['spine', null, 0, 1, 0], ['neck', 'spine', 0, 1.12, 0], ['head', 'neck', 0, 1.2, 0]]);
  const list = [...made.values()], positions: number[] = [], indices: number[] = [], weights: number[] = [];
  for (const y of [1.03, 1.09]) for (let k = 0; k < 32; k++) {
    const a = k / 32 * Math.PI * 2;
    positions.push(0.07 * Math.cos(a), y, 0.14 * Math.sin(a)); indices.push(list.indexOf(made.get('spine')!), 0, 0, 0); weights.push(1, 0, 0, 0);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(indices), 4));
  geometry.setAttribute('skinWeight', new BufferAttribute(new Float32Array(weights), 4));
  const mesh = new SkinnedMesh(geometry, new MeshBasicMaterial()); object.add(mesh); object.updateMatrixWorld(true); mesh.bind(new Skeleton(list));
  const slots: Record<string, string> = { upperBody: 'spine', neck: 'neck', head: 'head' };
  const model = { meshes: [mesh], bone: (slot: string) => made.get(slots[slot]) } as unknown as Pick<LoadedModel, 'bone' | 'meshes'>;
  const places = measureHairPlaces(model, new Set(), 1);
  assert.ok(places.length > 0);
  for (const { collider } of places) for (const end of [collider.offset, collider.tail ?? collider.offset]) {
    const x = end.clone().applyMatrix4(collider.bone.matrixWorld).x;
    assert.ok(Math.abs(x) + collider.radiusM < 0.075, `out to ${((Math.abs(x) + collider.radiusM) * 100).toFixed(1)} cm, she is 7 cm`);
  }
});
