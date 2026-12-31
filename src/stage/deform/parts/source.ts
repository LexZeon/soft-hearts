/**
 * The soft layer's parts, step 1: a `PartSource` (types.ts) from a loaded model. Reads only; nothing is changed or kept but arrays.
 *
 * Two doors: an MMD mesh (`partSourceFromMmd`, the mesh is its own root) and a LoadedModel (`partSourceFromLoaded`: a VRM has many
 * skinned meshes, each with its own bind matrix and its own bone order, and a root that scales and turns it). Both end in
 * `buildPartSource`, which puts every rest position, bone position and morph offset into the root's local space and numbers the bones
 * once for all meshes. The rest pose is the BIND pose (position attribute, boneInverses), so a model that is posed or relaxed right now
 * reads the same as at rest.
 */
import { Matrix4, Vector3, type Bone, type Object3D, type SkinnedMesh } from 'three';
import { normalizeProfileName, type StandardBone } from '../../../../shared/foundation/universal-skeleton';
import { guessedBones } from '../../mmd-spring/guessed';
import { readBoneName, slotBones } from '../../part-picks';
import type { LoadedModel } from '../../model-adapter/types';
import type { PartBone, PartMesh, PartSource, Xyz } from './types';

export interface SourceInput {
  readonly format: 'mmd' | 'vrm';
  readonly root: Object3D;
  readonly meshes: readonly SkinnedMesh[];
  /** Standard bone → this model's bone. */
  slot(slot: StandardBone): Bone | undefined;
  /** Bones a physics part simulates (MMD dynamic rigid bodies, VRM spring joints). */
  readonly physics?: ReadonlySet<Bone>;
}

type Attribute = { count: number; itemSize: number; getX(i: number): number; getY(i: number): number; getZ(i: number): number; getW(i: number): number; name?: string };

const SLOTS = ['root', 'center', 'groove', 'waist', 'lowerBody', 'upperBody', 'upperBody2', 'neck', 'head', 'eyes', 'eyeLeft', 'eyeRight', 'shoulderLeft', 'shoulderRight',
  'armLeft', 'armRight', 'elbowLeft', 'elbowRight', 'wristLeft', 'wristRight', 'legLeft', 'legRight', 'kneeLeft', 'kneeRight', 'ankleLeft', 'ankleRight'] as const satisfies readonly StandardBone[];

/** Bind-pose position of every bone of one mesh's skeleton in `toRoot`'s target space (NaN when the skeleton lacks the bone's inverse). */
function bindPositions(mesh: SkinnedMesh, toRoot: Matrix4): Vector3[] {
  const toMesh = new Matrix4().multiplyMatrices(toRoot, new Matrix4().copy(mesh.bindMatrix).invert()), m = new Matrix4(); // not mesh.bindMatrixInverse: an attached mesh keeps that one equal to its CURRENT world inverse
  return mesh.skeleton.bones.map((_, index) => {
    const inverse = mesh.skeleton.boneInverses[index];
    if (!inverse) return new Vector3(Number.NaN, Number.NaN, Number.NaN);
    m.copy(inverse).invert().premultiply(toMesh);
    return new Vector3().setFromMatrixPosition(m);
  });
}

export function buildPartSource(input: SourceInput): PartSource {
  const { root, format } = input;
  root.updateMatrixWorld(true);
  const rootInverse = new Matrix4().copy(root.matrixWorld).invert();
  const meshes = input.meshes.filter(mesh => mesh.geometry?.getAttribute('position') && mesh.skeleton);
  const boneObjects: Bone[] = [], boneIndex = new Map<Bone, number>(), rest: Vector3[] = [];
  const perMesh = meshes.map(mesh => {
    const toRoot = new Matrix4().multiplyMatrices(rootInverse, mesh.matrixWorld);
    const positions = bindPositions(mesh, toRoot);
    const map = mesh.skeleton.bones.map((bone, index) => {
      let at = boneIndex.get(bone);
      if (at === undefined) { at = boneObjects.length; boneIndex.set(bone, at); boneObjects.push(bone); rest.push(positions[index]); }
      else if (!Number.isFinite(rest[at].x) && Number.isFinite(positions[index].x)) rest[at] = positions[index];
      return at;
    });
    return { mesh, toRoot, map };
  });
  // Parent: the nearest ancestor that is in the list.
  const parentOf = (bone: Bone): number => {
    for (let node = bone.parent; node; node = node.parent) { const at = boneIndex.get(node as Bone); if (at !== undefined) return at; }
    return -1;
  };
  const slotIndex = new Map<StandardBone, number>(), slotOf = new Map<number, StandardBone>();
  for (const slot of SLOTS) {
    const bone = input.slot(slot), at = bone ? boneIndex.get(bone) : undefined;
    if (at !== undefined) { slotIndex.set(slot, at); if (!slotOf.has(at)) slotOf.set(at, slot); }
  }
  const physics = input.physics ?? new Set<Bone>();
  const bones: PartBone[] = boneObjects.map((bone, index) => ({
    name: readBoneName(bone), parent: parentOf(bone), rest: [rest[index].x, rest[index].y, rest[index].z] as Xyz,
    standard: slotOf.get(index) ?? null, physics: physics.has(bone),
  }));
  const partMeshes = perMesh.map(({ mesh, toRoot, map }) => partMesh(mesh, toRoot, map));
  return { format, root, meshes: partMeshes, bones, bone: slot => slotIndex.get(slot) ?? -1 };
}

function partMesh(mesh: SkinnedMesh, toRoot: Matrix4, boneMap: readonly number[]): PartMesh {
  const geometry = mesh.geometry, position = geometry.getAttribute('position') as Attribute, count = position.count;
  const rest = new Float32Array(count * 3), v = new Vector3();
  for (let i = 0; i < count; i++) {
    v.set(position.getX(i), position.getY(i), position.getZ(i)).applyMatrix4(toRoot);
    rest[i * 3] = v.x; rest[i * 3 + 1] = v.y; rest[i * 3 + 2] = v.z;
  }
  const skinIndex = geometry.getAttribute('skinIndex') as Attribute | undefined, skinWeight = geometry.getAttribute('skinWeight') as Attribute | undefined;
  const bone = new Uint16Array(count * 4), weight = new Float32Array(count * 4);
  if (skinIndex && skinWeight && skinIndex.count === count && skinWeight.count === count) {
    for (let i = 0; i < count; i++) {
      const ix = [skinIndex.getX(i), skinIndex.getY(i), skinIndex.getZ(i), skinIndex.getW(i)], wt = [skinWeight.getX(i), skinWeight.getY(i), skinWeight.getZ(i), skinWeight.getW(i)];
      let sum = 0;
      for (let k = 0; k < 4; k++) { const w = Number.isFinite(wt[k]) && wt[k] > 0 && boneMap[ix[k]] !== undefined ? wt[k] : 0; wt[k] = w; sum += w; }
      for (let k = 0; k < 4; k++) { bone[i * 4 + k] = boneMap[ix[k]] ?? 0; weight[i * 4 + k] = sum > 0 ? wt[k] / sum : 0; }
    }
  }
  return {
    mesh, rest, bone, weight, materials: materialsOf(mesh, count),
    morph: name => morphOffsets(mesh, toRoot, count, name), morphNames: morphNamesOf(mesh),
  };
}

/** Which vertices each material draws, by its name. A mesh with no groups is drawn by its one material. */
function materialsOf(mesh: SkinnedMesh, count: number): PartMesh['materials'] {
  const geometry = mesh.geometry, list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const index = geometry.index;
  const sets = new Map<number, Set<number>>();
  const groups = geometry.groups.length ? geometry.groups : [{ start: 0, count: index ? index.count : count, materialIndex: 0 }];
  for (const group of groups) {
    const set = sets.get(group.materialIndex ?? 0) ?? new Set<number>();
    const end = Math.min(group.start + group.count, index ? index.count : count);
    for (let i = Math.max(0, group.start); i < end; i++) { const vertex = index ? index.getX(i) : i; if (vertex < count) set.add(vertex); }
    sets.set(group.materialIndex ?? 0, set);
  }
  return [...sets].map(([at, set]) => ({ name: String(list[at]?.name ?? ''), vertices: Uint32Array.from([...set].sort((a, b) => a - b)) }));
}

function morphNamesOf(mesh: SkinnedMesh): string[] {
  const targets = (mesh.geometry.morphAttributes?.position ?? []) as unknown as Attribute[];
  const names: string[] = [];
  for (const [name, index] of Object.entries(mesh.morphTargetDictionary ?? {})) if (Number.isInteger(index) && index >= 0 && names[index] === undefined) names[index] = name;
  return Array.from({ length: Math.max(targets.length, names.length) }, (_, i) => (typeof targets[i]?.name === 'string' && targets[i].name) || names[i] || '');
}

function morphOffsets(mesh: SkinnedMesh, toRoot: Matrix4, count: number, name: string): Float32Array | null {
  const names = morphNamesOf(mesh);
  let at = names.indexOf(name);
  if (at < 0) { const key = normalizeProfileName(name); at = names.findIndex(candidate => normalizeProfileName(candidate) === key); }
  const target = (mesh.geometry.morphAttributes?.position?.[at]) as unknown as Attribute | undefined;
  if (at < 0 || !target || target.itemSize !== 3 || target.count !== count) return null;
  const position = mesh.geometry.getAttribute('position') as Attribute, relative = mesh.geometry.morphTargetsRelative === true;
  const e = toRoot.elements, out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const dx = target.getX(i) - (relative ? 0 : position.getX(i)), dy = target.getY(i) - (relative ? 0 : position.getY(i)), dz = target.getZ(i) - (relative ? 0 : position.getZ(i));
    out[i * 3] = e[0] * dx + e[4] * dy + e[8] * dz; out[i * 3 + 1] = e[1] * dx + e[5] * dy + e[9] * dz; out[i * 3 + 2] = e[2] * dx + e[6] * dy + e[10] * dz;
  }
  return out;
}

/** An MMD mesh: the mesh is its own root; dynamic rigid bodies (type 1, 2) mark the physics bones; standard bones by name. */
export function partSourceFromMmd(mesh: SkinnedMesh): PartSource {
  const bones = mesh.skeleton?.bones ?? [], found = slotBones(bones); // I-268: with what the user pointed at
  const mmd = (mesh.geometry?.userData as { MMD?: { rigidBodies?: { boneIndex?: number; type?: number }[] } } | undefined)?.MMD;
  const physics = new Set<Bone>();
  for (const body of Array.isArray(mmd?.rigidBodies) ? mmd.rigidBodies : [])
    if ((body?.type === 1 || body?.type === 2) && Number.isInteger(body.boneIndex) && bones[body.boneIndex!]) physics.add(bones[body.boneIndex!]);
  for (const bone of guessedBones(mesh)) physics.add(bone); // I-318: a lock the guessed springs swing is not swung again
  return buildPartSource({ format: 'mmd', root: mesh, meshes: [mesh], slot: slot => found.get(slot), physics });
}

/** A loaded model: a VRM (its humanoid map, its spring joints as physics) or an MMD model with its one mesh. */
export function partSourceFromLoaded(model: LoadedModel): PartSource {
  if (model.format === 'mmd' && model.mesh) return partSourceFromMmd(model.mesh);
  const physics = new Set<Bone>();
  if (model.physics.kind === 'vrm-spring') for (const chain of model.physics.chains) for (const joint of chain.joints) {
    joint.bone.traverse(node => { if ((node as Bone).isBone) physics.add(node as Bone); }); // a spring joint carries the bones below it too
  }
  return buildPartSource({ format: model.format, root: model.object, meshes: model.meshes, slot: slot => model.bone(slot), physics });
}
