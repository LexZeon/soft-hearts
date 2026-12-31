/**
 * I-268: a loaded model's bones read under standard names where its own say nothing (shared/stage/part-picks.ts). Nothing on the model is
 * renamed: the answer is kept beside it, and only the soft layer's finders, the pull and the touch part read it. Off (the default) or
 * nothing to add: every bone reads as before.
 */
import { Matrix4, Vector3, type Bone, type Raycaster, type SkinnedMesh } from 'three';
import { standardBoneOfName, type StandardBone } from '../../shared/foundation/universal-skeleton';
import { partPicksOn, resolvePartSlots, slotName, type PartKey, type PartPick, type PartPicks, type PickBone } from '../../shared/stage/part-picks';

export { partPicksOn };

const read = new WeakMap<object, StandardBone>();
const applied = new WeakMap<SkinnedMesh, string>();

/** A model's bones as the resolver reads them: rest places (bind pose) and which ones a physics part swings. */
export function pickBones(mesh: SkinnedMesh): PickBone[] {
  const bones = mesh.skeleton?.bones ?? [], order = new Map<object, number>(bones.map((bone, i) => [bone, i]));
  const mmd = (mesh.geometry?.userData as { MMD?: { rigidBodies?: { boneIndex?: number; type?: number }[] } } | undefined)?.MMD;
  const physics = new Set((Array.isArray(mmd?.rigidBodies) ? mmd.rigidBodies : []).filter(body => body?.type === 1 || body?.type === 2).map(body => body.boneIndex));
  const matrix = new Matrix4(), place = new Vector3();
  return bones.map((bone, i) => {
    const inverse = mesh.skeleton.boneInverses[i];
    if (inverse) place.setFromMatrixPosition(matrix.copy(inverse).invert()); else place.set(0, 0, 0);
    return { name: bone.name, parent: bone.parent ? order.get(bone.parent) ?? -1 : -1, position: [place.x, place.y, place.z] as const, physics: physics.has(i) };
  });
}

/**
 * The eye's own bone at a clicked ray: the eyeball lies behind lids, lashes, lenses and bangs, so what the ray hits says nothing.
 * Of the bones under her head that carry skin and that no physics swings, the one that stands nearest the ray (within half the
 * length of her neck to head) is the one meant; null: there is none there.
 */
function eyeAt(mesh: SkinnedMesh, ray: Raycaster): number | null {
  const bones = mesh.skeleton.bones, head = slotBones(bones).get('head'), index = mesh.geometry.getAttribute('skinIndex'), weight = mesh.geometry.getAttribute('skinWeight');
  if (!head?.parent) return null;
  const rest = pickBones(mesh), carries = new Set<number>();
  for (let vertex = 0; vertex < index.count; vertex++) for (let k = 0; k < 4; k++) if (weight.getComponent(vertex, k) > 0.5) carries.add(index.getComponent(vertex, k));
  const place = new Vector3(), limit = 0.5 * head.getWorldPosition(new Vector3()).distanceTo(head.parent.getWorldPosition(new Vector3()));
  let best: number | null = null, near = limit;
  bones.forEach((bone, i) => {
    let under = false;
    for (let node = bone.parent; node && !under; node = node.parent) under = node === head;
    if (!under || rest[i]!.physics || !carries.has(i)) return;
    const distance = ray.ray.distanceToPoint(bone.getWorldPosition(place));
    if (distance < near) { near = distance; best = i; }
  });
  return best;
}

/** What a ray from the view points at on her: for an eye its own bone, else the bone that carries the hit triangle most; null: nothing. */
export function pickAt(mesh: SkinnedMesh, ray: Raycaster, key: PartKey): PartPick | null {
  mesh.updateMatrixWorld(true);
  const index = mesh.geometry.getAttribute('skinIndex'), weight = mesh.geometry.getAttribute('skinWeight');
  if (!index || !weight) return null;
  let at: number | null = null;
  if (key === 'eyeLeft' || key === 'eyeRight') at = eyeAt(mesh, ray);
  else {
    mesh.computeBoundingSphere(); mesh.computeBoundingBox();
    const face = ray.intersectObject(mesh, false)[0]?.face;
    if (face) {
      const sums = new Map<number, number>();
      for (const vertex of [face.a, face.b, face.c]) for (let k = 0; k < 4; k++) {
        const bone = index.getComponent(vertex, k);
        sums.set(bone, (sums.get(bone) ?? 0) + weight.getComponent(vertex, k));
      }
      at = [...sums].sort((a, b) => b[1] - a[1])[0]![0];
    }
  }
  const bone = at === null ? undefined : mesh.skeleton.bones[at];
  return bone ? { bone: at!, name: bone.name } : null;
}

/** An eye is looked for under her head (above): while no head is known a click on one says nothing, and the page says which it was. */
export function eyeWithoutHead(mesh: SkinnedMesh, key: PartKey): boolean {
  return (key === 'eyeLeft' || key === 'eyeRight') && !slotBones(mesh.skeleton.bones).has('head');
}

/** Puts the reading in force for this model (`on` false: none). True when it is not what was in force before. */
export function applyPartPicks(mesh: SkinnedMesh, on: boolean, picks: PartPicks | null | undefined): boolean {
  const slots = on ? resolvePartSlots(pickBones(mesh), picks ?? null) : new Map<StandardBone, number>();
  const key = [...slots].map(([slot, i]) => `${slot}:${i}`).sort().join();
  if (key === (applied.get(mesh) ?? '')) return false;
  applied.set(mesh, key);
  const bones = mesh.skeleton.bones;
  for (const bone of bones) read.delete(bone);
  for (const [slot, i] of slots) if (bones[i]) read.set(bones[i]!, slot);
  return true;
}

/** The name a bone goes by: the standard one of the slot it is read as, else its own. */
export function readBoneName(bone: { readonly name: string }): string {
  const slot = read.get(bone);
  return slot ? slotName(slot) : bone.name;
}

/** Standard slot → bone, by name, a bone read as a slot before any bone merely named so. */
export function slotBones(bones: readonly Bone[]): Map<StandardBone, Bone> {
  const found = new Map<StandardBone, Bone>();
  for (const bone of bones) { const slot = read.get(bone); if (slot && !found.has(slot)) found.set(slot, bone); }
  for (const bone of bones) { if (read.has(bone)) continue; const slot = standardBoneOfName(bone.name); if (slot && !found.has(slot)) found.set(slot, bone); }
  return found;
}
