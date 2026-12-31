// Fake rigs for finger ownership (docs/claude/2026-12-20-finger-ownership.md): the bundled models (the public Gene, Mumi, One's standard body)
// with bones renamed at test time, never a new model file. A "helper" is an existing bone outside the right hand (under her chest, her head, or
// on a foot IK) given a finger's name; "before"/"after" says whether it comes before or after the real finger in the skeleton (three's binding
// and the old lookup took the first bone of a name). Read only: the files are never touched.
import { readFileSync } from 'node:fs';
import { Quaternion, type Bone, type SkinnedMesh } from 'three';
import { loadPmxForTargets, loadPublicGeneForTargets } from '../public-gene-fixture';
import { syntheticStandardBody } from './unbound-vrm';

export type ModelName = 'gene' | 'mumi' | 'one';
/** For each model: an existing bone outside the right hand before the right ring root, and one after it (by name, as the files have them). */
const HELPERS: Readonly<Record<ModelName, { before: string; after: string | null }>> = {
  gene: { before: '右肩連', after: '前クローク1End' }, // ui-zh-ok: MMD bone names inside the model file (a shoulder helper, a cloak end, both under her chest)
  mumi: { before: 'J_Sec_C_Hood_01', after: null }, // the hood under her chest
  one: { before: '両目', after: '右つま先ＩＫ' }, // ui-zh-ok: MMD bone names of the standard skeleton
};

export async function loadModel(name: ModelName): Promise<{ mesh: SkinnedMesh; close(): void }> {
  if (name === 'gene') return loadPublicGeneForTargets();
  if (name === 'mumi') return loadPmxForTargets(new URL('../../assets/bundled/mumi/model.pmx', import.meta.url));
  const body = await syntheticStandardBody('1.0', new Uint8Array(readFileSync(new URL('../../assets/bundled/one/one.vrm', import.meta.url))));
  return { mesh: body.mesh, close() {} };
}

export const boneNamed = (mesh: SkinnedMesh, name: string): Bone => {
  const bone = mesh.skeleton.bones.find(b => b.name === name);
  if (!bone) throw new Error(`no bone ${name}`);
  return bone;
};

/** Renames the helper bone of `model` (before or after the real finger) to `name`; returns it. */
export function helperNamed(mesh: SkinnedMesh, model: ModelName, order: 'before' | 'after', name: string): Bone {
  const helperName = HELPERS[model][order];
  if (!helperName) throw new Error(`${model} has no helper ${order} the finger`);
  const bone = boneNamed(mesh, helperName);
  bone.name = name;
  return bone;
}
export const helperOrders = (model: ModelName): ('before' | 'after')[] => HELPERS[model].after ? ['before', 'after'] : ['before'];

/** The angle (degrees) of a bone's local rotation from `from`. */
export const turnedDeg = (bone: Bone, from: Quaternion) => bone.quaternion.angleTo(from) * 180 / Math.PI;

/** Resets every bone's local rotation and position to what it was when `snapshot` was taken. */
export function snapshot(mesh: SkinnedMesh): () => void {
  const q = mesh.skeleton.bones.map(b => b.quaternion.clone()), p = mesh.skeleton.bones.map(b => b.position.clone());
  return () => { mesh.skeleton.bones.forEach((b, i) => { b.quaternion.copy(q[i]); b.position.copy(p[i]); }); mesh.updateMatrixWorld(true); };
}
