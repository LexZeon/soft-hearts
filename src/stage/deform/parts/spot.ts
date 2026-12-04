/**
 * The soft layer's parts, step 6: a spot anywhere on her that a pull can take (a sleeve, a coat, a lock of hair, a skirt's hem).
 * Found at the moment she is grabbed: from the point and the vertex under the pointer, the connected piece of surface around it,
 * inside the radius, falling smoothly to 0 at the radius. It never crosses a gap to another layer: the sleeve's spot does not
 * reach the body behind it, because nothing joins their surfaces (a layer drawn over the same places as another but not welded to
 * it, like a separate blush mesh, is not carried: the caller moves the carrying bone's whole part for that).
 */
import { prepOf } from './prep';
import type { Found, PartSource, SpotPart, Xyz } from './types';

export interface SpotRequest {
  /** Where she was grabbed, in model space. */
  readonly point: Xyz;
  /** The vertex under the pointer if the pick knows it (mesh index in PartSource.meshes, vertex in that mesh). */
  readonly mesh?: number;
  readonly vertex?: number;
  /** How big a bite (model units). */
  readonly radius: number;
}

export function findSpot(source: PartSource, request: SpotRequest): Found<SpotPart> {
  const { point, radius } = request;
  if (!(radius > 0) || !point.every(Number.isFinite)) return { part: null, sure: 0, why: '半径或位置不对' }; // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
  const prep = prepOf(source), p = prep.pos;
  const dist2 = (point3: number) => (p[point3 * 3] - point[0]) ** 2 + (p[point3 * 3 + 1] - point[1]) ** 2 + (p[point3 * 3 + 2] - point[2]) ** 2;
  let start = -1;
  if (Number.isInteger(request.mesh) && Number.isInteger(request.vertex) && request.mesh! >= 0 && request.mesh! < source.meshes.length
    && request.vertex! >= 0 && request.vertex! < source.meshes[request.mesh!].rest.length / 3) {
    const at = prep.offset[request.mesh!] + request.vertex!;
    if (dist2(at) <= radius * radius) start = at;
  }
  if (start < 0) { let best = Infinity; for (let g = 0; g < prep.n; g++) { const d = dist2(g); if (d < best) { best = d; start = g; } } if (!(best <= radius * radius)) return { part: null, sure: 0, why: '这个位置附近没有模型的点' }; } // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
  // Walk the surface from the start, only through points inside the radius.
  const weightOfGroup = new Map<number, number>(), queue = [prep.groupOf[start]], r2 = radius * radius, g3: [number, number, number] = [0, 0, 0];
  const seen = new Set<number>(queue);
  for (let k = 0; k < queue.length; k++) {
    const g = queue[k];
    prep.groupPos(g, g3);
    const u = ((g3[0] - point[0]) ** 2 + (g3[1] - point[1]) ** 2 + (g3[2] - point[2]) ** 2) / r2;
    weightOfGroup.set(g, (1 - u) * (1 - u));
    for (let i = prep.adjStart[g]; i < prep.adjStart[g + 1]; i++) {
      const h = prep.adjList[i];
      if (seen.has(h)) continue;
      seen.add(h); prep.groupPos(h, g3);
      if ((g3[0] - point[0]) ** 2 + (g3[1] - point[1]) ** 2 + (g3[2] - point[2]) ** 2 < r2) queue.push(h);
    }
  }
  // Per mesh weights, and the bone that carries the spot (the one with most weight over it).
  const carried = new Float64Array(source.bones.length), out = source.meshes.map(mesh => new Float32Array(mesh.rest.length / 3));
  for (const [g, w] of weightOfGroup) {
    for (let i = prep.memberStart[g]; i < prep.memberStart[g + 1]; i++) {
      const q = prep.memberList[i], m = prep.meshOf[q];
      out[m][q - prep.offset[m]] = w;
      for (let k = 0; k < 4; k++) carried[prep.bone[q * 4 + k]] += w * prep.weight[q * 4 + k];
    }
  }
  let bone = 0;
  carried.forEach((value, index) => { if (value > carried[bone]) bone = index; });
  if (!(carried[bone] > 0)) return { part: null, sure: 0, why: '这一块没有骨头带着' }; // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
  const reached = weightOfGroup.size;
  return { part: { center: point, radius, bone, weights: out.map(a => (a.some(v => v > 0) ? a : null)) }, sure: Math.min(1, reached / 12), why: `${reached} 个位置，由 ${source.bones[bone].name} 带着` }; // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
}
