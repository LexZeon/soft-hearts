/**
 * I-147 全身果冻, layer 3: where the soft regions are on a model (docs/claude/2026-11-17-whole-body-jelly.md). Pure: reads the
 * mesh's bind-pose vertices, its skinning weights and its bones; changes nothing and paints nothing.
 *
 * A region is a soft blob: its mask bones (the model's own skinning weights say how much a vertex belongs to it), a centre and a
 * size in the bind pose, and the deform bone that carries it (its driver: the spring follows that point's acceleration).
 * Centres and sizes come from the skeleton's proportions (scale-free) and, for the front or back surface, from the vertices.
 * Three's MMD coordinates: +y up, she faces +z, her left is +x (shared/foundation/universal-skeleton.ts).
 *
 * What is read is a body (soft-body.ts): an MMD mesh as it is, or every mesh of a VRM in one space.
 *
 * Per vertex at most SLOTS regions (the strongest by mask × closeness within the largest allowed radius), as two vec3 attributes:
 * region indices and mask weights (a model of many meshes: both packed in one, and the distance from the centre in the other, since its
 * meshes need not share a space). The vertex shader applies the falloff from the centre with the live radius and exponent.
 */
import { Vector3, type SkinnedMesh } from 'three';
import type { StandardBone } from '../../../shared/foundation/universal-skeleton';
import { JELLY_BOUNDS, type SoftRegion } from '../../../shared/stage/jelly-tuning';
import { softBodyOf, type SoftBody } from './soft-body';

export const MAX_SOFT_REGIONS = 12;
export const SLOTS = 3;

export interface SoftRegionInfo {
  kind: SoftRegion;
  /** -1 her right, 0 middle, 1 her left. */
  side: -1 | 0 | 1;
  /** Bones whose skinning weight puts a vertex in this region. */
  bones: number[];
  /** The deform bone that carries the region (its point's acceleration drives the spring). */
  driver: number;
  /** Bind-pose centre (mesh space) and size (model units). */
  center: [number, number, number];
  radius: number;
  /** Per skin of the body, how much of each vertex is this region (a cheek found on her face); absent: its bones say. */
  own?: readonly (Float32Array | null)[];
}

/** One skin's slots. */
export interface SoftRegionMap {
  regions: SoftRegionInfo[];
  /** Per vertex, SLOTS region indices (as floats, for the shader) and SLOTS mask weights (0..1). */
  slotRegion: Float32Array;
  slotWeight: Float32Array;
  /** How far the vertex is from each slot's centre, at rest (the body's space). */
  slotFar: Float32Array;
  /** Vertices with any weight, per region (for tests and the lab's numbers). */
  counts: number[];
}

/**
 * The model's soft regions. `hasChestBones`: the model's own physics already moves the chest (then no chest region here).
 * A region whose bones or landmarks are missing is simply left out.
 */
export function findSoftRegions(mesh: SkinnedMesh, hasChestBones: boolean, body: SoftBody = softBodyOf(mesh)): SoftRegionInfo[] {
  const index = (key: StandardBone) => body.role(key);
  const pos = (key: StandardBone) => { const bone = index(key); return bone === undefined ? null : body.at(bone); };
  const upper = pos('upperBody'), upper2 = pos('upperBody2') ?? upper, neck = pos('neck') ?? pos('head'), lower = pos('lowerBody') ?? upper;
  const armL = pos('armLeft'), armR = pos('armRight');
  if (!upper || !upper2 || !neck || !lower || !armL || !armR) return [];
  const width = Math.abs(armL.x - armR.x), torso = Math.max(1e-6, neck.y - lower.y);
  if (!(width > 0)) return [];
  if (!body.skins.length) return [];
  const out: SoftRegionInfo[] = [];
  const add = (kind: SoftRegion, side: -1 | 0 | 1, bones: number[], driver: number | undefined, center: Vector3 | null, radius: number, own?: SoftRegionInfo['own']) => {
    const list = [...new Set(bones)];
    if (!list.length || driver === undefined || !center || !(radius > 0) || out.length >= MAX_SOFT_REGIONS) return;
    out.push({ kind, side, bones: list, driver, center: [center.x, center.y, center.z], radius, ...own ? { own } : {} });
  };
  /** The front (+1) or back (-1) surface z of the vertices that belong to `bones`, near (x, y). */
  const p = new Vector3();
  const surface = (bones: number[], x: number, y: number, dir: 1 | -1, band: number): number | null => {
    const set = new Set(bones);
    let best: number | null = null;
    for (const skin of body.skins) for (let v = 0; v < skin.count; v++) {
      skin.rest(v, p);
      if (Math.abs(p.y - y) > band || Math.abs(p.x - x) > band) continue;
      let w = 0;
      for (let k = 0; k < 4; k++) if (set.has(skin.bone(v, k))) w += skin.weight(v, k);
      if (w < 0.3) continue;
      const z = p.z * dir;
      if (best === null || z > best) best = z;
    }
    return best === null ? null : best * dir;
  };
  const inside = (x: number, y: number, z: number | null, dir: 1 | -1, depth: number) => z === null ? null : new Vector3(x, y, z - dir * depth);

  // Belly: the front of the trunk around the lower spine bone.
  { const r = 0.32 * width, y = upper.y + 0.05 * torso, bones = body.mask(['upperBody', 'lowerBody', 'waist']);
    add('belly', 0, bones, index('upperBody'), inside(0, y, surface(bones, 0, y, 1, 0.12 * torso), 1, 0.25 * r), r); }
  // Hips: the back below the lower body bone.
  { const r = 0.3 * width, y = lower.y - 0.12 * torso, bones = body.mask(['lowerBody', 'legLeft', 'legRight']);
    add('hips', 0, bones, index('lowerBody'), inside(0, y, surface(bones, 0, y, -1, 0.12 * torso), -1, 0.2 * r), r); }
  for (const side of [1, -1] as const) {
    const leg = pos(side > 0 ? 'legLeft' : 'legRight'), knee = pos(side > 0 ? 'kneeLeft' : 'kneeRight');
    if (leg && knee) add('thighs', side, body.mask([side > 0 ? 'legLeft' : 'legRight']), index(side > 0 ? 'legLeft' : 'legRight'),
      leg.clone().lerp(knee, 0.4), 0.45 * leg.distanceTo(knee));
    const arm = side > 0 ? armL : armR, elbow = pos(side > 0 ? 'elbowLeft' : 'elbowRight');
    if (elbow) add('upperArms', side, body.mask([side > 0 ? 'armLeft' : 'armRight']), index(side > 0 ? 'armLeft' : 'armRight'),
      arm.clone().lerp(elbow, 0.55), 0.42 * arm.distanceTo(elbow));
  }
  // Cheeks: below and a little outside each eye, at the face's front surface.
  const eyeL = pos('eyeLeft'), eyeR = pos('eyeRight'), head = index('head');
  if (body.cheeks) for (const cheek of body.cheeks) add('cheeks', cheek.side, head === undefined ? [] : [head], head, cheek.center, cheek.radius, cheek.weights);
  else if (eyeL && eyeR && head !== undefined) {
    const d = eyeL.distanceTo(eyeR);
    for (const [side, eye] of [[1, eyeL], [-1, eyeR]] as const) {
      const r = 0.5 * d, x = eye.x + side * 0.15 * d, y = eye.y - 0.55 * d;
      const z = surface([head], x, y, 1, 0.3 * d);
      add('cheeks', side, [head], head, inside(x, y, z, 1, 0.25 * r), r);
    }
  }
  // Chest, only when the model's own physics does not move it.
  if (!hasChestBones) {
    const bones = body.mask([index('upperBody2') === undefined ? 'upperBody' : 'upperBody2']), y = upper2.y + 0.35 * (neck.y - upper2.y), r = 0.26 * width;
    for (const side of [1, -1] as const) {
      const x = side * 0.25 * width;
      const center = inside(x, y, surface(bones, x, y, 1, 0.15 * torso), 1, 0.3 * r);
      if (!center || !body.swings(center, r)) add('chest', side, bones, index('upperBody2') ?? index('upperBody'), center, r);
    }
  }
  return out;
}

/** The falloff the vertex shader applies (the same formula, for tests and the CPU side): 0 outside the radius. */
export function softFalloff(distance: number, radius: number, falloff: number): number {
  if (!(radius > 0)) return 0;
  const u = Math.min(1, Math.max(0, 1 - distance / radius));
  return u <= 0 ? 0 : Math.pow(u, falloff);
}

/** Per-vertex slots, a map per skin: the regions a vertex belongs to by its skinning weights (or the region's own), strongest first, within the largest allowed radius. */
export function softRegionMaps(body: SoftBody, regions: readonly SoftRegionInfo[]): SoftRegionMap[] {
  const byBone = new Map<number, number[]>();
  regions.forEach((region, r) => { if (!region.own) for (const bone of region.bones) { const list = byBone.get(bone) ?? []; list.push(r); byBone.set(bone, list); } });
  const reach = JELLY_BOUNDS.radius[1], p = new Vector3();
  return body.skins.map((skin, at) => {
    const { count } = skin, slotRegion = new Float32Array(count * SLOTS), slotWeight = new Float32Array(count * SLOTS), slotFar = new Float32Array(count * SLOTS);
    const counts = regions.map(() => 0), mask = new Float64Array(regions.length), picked: { r: number; w: number; rank: number; far: number }[] = [];
    for (let v = 0; v < count; v++) {
      mask.fill(0);
      for (let k = 0; k < 4; k++) {
        const weight = skin.weight(v, k);
        if (weight <= 0) continue;
        for (const r of byBone.get(skin.bone(v, k)) ?? []) mask[r] += weight;
      }
      regions.forEach((region, r) => { if (region.own) mask[r] = region.own[at]?.[v] ?? 0; });
      picked.length = 0;
      skin.rest(v, p);
      for (let r = 0; r < regions.length; r++) {
        if (mask[r] <= 1e-4) continue;
        const c = regions[r].center, distance = Math.hypot(p.x - c[0], p.y - c[1], p.z - c[2]);
        const closeness = 1 - distance / (regions[r].radius * reach);
        if (closeness > 0) picked.push({ r, w: Math.min(1, mask[r]), rank: Math.min(1, mask[r]) * closeness, far: distance });
      }
      picked.sort((a, b) => b.rank - a.rank);
      for (let s = 0; s < Math.min(SLOTS, picked.length); s++) {
        slotRegion[v * SLOTS + s] = picked[s].r; slotWeight[v * SLOTS + s] = picked[s].w; slotFar[v * SLOTS + s] = picked[s].far; counts[picked[s].r]++;
      }
    }
    return { regions: [...regions], slotRegion, slotWeight, slotFar, counts };
  });
}
