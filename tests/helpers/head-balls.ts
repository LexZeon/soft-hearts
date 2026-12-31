// Synthetic heads built from spheres and caps of spheres, all bound to one head bone, each piece in its own material (a model's groups), for
// the face points measureHead reads (src/unbound/arm-reach-head.ts, src/unbound/head-skin.ts). Millimetres in, model units inside.
import { Bone, BufferAttribute, BufferGeometry, Float32BufferAttribute, Skeleton, SkinnedMesh, Triangle, Uint32BufferAttribute, Vector3 } from 'three';
import type { HeadShape } from '../../src/unbound/arm-reach-head';
import { MMD_UNIT_M } from '../../shared/unbound/world';

export const MM = 0.001 / MMD_UNIT_M;

export interface Ball {
  /** Radius (mm). */
  radius: number;
  /** Where its middle sits (mm, head-local: +y up, +z ahead). */
  at?: [number, number, number];
  /** Keep only the points this accepts (mm, relative to the ball's middle) and the cells whose corners it kept: a cap, a mask. */
  keep?: (x: number, y: number, z: number) => boolean;
  /** Around × up cells (default 72 × 48). */
  grid?: [number, number];
  /** Its columns turned this share of a cell around the vertical (0: a column straight ahead; 0.5: none on its middle, DeepSeek c613 §5). */
  turn?: number;
  /** Stretch it along x, y, z after `keep` (an ellipsoid: a tall hood). */
  stretch?: [number, number, number];
  /** Its material id (default: its place in the list). */
  material?: number;
  /**
   * What her face's morphs move of it (face-evidence.ts): 'face', its points in the mouth's region (an あ shape) and in the eyes' (a まばたき
   * shape), as a face's skin; 'mouth', all of it with the mouth (the mouth's inside); none: nothing (hair, a hood, a hat, a visor).
   */
  morph?: 'face' | 'mouth';
  /** How far those morphs move it (mm, default 2; the teeth move most: Codex T-1732). */
  move?: number;
}

/** Where the head-balls face's mouth and eyes are (mm, head-local) for its morphs and eye bones. */
export const MOUTH_REGION = (x: number, y: number, z: number) => Math.abs(x) < 25 && y < -15 && y > -50 && z > 0;
export const EYE_REGION = (x: number, y: number, z: number) => Math.abs(x) > 12 && Math.abs(x) < 45 && y > 8 && y < 38 && z > 0;
/** The eye bones a head-balls head gets with `eyes: true`: inside the ball, as real rigs place their pivots (mm). */
export const EYE_PIVOT: [number, number, number] = [30, 20, 45];
export interface HeadRig {
  /** Eye bones 左目 / 右目 at ±EYE_PIVOT (true) or at ±x, y, z (mm). */
  eyes?: boolean | [number, number, number];
}

/** A latitude-longitude sphere of `radius` (units), keeping the points `keep` accepts and the cells whose corners it kept. */
function shell(radius: number, keep: (x: number, y: number, z: number) => boolean, nx: number, ny: number, turn = 0) {
  const pts: { x: number; y: number; z: number; ui: number; uj: number }[] = [];
  for (let j = 0; j <= ny; j++) {
    const phi = Math.PI * j / ny, y = radius * Math.cos(phi);
    for (let i = 0; i < nx; i++) {
      const th = 2 * Math.PI * (i + turn) / nx, x = radius * Math.sin(phi) * Math.sin(th), z = radius * Math.sin(phi) * Math.cos(th);
      if (keep(x, y, z)) pts.push({ x, y, z, ui: i, uj: j });
    }
  }
  const map = new Map<number, number>(pts.map((p, i) => [p.uj * 1000 + p.ui, i])), tris: number[] = [];
  const key = (j: number, i: number) => j * 1000 + ((i % nx + nx) % nx);
  for (const p of pts) {
    const a = map.get(key(p.uj, p.ui)), b = map.get(key(p.uj + 1, p.ui)), c = map.get(key(p.uj + 1, p.ui + 1)), d = map.get(key(p.uj, p.ui + 1));
    if (a !== undefined && b !== undefined && c !== undefined) tris.push(a, b, c);
    if (a !== undefined && c !== undefined && d !== undefined) tris.push(a, c, d);
  }
  return { pts, tris };
}

/** The head these pieces make, as an MMD mesh with one head bone (no eye bones: measureHead takes the head's middle for the eye line). */
export function ballHead(balls: readonly Ball[], rig: HeadRig = {}): { mesh: SkinnedMesh; head: Bone } {
  const positions: number[] = [], normals: number[] = [], tris: number[] = [], mats: number[] = [], lips: number[] = [], lids: number[] = [];
  balls.forEach((ball, n) => {
    const [ox, oy, oz] = (ball.at ?? [0, 0, 0]).map(v => v * MM), keep = ball.keep ?? (() => true), [nx, ny] = ball.grid ?? [72, 48];
    const [sx, sy, sz] = ball.stretch ?? [1, 1, 1];
    const s = shell(ball.radius * MM, (x, y, z) => keep(x / MM, y / MM, z / MM), nx, ny, ball.turn), start = positions.length / 3;
    for (const p of s.pts) {
      positions.push(p.x * sx + ox, p.y * sy + oy, p.z * sz + oz);
      const [hx, hy, hz] = [(p.x * sx + ox) / MM, (p.y * sy + oy) / MM, (p.z * sz + oz) / MM];
      lips.push(ball.morph === 'mouth' || (ball.morph === 'face' && MOUTH_REGION(hx, hy, hz)) ? -(ball.move ?? 2) * MM : 0);
      lids.push(ball.morph === 'face' && EYE_REGION(hx, hy, hz) ? -1 * MM : 0);
      const n = [p.x / sx, p.y / sy, p.z / sz], l = Math.hypot(n[0], n[1], n[2]);
      normals.push(n[0] / l, n[1] / l, n[2] / l);
    }
    for (const i of s.tris) tris.push(i + start);
    for (let k = 0; k < s.tris.length / 3; k++) mats.push(ball.material ?? n);
  });
  const g = new BufferGeometry(), count = positions.length / 3;
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  g.setIndex(new Uint32BufferAttribute(tris, 1));
  g.setAttribute('skinIndex', new Float32BufferAttribute(Array(count).fill(0), 1));
  g.setAttribute('skinWeight', new Float32BufferAttribute(Array(count).fill(1), 1));
  for (let k = 0; k < mats.length;) {
    let end = k;
    while (end < mats.length && mats[end] === mats[k]) end++;
    g.addGroup(3 * k, 3 * (end - k), mats[k]);
    k = end;
  }
  if (balls.some(b => b.morph)) {
    const target = (name: string, dy: number[]) => { const a = new Float32BufferAttribute(dy.flatMap(v => [0, v, 0]), 3); a.name = name; return a; };
    g.morphAttributes.position = [target('あ', lips), target('まばたき', lids)]; // ui-zh-ok: MMD morph names inside a model
    g.morphTargetsRelative = true;
  }
  const head = new Bone(); head.name = '頭'; // ui-zh-ok: MMD bone name inside a model
  const bones = [head];
  const pivot = rig.eyes === true ? EYE_PIVOT : rig.eyes || null;
  if (pivot) for (const s of [1, -1]) {
    const eye = new Bone(); eye.name = s > 0 ? '左目' : '右目'; // ui-zh-ok: MMD bone names inside a model
    eye.position.set(s * pivot[0] * MM, pivot[1] * MM, pivot[2] * MM); head.add(eye); bones.push(eye);
  }
  const mesh = new SkinnedMesh(g); mesh.add(head);
  mesh.updateMatrixWorld(true); mesh.bind(new Skeleton(bones));
  return { mesh, head };
}

/** Cheeks, chin and mouth by name. */
export const faceAnchors = (shape: HeadShape) => ({ 'left cheek': shape.cheek.left, 'right cheek': shape.cheek.right, chin: shape.chin, mouth: shape.mouth });

/**
 * Codex T-1710: the second ball of a skin (72 × 48) + mouth's inside (24 × 16) + third piece head, with one triangle of the inside's back taken
 * out (three open edges), or its seam opened (the column where its grid closes gets its own copies of those vertices).
 */
export function openUp(mode: 'hole' | 'seam') {
  return (g: BufferGeometry) => {
    const group = g.groups[1], index = Array.from(g.index!.array), start = 72 * 49, last = start + 24 * 16;
    // Its poles as one vertex each (the grid repeats them), degenerate triangles out.
    const tris: number[] = [], seam = new Map<number, number>(), count = g.getAttribute('position').count;
    let removed = false;
    for (let k = group.start; k < group.start + group.count; k += 3) {
      const tri = index.slice(k, k + 3).map(i => (i < start + 24 ? start : i >= last ? last : i));
      if (new Set(tri).size < 3) continue;
      if (mode === 'hole' && !removed && tri.includes(start + 24 * 8 + 12)) { removed = true; continue; }
      const column = (i: number) => (i - start) % 24;
      if (mode === 'seam' && tri.some(i => column(i) === 23)) {
        for (let j = 0; j < 3; j++) if (column(tri[j]) === 0 && tri[j] !== start && tri[j] !== last) {
          if (!seam.has(tri[j])) seam.set(tri[j], count + seam.size);
          tri[j] = seam.get(tri[j])!;
        }
      }
      tris.push(...tri);
    }
    for (const [name, attribute] of Object.entries(g.attributes)) {
      const values = Array.from(attribute.array as ArrayLike<number>), size = attribute.itemSize;
      for (const i of seam.keys()) values.push(...values.slice(i * size, (i + 1) * size));
      g.setAttribute(name, new BufferAttribute(new (attribute.array.constructor as Float32ArrayConstructor)(values), size));
    }
    index.splice(group.start, group.count, ...tris);
    g.groups[2].start += tris.length - group.count; group.count = tris.length;
    g.setIndex(index);
  };
}

/** Each face point's distance (mm) to the nearest triangle of the given pieces (by their place in the list): 0 when it sits on them. */
export function gapsTo(mesh: SkinnedMesh, shape: HeadShape, pieces: readonly number[]): Record<string, number> {
  const g = mesh.geometry, pos = g.getAttribute('position'), tri = new Triangle(), near = new Vector3();
  return Object.fromEntries(Object.entries(faceAnchors(shape)).map(([name, p]) => {
    let best = Infinity;
    for (const k of pieces) {
      const o = g.groups[k];
      for (let i = o.start; i < o.start + o.count; i += 3) {
        tri.setFromAttributeAndIndices(pos, g.index!.getX(i), g.index!.getX(i + 1), g.index!.getX(i + 2));
        best = Math.min(best, tri.closestPointToPoint(p, near).distanceTo(p) / MM);
      }
    }
    return [name, best];
  }));
}

/** A change made to a head-balls geometry before it is measured. */
export type Edit = (g: BufferGeometry, mesh: SkinnedMesh) => void;
/** Inserts the centroid into `k` triangles of piece `piece`, in a fixed spread-out order: the same shape with a few more points (Codex T-1815). */
export function finer(piece: number, k: number): Edit {
  return g => {
    const group = g.groups[piece], pos = g.getAttribute('position'), index = Array.from(g.index!.array);
    const v = (i: number) => new Vector3().fromBufferAttribute(pos, i), seeds: number[] = [];
    for (let t = group.start; t < group.start + group.count; t += 3) if (new Triangle(v(index[t]), v(index[t + 1]), v(index[t + 2])).getArea() / MM / MM > 1e-5) seeds.push(t);
    seeds.sort((a, b) => (a * 313 % 997) - (b * 313 % 997) || a - b);
    const coords = Array.from(pos.array as ArrayLike<number>), normals = Array.from(g.getAttribute('normal').array as ArrayLike<number>), extra: number[] = [];
    for (const t of seeds.slice(0, k)) {
      const [i, j, l] = [index[t], index[t + 1], index[t + 2]], id = coords.length / 3;
      for (let d = 0; d < 3; d++) { coords.push((coords[3 * i + d] + coords[3 * j + d] + coords[3 * l + d]) / 3); normals.push((normals[3 * i + d] + normals[3 * j + d] + normals[3 * l + d]) / 3); }
      index[t + 2] = id; extra.push(j, l, id, l, i, id);
    }
    index.splice(group.start + group.count, 0, ...extra);
    group.count += extra.length;
    for (const o of g.groups) if (o !== group && o.start >= group.start + group.count - extra.length) o.start += extra.length;
    g.setAttribute('position', new Float32BufferAttribute(coords, 3)); g.setAttribute('normal', new Float32BufferAttribute(normals, 3));
    for (const [key, f] of [['skinIndex', 0], ['skinWeight', 1]] as const) g.setAttribute(key, new Float32BufferAttribute(Array(coords.length / 3).fill(f), 1));
    g.setIndex(index);
  };
}
/** Takes out the triangle of piece `piece` lowest down (a long tail's far end; not one folded flat at its pole, whose loss opens nothing), and with `split` > 1 splits the edge a neighbour shares with
 * that hole into `split` parts (the same hole, more rim edges: Codex T-1852, T-1897); `two`: its neighbour goes as well (a wider hole). */
export function farHole(piece: number, split = 1, two = false): Edit {
  return g => {
    const group = g.groups[piece], pos = g.getAttribute('position'), index = Array.from(g.index!.array);
    const tri = (t: number) => [index[t], index[t + 1], index[t + 2]];
    const same = (i: number, j: number) => new Vector3().fromBufferAttribute(pos, i).distanceTo(new Vector3().fromBufferAttribute(pos, j)) < 1e-9;
    let low = -1, lowY = Infinity;
    for (let t = group.start; t < group.start + group.count; t += 3) {
      const [a, b, c] = tri(t);
      if (same(a, b) || same(b, c) || same(c, a)) continue;
      const y = pos.getY(a) + pos.getY(b) + pos.getY(c);
      if (y < lowY) { lowY = y; low = t; }
    }
    const gone = tri(low);
    let next = -1, shared: [number, number] | null = null;
    for (let t = group.start; t < group.start + group.count && next < 0; t += 3) {
      if (t === low) continue;
      const own = tri(t);
      for (let k = 0; k < 3; k++) { const p = own[k], q = own[(k + 1) % 3]; if (gone.some(i => same(i, p)) && gone.some(i => same(i, q))) { next = t; shared = [k, (k + 1) % 3]; break; } }
    }
    const coords = Array.from(pos.array as ArrayLike<number>), normals = Array.from(g.getAttribute('normal').array as ArrayLike<number>), replace: number[] = [];
    if (split > 1 && next >= 0 && shared) {
      const own = tri(next), [p, q, r] = [own[shared[0]], own[shared[1]], own[3 - shared[0] - shared[1]]], along = [p];
      for (let k = 1; k < split; k++) {
        along.push(coords.length / 3);
        for (let d = 0; d < 3; d++) { coords.push(coords[3 * p + d] + (coords[3 * q + d] - coords[3 * p + d]) * k / split); normals.push(normals[3 * p + d]); }
      }
      along.push(q);
      for (let k = 0; k < split; k++) replace.push(along[k], along[k + 1], r);
    }
    const drop = new Set([low, ...(two || replace.length ? [next] : [])]), kept: number[] = [];
    for (let t = group.start; t < group.start + group.count; t += 3) if (!drop.has(t)) kept.push(...tri(t));
    if (!two) kept.push(...replace);
    index.splice(group.start, group.count, ...kept);
    const grew = kept.length - group.count;
    for (const o of g.groups) if (o !== group && o.start > group.start) o.start += grew;
    group.count = kept.length;
    g.setAttribute('position', new Float32BufferAttribute(coords, 3)); g.setAttribute('normal', new Float32BufferAttribute(normals, 3));
    for (const [key, f] of [['skinIndex', 0], ['skinWeight', 1]] as const) g.setAttribute(key, new Float32BufferAttribute(Array(coords.length / 3).fill(f), 1));
    g.setIndex(index);
  };
}
/** The edits one after another. */
export const both = (...edits: Edit[]): Edit => (g, mesh) => { for (const e of edits) e(g, mesh); };
