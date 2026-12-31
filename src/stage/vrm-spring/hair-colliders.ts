/**
 * docs/claude/2026-12-24-hair-through.md: what long hair rests against (her head, neck, back, shoulders and upper arms) as capsules
 * measured once, at rest, from her own skeleton and meshes, for any VRM. Unlike her legs (body-colliders.ts: skin only, a hem is a layer
 * outside it), hair lies on the OUTSIDE of her clothes, so every still layer counts (a coat widens her back).
 *
 *  - The back: capsules lying left to right, one every SLICE_M from her spine joint up to her neck, as thick as the shorter way
 *    across her there (front to back, mostly).
 *  - Shoulders (neck → upper arm joint), upper arms (→ elbow), neck (→ head): a capsule along the bone. Head: one ball.
 *  - Only the gaps are filled: the file's own colliders stay exactly as written. A head ball is added only where the chain has none on
 *    her head; any other capsule only where enough of her surface there (GAP_SHARE) lies outside all of the chain's own.
 *  - The rest pose is kept by the rig (spring-rig.ts restReach): none of these pushes hair further out than it already rests.
 */
import { Vector3, type Bone, type Object3D } from 'three';
import { STANDARD_BONES, type StandardBone } from '../../../shared/foundation/universal-skeleton';
import type { LoadedModel } from '../model-adapter/types';
import { nearestOnSegment } from './body-colliders';
import type { RigCollider } from './spring-rig';

/** Spacing of the capsules up her back (file metres). */
const SLICE_M = 0.06;
const RADIUS_COVER = 0.9;
/** The share of a place's surface that must lie outside the file's colliders (by more than GAP_M) for it to count as a gap. */
const GAP_SHARE = 0.2;
const GAP_M = 0.015;
const MIN_VERTICES = 6;
const SWINGING_SHARE = 0.3;

const TORSO: readonly StandardBone[] = ['upperBody', 'upperBody2', 'neck', 'shoulderLeft', 'shoulderRight'];

/** A measured place: the capsule, and the surface vertices (world, rest) it stands for. */
export interface HairPlace { readonly collider: RigCollider; readonly surface: readonly Vector3[]; readonly head: boolean }

export function measureHairPlaces(model: Pick<LoadedModel, 'bone' | 'meshes'>, swinging: ReadonlySet<Object3D>, scale: number): HairPlace[] {
  const bone = (slot: StandardBone) => model.bone(slot);
  const at = (slot: StandardBone) => bone(slot)?.getWorldPosition(new Vector3()) ?? null;
  const wanted = new Set<Object3D>([...TORSO, 'head' as const, 'armLeft' as const, 'armRight' as const].map(slot => bone(slot)).filter((b): b is Bone => !!b));
  const places = new Set<Object3D>(STANDARD_BONES.map(slot => bone(slot)).filter((b): b is Bone => !!b));
  const vertices = stillVertices(model.meshes, wanted, places, swinging);
  const of = (...slots: StandardBone[]) => slots.flatMap(slot => { const b = bone(slot); return b ? vertices.get(b) ?? [] : []; });
  const out: HairPlace[] = [];
  const add = (on: Bone, a: Vector3, b: Vector3 | null, radius: number, surface: readonly Vector3[], head = false) => {
    if (!(radius > 0)) return;
    out.push({ collider: { bone: on, offset: on.worldToLocal(a.clone()), tail: b ? on.worldToLocal(b.clone()) : null, radiusM: radius / scale, added: true, ...(head ? { head } : {}) }, surface, head });
  };

  // Her back and shoulders' height, slice by slice.
  const spine = bone('upperBody'), chest = bone('upperBody2'), neck = bone('neck'), head = bone('head');
  const low = at('upperBody'), high = at('neck') ?? at('head'), arms = [at('armLeft'), at('armRight')];
  if (spine && low && high && high.y > low.y) {
    const torso = of(...TORSO), slice = SLICE_M * scale;
    const half = arms[0] && arms[1] ? Math.abs(arms[0].x - arms[1].x) * 0.6 : Infinity; // well past her arm joints it is her arm, not her back
    const count = Math.max(1, Math.round((high.y - low.y) / slice));
    for (let k = 0; k < count; k++) {
      const y = low.y + (high.y - low.y) * (k + 0.5) / count;
      const here = torso.filter(v => Math.abs(v.y - y) <= slice / 2 && Math.abs(v.x - low.x) <= half);
      if (here.length < MIN_VERTICES) continue;
      const zs = here.map(v => v.z).sort((a, b) => a - b), xs = here.map(v => v.x).sort((a, b) => a - b);
      const back = quantile(zs, 0.05), front = quantile(zs, 0.95), left = quantile(xs, 0.05), right = quantile(xs, 0.95);
      // As thick as the slice's shorter way across and lying along its longer one, so it never stands out past her on any side.
      const z = (front + back) / 2, x = (left + right) / 2, deep = (front - back) / 2, wide = (right - left) / 2, radius = Math.min(deep, wide);
      const lie = wide >= deep ? new Vector3(wide - radius, 0, 0) : new Vector3(0, 0, deep - radius), middle = new Vector3(x, y, z);
      const chestAt = at('upperBody2'), on = chest && chestAt && y >= chestAt.y ? chest : spine;
      add(on, middle.clone().sub(lie), lie.lengthSq() > 1e-8 ? middle.clone().add(lie) : null, radius, here);
    }
  }

  // Limbs: a capsule along the bone, as thick as the outer layer round it.
  const along = (on: Bone | undefined, a: Vector3 | null, b: Vector3 | null, surface: readonly Vector3[]) => {
    if (!on || !a || !b || surface.length < MIN_VERTICES) return;
    const near = new Vector3(), distances = surface.map(v => v.distanceTo(nearestOnSegment(v, a, b, near))).sort((x, y) => x - y);
    add(on, a, b, quantile(distances, RADIUS_COVER), surface);
  };
  along(neck, at('neck'), at('head'), of('neck'));
  for (const [shoulder, arm, elbow] of [['shoulderLeft', 'armLeft', 'elbowLeft'], ['shoulderRight', 'armRight', 'elbowRight']] as const) {
    along(bone(shoulder), at(shoulder), at(arm), of(shoulder));
    along(bone(arm), at(arm), at(elbow), of(arm));
  }
  const skull = of('head');
  if (head && skull.length >= MIN_VERTICES) {
    // The middle of the box round what her head carries, not of the vertices (a face has many more than the back of a head).
    const min = new Vector3(Infinity, Infinity, Infinity), max = min.clone().negate();
    for (const v of skull) { min.min(v); max.max(v); }
    const centre = min.add(max).multiplyScalar(0.5), distances = skull.map(v => v.distanceTo(centre)).sort((x, y) => x - y);
    add(head, centre, null, quantile(distances, 0.5), skull, true);
  }
  return out;
}

/** Whether this place is a gap in the chain's own colliders (world, rest). */
export function isGap(place: HairPlace, own: readonly RigCollider[], scale: number): boolean {
  if (place.head) return !own.some(collider => collider.bone === place.collider.bone);
  const shapes = own.map(collider => ({ a: collider.offset.clone().applyMatrix4(collider.bone.matrixWorld),
    b: collider.tail ? collider.tail.clone().applyMatrix4(collider.bone.matrixWorld) : null, radius: (collider.radiusM + GAP_M) * scale }));
  const near = new Vector3();
  const open = place.surface.filter(v => shapes.every(shape => v.distanceTo(nearestOnSegment(v, shape.a, shape.b, near)) > shape.radius)).length;
  return open >= place.surface.length * GAP_SHARE;
}

/**
 * The standard place a bone's vertices belong to: itself, or its nearest ancestor that is one (VRoid's upper chest and a coat's rigid
 * helper bones go to her chest); null when something on the way swings.
 */
function placeOf(owner: Object3D, places: ReadonlySet<Object3D>, swinging: ReadonlySet<Object3D>): Object3D | null {
  let node: Object3D | null = owner;
  for (let depth = 0; node && depth < 1024; depth++, node = node.parent) {
    if (swinging.has(node)) return null;
    if (places.has(node)) return node;
  }
  return null;
}

/** Rest positions (world) of the vertices weighted most to each wanted place; clothes and hair that swing are left out. */
function stillVertices(meshes: LoadedModel['meshes'], wanted: ReadonlySet<Object3D>, places: ReadonlySet<Object3D>, swinging: ReadonlySet<Object3D>): Map<Object3D, Vector3[]> {
  const out = new Map<Object3D, Vector3[]>();
  for (const mesh of meshes) {
    const position = mesh.geometry.getAttribute('position'), skinIndex = mesh.geometry.getAttribute('skinIndex'), skinWeight = mesh.geometry.getAttribute('skinWeight');
    const skeleton = mesh.skeleton;
    if (!position || !skinIndex || !skinWeight || !skeleton) continue;
    const owners: (Bone | undefined)[] = [];
    let carried = 0;
    for (let i = 0; i < position.count; i++) {
      let best = -1, weight = 0;
      for (let k = 0; k < skinIndex.itemSize; k++) { const w = skinWeight.getComponent(i, k); if (w > weight) { weight = w; best = skinIndex.getComponent(i, k); } }
      const owner = skeleton.bones[best];
      owners.push(owner);
      if (owner && swinging.has(owner)) carried++;
    }
    if (position.count && carried / position.count >= SWINGING_SHARE) continue;
    const found = new Map<Object3D, Object3D | null>();
    owners.forEach((bone, i) => {
      if (!bone) return;
      let owner = found.get(bone);
      if (owner === undefined) found.set(bone, owner = placeOf(bone, places, swinging));
      if (!owner || !wanted.has(owner)) return;
      const v = mesh.applyBoneTransform(i, new Vector3().fromBufferAttribute(position, i)).applyMatrix4(mesh.matrixWorld);
      (out.get(owner) ?? out.set(owner, []).get(owner)!).push(v);
    });
  }
  return out;
}

const quantile = (sorted: readonly number[], q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
