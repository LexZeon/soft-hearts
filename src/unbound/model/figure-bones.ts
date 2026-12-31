/**
 * I-152 step 2 (docs/claude/2026-11-19-vrm-motion-step2.md): how Unbound's body finds a bone on an MMD model. First by the exact
 * names each part of the engine always listed (so every model that worked before gets exactly the same bones: Gene, Akiko, any
 * model with MMD names); only when none of them is there, by the standard part those names stand for, through the app's alias
 * table (shared/foundation/universal-skeleton.ts: 'LeftArm', 'left_upperarm', '左上臂' are all armLeft; fingers by their joint),
 * so a PMX with renamed bones still gets her breath, gaze, lean and feet. A model on the standard skeleton (a VRM, standard-body.ts)
 * has the exact names and never needs the second step.
 */
import type { Bone, SkinnedMesh } from 'three';
import { boneByNames } from '../../../shared/foundation/bone-lookup';

/** For tests: every lookup that was answered by the alias table rather than by an exact name ("name→bone"). */
export const aliasHits: string[] = [];

const told = new WeakMap<object, Bone>();
/** The model's check-up knows which bone her head is (haiku read its odd name, checked on the mesh): every part of her body then finds it. Before her figure is made. */
export function tellHead(mesh: Pick<SkinnedMesh, 'skeleton'>, head: Bone | null | undefined): void { if (head) told.set(mesh, head); }
/** Her head bone: by its name, else the one the check-up knows; null: nobody can tell, and touching her head, pinching and turning it are off. */
export function headBone(mesh: Pick<SkinnedMesh, 'skeleton'>): Bone | null {
  return figureBone(mesh, ['頭', 'head', 'Head']) ?? told.get(mesh) ?? null; // ui-zh-ok: MMD bone names inside the model file, not interface text
}

/**
 * The first bone with one of `names`; else the first bone that is the same standard part as one of them; else null (the one lookup,
 * shared/foundation/bone-lookup.ts, which the arm reach and the performers' rigs use too).
 */
export function figureBone(mesh: Pick<SkinnedMesh, 'skeleton'>, names: readonly string[]): Bone | null {
  return boneByNames(mesh.skeleton.bones, names, (name, bone) => { if (aliasHits.length < 256) aliasHits.push(`${name}→${bone.name}`); });
}
