import { readFile } from 'node:fs/promises';
import { MeshBasicMaterial, Vector3, type Bone, type SkinnedMesh } from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { normalizeModelPhysicsSettings } from '../../shared/stage/model-physics';
import { LocalModelPhysics, buildPhysicsRigPlan } from '../../src/stage/model-physics';
import { loadAmmoForTests } from './ammo-node';

type Body = { type: number; boneIndex: number };
const position = (bone: Bone) => bone.getWorldPosition(new Vector3());

/** As in model-physics-ammo.test, replace materials only. The challenge variant restores
 * PMX mode bytes in memory AFTER the loader's child conversion. Never applied to the file. */
export async function measureMode2(file: URL, challenge: boolean, Engine = LocalModelPhysics) {
  const bytes = await readFile(file);
  const parserModule = 'three/examples/jsm/libs/mmdparser.module.js';
  const { MMDParser } = await import(parserModule);
  const data = new MMDParser.Parser().parsePmx(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), true);
  const types: number[] = data.rigidBodies.map((b: Body) => b.type);
  const builder = (new MMDLoader() as unknown as {meshBuilder: {
    materialBuilder: { build: () => MeshBasicMaterial }; build(data: unknown, path: string): SkinnedMesh;
  }}).meshBuilder;
  builder.materialBuilder.build = () => new MeshBasicMaterial();
  const mesh = builder.build(data, '');
  const bodies: Body[] = mesh.geometry.userData.MMD.rigidBodies;
  const loaded = bodies.filter(b => b.type === 2).length;
  if (challenge) bodies.forEach((b, i) => { if (types[i] === 2 && b.type === 1) b.type = 2; });
  const plan = buildPhysicsRigPlan(mesh).hair, bones = mesh.skeleton.bones;
  const outputs = new Set(plan.outputBoneIndices.map(i => bones[i]));
  const links = plan.rigidBodies.filter(b => b.type === 2 && outputs.has(bones[b.boneIndex])).map(b => {
    const bone = bones[b.boneIndex], parent = bone.parent as Bone;
    return { bone, parent, dynamic: outputs.has(parent), rest: bone.position.clone(), rotation: bone.quaternion.clone() };
  });
  const head = bones.find(b => b.name === '頭')!;
  const physics = new Engine(mesh, await loadAmmoForTests(),
    normalizeModelPhysicsSettings({ hair: {enabled:true}, quality:'standard' }));
  let maxError = 0, maxAngle = 0, maxShift = 0, maxRestore = 0;
  const rows = [];
  try {
    for (let i=0; i<=90; ++i) {
      physics.restore();
      head.rotation.z = Math.sin(i * .115) * .32;
      // A small authored change prevents a bind-pose constant passing for the animated local.
      for (const l of links) if (l.dynamic) l.bone.position.copy(l.rest).multiplyScalar(1 + .015 * Math.sin(i * .13));
      mesh.updateMatrixWorld(true);
      const base = links.map(l => ({ world: position(l.bone), local: l.bone.position.clone() }));
      physics.frame(1/30);
      if (physics.getState().status === 'error') throw Error('Ammo failed');
      rows.push(links.map(({bone,parent,rotation}, j) => {
        const expected = base[j].local.clone().applyMatrix4(parent.matrixWorld);
        const actual = position(bone), pin = base[j].world;
        maxError = Math.max(maxError,actual.distanceTo(expected));
        maxShift = Math.max(maxShift,actual.distanceTo(pin));
        maxAngle = Math.max(maxAngle,bone.quaternion.angleTo(rotation));
        return { p:position(parent).toArray(), a:actual.toArray(), pin:pin.toArray() };
      }));
      physics.restore();
      links.forEach(({bone},j) => { maxRestore = Math.max(maxRestore,bone.position.distanceTo(base[j].local)); });
    }
  } finally {
    physics.dispose();
    mesh.geometry.dispose();
    (mesh.material as MeshBasicMaterial).dispose();
    mesh.skeleton.dispose();
  }
  const {steps,liveObjects} = physics.getState();
  return { challenge, raw: types.filter(t => t === 2).length, loaded, steps, liveObjects, maxError,
    maxShift, maxRestore, maxAngle, links:links.map(l => ({name:l.bone.name,parent:l.parent.name,dynamic:l.dynamic})), rows };
}
