/**
 * What every finder reads, made once per model (cached): all meshes' points in one numbering, which points are the same place
 * (welded into groups: seams, layered skin, blush and tear copies, outline layers), which groups touch (the surface graph), what a
 * name says each point is, and how much of each point a physics bone carries. Pure reading of a `PartSource`.
 */
import { roleOfBoneName, roleOfName } from './roles';
import type { PartSource, PartWeights } from './types';

export interface Prep {
  readonly source: PartSource;
  /** Number of points over all meshes; mesh m's vertex v is point offset[m] + v. */
  readonly n: number;
  readonly offset: Int32Array;
  readonly meshOf: Uint16Array;
  readonly pos: Float32Array;
  readonly bone: Uint16Array;
  readonly weight: Float32Array;
  /** Role bits (roles.ts) from the point's materials, its mesh's name and the bones that carry it. */
  readonly role: Uint8Array;
  /** How much of the point physics bones carry (0..1). */
  readonly physics: Float32Array;
  /** Height of the model (y extent) and the weld tolerance. */
  readonly height: number;
  readonly groupOf: Int32Array;
  readonly groups: number;
  /** Members of group g: memberList[memberStart[g] .. memberStart[g+1]). */
  readonly memberStart: Int32Array;
  readonly memberList: Int32Array;
  /** Neighbour groups of g (the surface graph): adjList[adjStart[g] .. adjStart[g+1]). */
  readonly adjStart: Int32Array;
  readonly adjList: Int32Array;
  /** Position of a group (its first member). */
  groupPos(g: number, out?: [number, number, number]): [number, number, number];
  /** Per mesh arrays (or null) from one value per group. */
  spread(valueOfGroup: Float32Array): PartWeights;
  /** Per-point weight on the bones flagged in `flags` (indexed by PartSource.bones). */
  weightOn(point: number, flags: Uint8Array): number;
  /** Flags for `root` and every bone below it (not through `stop` bones). */
  subtree(root: number, stop?: ReadonlySet<number>): Uint8Array;
}

const cache = new WeakMap<PartSource, Prep>();

export function prepOf(source: PartSource): Prep {
  let prep = cache.get(source);
  if (!prep) { prep = buildPrep(source); cache.set(source, prep); }
  return prep;
}

function buildPrep(source: PartSource): Prep {
  const offset = new Int32Array(source.meshes.length + 1);
  source.meshes.forEach((mesh, m) => { offset[m + 1] = offset[m] + mesh.rest.length / 3; });
  const n = offset[source.meshes.length];
  const pos = new Float32Array(n * 3), bone = new Uint16Array(n * 4), weight = new Float32Array(n * 4), meshOf = new Uint16Array(n);
  const role = new Uint8Array(n), physics = new Float32Array(n);
  let minY = Infinity, maxY = -Infinity;
  const boneRole = source.bones.map(b => roleOfBoneName(b.name));
  source.meshes.forEach((mesh, m) => {
    pos.set(mesh.rest, offset[m] * 3); bone.set(mesh.bone, offset[m] * 4); weight.set(mesh.weight, offset[m] * 4);
    const count = mesh.rest.length / 3, meshRole = roleOfName(mesh.mesh.name);
    for (let v = 0; v < count; v++) {
      const g = offset[m] + v;
      meshOf[g] = m; role[g] |= meshRole;
      const y = mesh.rest[v * 3 + 1]; if (y < minY) minY = y; if (y > maxY) maxY = y;
      let boneHair = 0;
      for (let k = 0; k < 4; k++) {
        const w = mesh.weight[v * 4 + k]; if (!(w > 0)) continue;
        const b = mesh.bone[v * 4 + k];
        if (source.bones[b]?.physics) physics[g] += w;
        if (w >= 0.5) boneHair |= boneRole[b] ?? 0;
      }
      role[g] |= boneHair;
    }
    for (const material of mesh.materials) { const r = roleOfName(material.name); if (r) for (const v of material.vertices) role[offset[m] + v] |= r; }
  });
  const height = Math.max(1e-6, maxY - minY), eps = height * 2e-5;
  // Weld: the same place (within eps) is one group.
  const groupOf = new Int32Array(n), table = new Map<string, number>();
  let groups = 0;
  for (let g = 0; g < n; g++) {
    const key = `${Math.round(pos[g * 3] / eps)},${Math.round(pos[g * 3 + 1] / eps)},${Math.round(pos[g * 3 + 2] / eps)}`;
    let id = table.get(key);
    if (id === undefined) { id = groups++; table.set(key, id); }
    groupOf[g] = id;
  }
  const memberStart = new Int32Array(groups + 1), memberList = new Int32Array(n);
  for (let g = 0; g < n; g++) memberStart[groupOf[g] + 1]++;
  for (let i = 0; i < groups; i++) memberStart[i + 1] += memberStart[i];
  { const fill = memberStart.slice(0, groups); for (let g = 0; g < n; g++) memberList[fill[groupOf[g]]++] = g; }
  // Surface graph over groups, from every mesh's triangles.
  const edges = new Set<number>();
  source.meshes.forEach((mesh, m) => {
    const geometry = mesh.mesh.geometry, index = geometry.index, count = mesh.rest.length / 3, triangles = Math.floor((index ? index.count : count) / 3);
    const at = (i: number) => groupOf[offset[m] + (index ? index.getX(i) : i)];
    for (let t = 0; t < triangles; t++) {
      const a = at(t * 3), b = at(t * 3 + 1), c = at(t * 3 + 2);
      for (const [p, q] of [[a, b], [b, c], [c, a]] as const) if (p !== q) { edges.add(Math.min(p, q) * groups + Math.max(p, q)); }
    }
  });
  const degree = new Int32Array(groups + 1);
  for (const e of edges) { degree[Math.floor(e / groups) + 1]++; degree[(e % groups) + 1]++; }
  for (let i = 0; i < groups; i++) degree[i + 1] += degree[i];
  const adjStart = degree, adjList = new Int32Array(adjStart[groups]);
  { const fill = adjStart.slice(0, groups); for (const e of edges) { const p = Math.floor(e / groups), q = e % groups; adjList[fill[p]++] = q; adjList[fill[q]++] = p; } }

  const prep: Prep = {
    source, n, offset, meshOf, pos, bone, weight, role, physics, height, groupOf, groups, memberStart, memberList, adjStart, adjList,
    groupPos: (g, out = [0, 0, 0]) => { const p = memberList[memberStart[g]] * 3; out[0] = pos[p]; out[1] = pos[p + 1]; out[2] = pos[p + 2]; return out; },
    spread(valueOfGroup) {
      return source.meshes.map((mesh, m) => {
        const count = mesh.rest.length / 3, out = new Float32Array(count);
        let any = false;
        for (let v = 0; v < count; v++) { const value = valueOfGroup[groupOf[offset[m] + v]]; if (value > 0) { out[v] = value; any = true; } }
        return any ? out : null;
      });
    },
    weightOn(point, flags) { let w = 0; for (let k = 0; k < 4; k++) if (flags[bone[point * 4 + k]]) w += weight[point * 4 + k]; return w; },
    subtree(root, stop) {
      const flags = new Uint8Array(source.bones.length);
      if (root < 0) return flags;
      flags[root] = 1;
      // Bones are not ordered parent-first in general: repeat until nothing is added (depth is small).
      for (let changed = true; changed;) {
        changed = false;
        source.bones.forEach((b, i) => { if (!flags[i] && b.parent >= 0 && flags[b.parent] && !stop?.has(i)) { flags[i] = 1; changed = true; } });
      }
      return flags;
    },
  };
  return prep;
}

/** Is every member of a group an eye-material point (such a group is excluded from skin)? Welded groups follow their weakest claim. */
export function groupRole(prep: Prep, group: number): number {
  let role = 0xff;
  for (let i = prep.memberStart[group]; i < prep.memberStart[group + 1]; i++) role &= prep.role[prep.memberList[i]];
  return role === 0xff ? 0 : role;
}

/** One value per group: the mean of `valueOfPoint` over the group's members (a seam or a layered copy reads as one place). */
export function groupMean(prep: Prep, valueOfPoint: (point: number) => number): Float32Array {
  const out = new Float32Array(prep.groups);
  for (let g = 0; g < prep.groups; g++) {
    let sum = 0;
    const from = prep.memberStart[g], to = prep.memberStart[g + 1];
    for (let i = from; i < to; i++) sum += valueOfPoint(prep.memberList[i]);
    out[g] = sum / Math.max(1, to - from);
  }
  return out;
}

/** Laplacian smoothing over the surface graph: each pass moves a group `mix` of the way to the mean of its neighbours. Returns a new array. */
export function smoothGroups(prep: Prep, values: Float32Array, passes: number, mix = 0.5): Float32Array {
  let cur = Float32Array.from(values), next = new Float32Array(prep.groups);
  for (let pass = 0; pass < passes; pass++) {
    for (let g = 0; g < prep.groups; g++) {
      const from = prep.adjStart[g], to = prep.adjStart[g + 1];
      if (from === to) { next[g] = cur[g]; continue; }
      let sum = 0;
      for (let i = from; i < to; i++) sum += cur[prep.adjList[i]];
      next[g] = cur[g] * (1 - mix) + (sum / (to - from)) * mix;
    }
    [cur, next] = [next, cur];
  }
  return cur;
}

export const smoothstep = (lo: number, hi: number, x: number): number => {
  if (!(hi > lo)) return x >= hi ? 1 : 0;
  const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};
