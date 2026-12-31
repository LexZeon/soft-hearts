/**
 * What layer 3 of the jelly works on: the meshes that are really drawn, their skin at rest and the bones that carry it
 * (docs/claude/2026-12-25-more-vrmsoft.md).
 *
 * An MMD figure's mesh is all of her: one geometry in its own space ('mesh': exactly what the jelly has always read). A VRM figure's mesh is
 * the standard skeleton, which has no vertices at all; the model under it is many meshes, each with its own space, bone order and materials
 * ('parts'). The soft layer already reads such a model into one space with one list of bones (../deform/parts/source.ts), told apart by the
 * file's own humanoid table, never by names; this reads the same, in the stage's units (so sizes and springs mean the same on any model).
 *
 * Reads only. A model that cannot be read has no skins: nothing on it is soft, and nothing else changes.
 */
import { Matrix4, Vector3, type Bone, type BufferAttribute, type InterleavedBufferAttribute, type SkinnedMesh } from 'three';
import { standardBoneOfName, type StandardBone } from '../../../shared/foundation/universal-skeleton';
import { softModelOf } from '../deform/models';
import { softSourceOf } from '../deform/find';
import { findParts, type PartSource } from '../deform/parts';
import { CarriedPart } from '../deform/space';

/** One drawn mesh of her at rest, in the body's space. */
export interface SoftSkin {
  readonly mesh: SkinnedMesh;
  readonly count: number;
  rest(vertex: number, out: Vector3): Vector3;
  /** Influence `k` (0..3): which bone (the body's numbering) and how much. */
  bone(vertex: number, k: number): number;
  weight(vertex: number, k: number): number;
}
/** A cheek the soft layer's own finder found: where, how big, and how much of each skin's vertices is it. */
export interface SoftCheek { readonly side: -1 | 1; readonly center: Vector3; readonly radius: number; readonly weights: readonly (Float32Array | null)[] }

export interface SoftBody {
  readonly form: 'mesh' | 'parts';
  readonly skins: readonly SoftSkin[];
  role(slot: StandardBone): number | undefined;
  /** A bone's place at rest, or null. */
  at(bone: number): Vector3 | null;
  /** The bones whose skin is these parts' (their own, and the helper bones that belong to them and do not swing). */
  mask(slots: readonly StandardBone[]): number[];
  /** Body space at rest → the world, as this bone carries it now; null when it cannot be told. */
  carried(bone: number, out: Matrix4): Matrix4 | null;
  /** Her cheeks as found on her face; null: tell them from her eyes (an MMD model's eye bones sit in her eyes). */
  readonly cheeks: readonly SoftCheek[] | null;
  /** The model's own physics moves the skin here, hung from her trunk. */
  swings(center: Vector3, radius: number): boolean;
}

type Attribute = BufferAttribute | InterleavedBufferAttribute;
const D_BONE = /^(左|右)足D$/u, TWIST = /^(左|右)腕捩\d?$/u;

/** Bind-pose position of every bone in mesh space (inverse(bindMatrix) · inverse(boneInverse) · origin). Not mesh.bindMatrixInverse: an attached mesh keeps that one equal to its CURRENT world inverse, so it moves with where she stands. */
export function bindBonePositions(mesh: SkinnedMesh): Vector3[] {
  const toMesh = new Matrix4().copy(mesh.bindMatrix).invert(), m = new Matrix4();
  return mesh.skeleton.bones.map((_, index) => {
    const inverse = mesh.skeleton.boneInverses[index];
    if (!inverse) return new Vector3(Number.NaN, Number.NaN, Number.NaN);
    m.copy(inverse).invert().premultiply(toMesh);
    return new Vector3().setFromMatrixPosition(m);
  });
}

/** One mesh that is all of her (MMD): its own space, its own bones by their names. */
function meshBody(mesh: SkinnedMesh): SoftBody {
  const { bones } = mesh.skeleton, places = bindBonePositions(mesh), roles = new Map<StandardBone, number>();
  bones.forEach((bone, index) => { const role = standardBoneOfName(bone.name); if (role && !roles.has(role)) roles.set(role, index); });
  /** Extra mask bones by name: MMD's D bones (足D carry the thigh skin on many models) and arm twist bones. */
  // ui-zh-ok: MMD's own bone names
  const named = (pattern: RegExp, side: '左' | '右'): number[] => bones.flatMap((bone, index) => {
    const name = bone.name.normalize('NFKC'); return pattern.test(name) && name.startsWith(side) ? [index] : [];
  });
  // ui-zh-ok: MMD's own bone names
  const extra: Partial<Record<StandardBone, () => number[]>> = { legLeft: () => named(D_BONE, '左'), legRight: () => named(D_BONE, '右'), armLeft: () => named(TWIST, '左'), armRight: () => named(TWIST, '右') };
  const { geometry } = mesh, position = geometry.getAttribute('position') as Attribute | undefined;
  const skinIndex = geometry.getAttribute('skinIndex') as Attribute | undefined, skinWeight = geometry.getAttribute('skinWeight') as Attribute | undefined;
  const skins: SoftSkin[] = position && skinIndex && skinWeight ? [{ mesh, count: position.count, rest: (v, out) => out.set(position.getX(v), position.getY(v), position.getZ(v)),
    bone: (v, k) => skinIndex.getComponent(v, k), weight: (v, k) => skinWeight.getComponent(v, k) }] : [];
  return {
    form: 'mesh', skins, cheeks: null, swings: () => false, // her physics' chest is told by its rigid bodies (stage-jelly.ts physicsOwnership)
    role: slot => roles.get(slot),
    at: bone => Number.isFinite(places[bone]?.x) ? places[bone] : null,
    mask: slots => slots.flatMap(slot => { const own = roles.get(slot); return [...own === undefined ? [] : [own], ...extra[slot]?.() ?? []]; }),
    carried(bone, out) {
      const node = bones[bone] as Bone | undefined, inverse = mesh.skeleton.boneInverses[bone];
      if (!node || !inverse) return null;
      node.updateWorldMatrix(true, false);
      return out.copy(node.matrixWorld).multiply(inverse).multiply(mesh.bindMatrix);
    },
  };
}

const NOTHING: SoftBody = Object.freeze({ form: 'parts', skins: [], cheeks: [], role: () => undefined, at: () => null, mask: () => [], carried: () => null, swings: () => false });
/** Her trunk's bones: what hangs from them over her chest is her bust's own springs or cloth, not her hair. */
const TRUNK = ['upperBody', 'upperBody2'] as const satisfies readonly StandardBone[];
/** From this share of the skin there on swinging bones, the place is the physics'. */
const SWINGING = 0.15;

/** A model of many meshes (a VRM as it is), read once (../deform/parts/source.ts). */
function partsBody(source: PartSource): SoftBody {
  // The stage's units: the model's root carries its scale (metres → stage units), so a radius is as long here as it is drawn.
  const scale = new Vector3().setFromMatrixColumn(source.root.matrixWorld, 0).length();
  if (!(scale > 0) || !Number.isFinite(scale)) return NOTHING;
  const { bones } = source, places = bones.map(bone => new Vector3(...bone.rest).multiplyScalar(scale));
  // Each bone's standard part: itself, or the nearest ancestor that is one (an upper chest, a twist or a coat's stiff helper go with it);
  // -1 when something on the way swings. `hung`: where what swings hangs from.
  const partOf = (index: number): number => { for (let b = index; b >= 0; b = bones[b].parent) if (bones[b].standard) return b; return -1; };
  const part = bones.map((bone, index) => bone.physics ? -1 : partOf(index)), hung = bones.map((bone, index) => bone.physics ? partOf(index) : -1);
  const role = (slot: StandardBone) => { const index = source.bone(slot); return index < 0 ? undefined : index; };
  const skins: SoftSkin[] = source.meshes.map(({ mesh, rest, bone, weight }) => ({ mesh, count: rest.length / 3,
    rest: (v, out) => out.set(rest[v * 3], rest[v * 3 + 1], rest[v * 3 + 2]).multiplyScalar(scale), bone: (v, k) => bone[v * 4 + k], weight: (v, k) => weight[v * 4 + k] }));
  const carriers = new Map<number, CarriedPart | null>(), back = new Matrix4().makeScale(1 / scale, 1 / scale, 1 / scale), point = new Vector3();
  let cheeks: SoftCheek[] | null = null;
  return {
    form: 'parts', skins, role,
    at: bone => Number.isFinite(places[bone]?.x) ? places[bone] : null,
    mask: slots => { const wanted = new Set(slots.map(slot => source.bone(slot))); return part.flatMap((owner, index) => owner >= 0 && wanted.has(owner) ? [index] : []); },
    carried(bone, out) {
      if (!carriers.has(bone)) carriers.set(bone, CarriedPart.of(source, bone, 1));
      const now = carriers.get(bone)?.now();
      return now ? out.copy(now.toWorld).multiply(back) : null;
    },
    // A VRM's eye bones may sit anywhere behind the eyes (VRoid's nearly touch), so her cheeks are the ones found on her face.
    get cheeks() { return cheeks ??= (findParts(source).cheeks.part ?? []).map(({ side, center, radius, weights }) => ({ side, center: new Vector3(...center).multiplyScalar(scale), radius: radius * scale, weights })); },
    swings(center, radius) {
      const trunk = new Set(TRUNK.map(slot => source.bone(slot)));
      let all = 0, swinging = 0;
      for (const skin of skins) for (let v = 0; v < skin.count; v++) {
        if (skin.rest(v, point).distanceTo(center) > radius) continue;
        for (let k = 0; k < 4; k++) { const w = skin.weight(v, k), from = hung[skin.bone(v, k)]; all += w; if (from >= 0 && trunk.has(from)) swinging += w; }
      }
      return swinging > SWINGING * all;
    },
  };
}

/** A figure draws another model's meshes than its own (a VRM): it is posed, and so read, after the figure's frame. */
export const drawnApart = (mesh: SkinnedMesh): boolean => softModelOf(mesh) !== null;

/** One reading per loaded model, for as long as it is there. */
const read = new WeakMap<object, SoftBody>();
/** The body behind a figure's mesh: the mesh itself, or the model drawn under a standard skeleton. */
export function softBodyOf(mesh: SkinnedMesh): SoftBody {
  const loaded = softModelOf(mesh);
  if (!loaded) return meshBody(mesh);
  let body = read.get(loaded);
  if (!body) {
    try { body = partsBody(softSourceOf(loaded)); } catch { body = NOTHING; } // an odd model stays exactly as it is
    read.set(loaded, body);
  }
  return body;
}
