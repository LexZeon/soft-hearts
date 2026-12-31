/**
 * Where the front of what she wears is (docs/claude/2026-12-28-hands-over-skirt.md): a map of how far out her clothes stand before her, from under her
 * hips to her shoulders, read once a model from its own triangles as it was built, never from a name. Two hands clasped before her lie on it
 * (src/unbound/hands-on-cloth.ts); a wide skirt is only a front that stands far out.
 *
 * As built, not as it hangs now: a skirt that swings, or whose folds go by under her fingers, would shake her hands. What moves with her is told by which
 * part of her carries each spot (her waist and chest, her hips, each of her legs): whoever reads the map carries it along with those.
 * Left out: her arms and hands, her neck, head and hair, what is not drawn.
 */
import { Matrix4, Vector3, type Bone, type Material, type SkinnedMesh } from 'three';
import { softModelOf } from './deform/models';
import { readBoneName } from './part-picks';
import { partSourceFromLoaded, partSourceFromMmd } from './deform/parts/source';
import type { PartMesh, PartSource } from './deform/parts/types';
import type { LoadedModel } from './model-adapter/types';

export const CLOTH_FRONT = Object.freeze({
  /** One cell of the map, how far to each side, and how far below her hips it goes (all in her arm's length, shoulder to wrist). */
  cell: 0.025, side: 0.75, below: 0.9,
  /** Where nothing is drawn: this far behind her hip joints (arm lengths). */
  none: 0.1,
  /** How thick a hand is about its bones when it cannot be read (arm lengths), and the least and most that is believed. */
  finger: { usual: 0.018, least: 0.01, most: 0.05 }, palm: { usual: 0.028, least: 0.015, most: 0.08 },
});

/** What can carry a spot of the front, in the order of its shares. */
export const CLOTH_CARRIERS = ['waist', 'hips', 'legLeft', 'legRight'] as const;
export interface ClothFront {
  /** How far out the front is at that place, in the space of her figure's mesh as built. */
  at(x: number, y: number): number;
  /** Which parts of her carry the front at that place: shares adding up to 1, by CLOTH_CARRIERS. */
  carried(x: number, y: number, out: Float64Array): void;
  /** Half a finger's and half a palm's thickness (the same units). */
  readonly finger: number; readonly palm: number;
}

/** The bones one of her hands is drawn by: where its thickness is read. */
export interface DrawnHand { readonly wrist: Bone | null; /** Pairs of joints with a finger between them. */ readonly fingers: readonly (readonly [Bone, Bone])[]; /** Her first and last knuckle. */ readonly row: readonly [Bone, Bone] | null }

const drawn = (material: Material | undefined) => !!material && material.visible && !(material.transparent && material.opacity < 0.05);
const within = (x: number, { usual, least, most }: { usual: number; least: number; most: number }, unit: number) => (x > 0 ? Math.min(most, Math.max(least, x / unit)) : usual) * unit;

/** The heaviest bone of a vertex (−1: none carries it). */
function mainBone(mesh: PartMesh, v: number): number {
  let main = 0; for (let k = 1; k < 4; k++) if (mesh.weight[v * 4 + k] > mesh.weight[v * 4 + main]) main = k;
  return mesh.weight[v * 4 + main] > 0 ? mesh.bone[v * 4 + main] : -1;
}

/** `toFigure`: from the source's space to the space of her figure's mesh. null: a model whose arms or hips cannot be told, or with nothing drawn on them. */
export function clothFront(source: PartSource, toFigure: Matrix4, hands: readonly DrawnHand[] = []): ClothFront | null {
  const { bones } = source, place = (i: number) => new Vector3(...bones[i].rest).applyMatrix4(toFigure);
  const hips = source.bone('lowerBody'), upper = source.bone('upperBody'), arms = [source.bone('armLeft'), source.bone('armRight')], elbow = source.bone('elbowLeft'), wrist = source.bone('wristLeft');
  if (hips < 0 || upper < 0 || arms.some(i => i < 0) || elbow < 0 || wrist < 0) return null;
  const under = (tops: readonly number[]) => bones.map((_, i) => { for (let k = i, n = 0; k >= 0 && n < 256; k = bones[k].parent, n++) if (tops.includes(k)) return true; return false; });
  const legs = [source.bone('legLeft'), source.bone('legRight')].filter(i => i >= 0), hip = legs.length === 2 ? place(legs[0]).add(place(legs[1])).multiplyScalar(0.5) : place(hips);
  const L = place(arms[0]).distanceTo(place(elbow)) + place(elbow).distanceTo(place(wrist)), top = (place(arms[0]).y + place(arms[1]).y) / 2;
  if (!(L > 0) || !(top > hip.y)) return null;
  const out = under([...arms, source.bone('neck'), source.bone('head')].filter(i => i >= 0)), carrier = [upper, source.bone('legLeft'), source.bone('legRight')].map(i => under(i < 0 ? [] : [i])), byBone = bones.map((_, i) => carrier[0][i] ? 0 : carrier[1][i] ? 2 : carrier[2][i] ? 3 : 1);
  const cell = CLOTH_FRONT.cell * L, x0 = hip.x - CLOTH_FRONT.side * L, y0 = hip.y - CLOTH_FRONT.below * L, w = Math.ceil(2 * CLOTH_FRONT.side / CLOTH_FRONT.cell) + 1, h = Math.ceil((top - y0) / cell) + 1;
  if (!(w * h < 40_000)) return null;
  const front = new Float32Array(w * h).fill(-Infinity), shares = CLOTH_CARRIERS.map(() => new Float32Array(w * h)), v = new Vector3(); let found = 0;
  for (const mesh of source.meshes) {
    const { geometry, material } = mesh.mesh, index = geometry.index, count = index ? index.count : mesh.rest.length / 3, list = (Array.isArray(material) ? material : [material]) as Material[];
    const n = mesh.rest.length / 3, x = new Float32Array(n), y = new Float32Array(n), z = new Float32Array(n), by = new Float32Array(4 * n), apart = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const main = mainBone(mesh, i); if (main < 0 || out[main]) { apart[i] = 1; continue; }
      v.set(mesh.rest[i * 3], mesh.rest[i * 3 + 1], mesh.rest[i * 3 + 2]).applyMatrix4(toFigure); x[i] = (v.x - x0) / cell; y[i] = (v.y - y0) / cell; z[i] = v.z;
      for (let k = 0; k < 4; k++) by[i * 4 + byBone[mesh.bone[i * 4 + k]]] += mesh.weight[i * 4 + k];
    }
    for (const group of geometry.groups.length ? geometry.groups : [{ start: 0, count, materialIndex: 0 }]) {
      if (!drawn(list[group.materialIndex ?? 0])) continue;
      for (let t = group.start; t + 2 < Math.min(group.start + group.count, count); t += 3) {
        const a = index ? index.getX(t) : t, b = index ? index.getX(t + 1) : t + 1, c = index ? index.getX(t + 2) : t + 2; if (apart[a] || apart[b] || apart[c]) continue;
        const i0 = Math.max(0, Math.ceil(Math.min(x[a], x[b], x[c]))), i1 = Math.min(w - 1, Math.floor(Math.max(x[a], x[b], x[c]))), j0 = Math.max(0, Math.ceil(Math.min(y[a], y[b], y[c]))), j1 = Math.min(h - 1, Math.floor(Math.max(y[a], y[b], y[c])));
        const d = (x[b] - x[a]) * (y[c] - y[a]) - (x[c] - x[a]) * (y[b] - y[a]); if (Math.abs(d) < 1e-9) continue;
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const p = ((i - x[a]) * (y[c] - y[a]) - (x[c] - x[a]) * (j - y[a])) / d, q = ((x[b] - x[a]) * (j - y[a]) - (i - x[a]) * (y[b] - y[a])) / d; if (p < 0 || q < 0 || p + q > 1) continue;
          const at = j * w + i, depth = z[a] + p * (z[b] - z[a]) + q * (z[c] - z[a]); if (depth > front[at]) { if (front[at] === -Infinity) found++; front[at] = depth; for (let k = 0; k < 4; k++) shares[k][at] = (1 - p - q) * by[a * 4 + k] + p * by[b * 4 + k] + q * by[c * 4 + k]; }
        }
      }
    }
  }
  if (found < 24) return null;
  const none = hip.z - CLOTH_FRONT.none * L; for (let i = 0; i < front.length; i++) if (front[i] === -Infinity) { front[i] = none; shares[Math.floor(i / w) * cell + y0 < hip.y ? 1 : 0][i] = 1; }
  // A hand lies on the ridges of the folds, not in them: the furthest out of each spot's neighbours, then made even.
  const ridges = around(front, w, h, true), depth = around(around(ridges, w, h, false), w, h, false), carriers = shares.map(g => around(around(g, w, h, false), w, h, false));
  // Read between cells by a curve through three of them each way (a quadratic spline), not straight from one to the next: a hand going over it feels no edge.
  const read = (px: number, py: number) => {
    const gx = Math.min(w - 1.501, Math.max(0.5, (px - x0) / cell)), gy = Math.min(h - 1.501, Math.max(0.5, (py - y0) / cell)), i = Math.round(gx), j = Math.round(gy), u = gx - i, t = gy - j, k = j * w + i;
    const left = (0.5 - u) ** 2 / 2, middle = 0.75 - u * u, right = (0.5 + u) ** 2 / 2, row = (g: Float32Array, c: number) => g[c - 1] * left + g[c] * middle + g[c + 1] * right;
    return (g: Float32Array) => row(g, k - w) * (0.5 - t) ** 2 / 2 + row(g, k) * (0.75 - t * t) + row(g, k + w) * (0.5 + t) ** 2 / 2;
  };
  const at: ClothFront['at'] = (px, py) => read(px, py)(depth), carried: ClothFront['carried'] = (px, py, into) => { const g = read(px, py); for (let k = 0; k < 4; k++) into[k] = g(carriers[k]); };
  const { finger, palm } = thickness(source, toFigure, hands);
  return { at, carried, finger: within(finger, CLOTH_FRONT.finger, L), palm: within(Math.max(palm, finger), CLOTH_FRONT.palm, L) };
}

/** Each cell with its eight neighbours: the most of them, or their mean. */
function around(grid: Float32Array, w: number, h: number, most: boolean): Float32Array {
  const out = new Float32Array(grid.length);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    let sum = 0, n = 0, max = -Infinity;
    for (let b = Math.max(0, j - 1); b <= Math.min(h - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(w - 1, i + 1); a++) { const g = grid[b * w + a]; sum += g; n++; if (g > max) max = g; }
    out[j * w + i] = most ? max : sum / n;
  }
  return out;
}

/** Half of how thick her fingers are about their bones, and her palm between its back and its inside (0: cannot be read). */
function thickness(source: PartSource, toFigure: Matrix4, hands: readonly DrawnHand[]): { finger: number; palm: number } {
  const at = new Map(source.bones.map((b, i) => [b.name, i])), index = (bone: Bone | null) => bone ? at.get(readBoneName(bone)) ?? -1 : -1, place = (i: number) => new Vector3(...source.bones[i].rest).applyMatrix4(toFigure);
  const finger: number[] = [], palm: number[] = [], v = new Vector3(), spans = new Map<number, { a: Vector3; d: Vector3; long: number }>(), palms = new Map<number, { a: Vector3; d: Vector3; long: number; n: Vector3 }>();
  for (const hand of hands) {
    for (const [from, to] of hand.fingers) { const i = index(from), k = index(to); if (i < 0 || k < 0) continue; const a = place(i), d = place(k).sub(a), long = d.length(); if (long > 0) spans.set(i, { a, d: d.divideScalar(long), long }); }
    const w = index(hand.wrist), first = hand.row ? index(hand.row[0]) : -1, last = hand.row ? index(hand.row[1]) : -1; if (w < 0 || first < 0 || last < 0) continue;
    const a = place(w), d = place(first).add(place(last)).multiplyScalar(0.5).sub(a), long = d.length(), n = place(last).sub(place(first)).cross(d); if (long > 0 && n.lengthSq() > 0) palms.set(w, { a, d: d.divideScalar(long), long, n: n.normalize() });
  }
  for (const mesh of source.meshes) for (let i = 0; i < mesh.rest.length / 3; i++) {
    const main = mainBone(mesh, i), span = spans.get(main), flat = palms.get(main); if (!span && !flat) continue;
    v.set(mesh.rest[i * 3], mesh.rest[i * 3 + 1], mesh.rest[i * 3 + 2]).applyMatrix4(toFigure);
    if (span) { v.sub(span.a); const s = v.dot(span.d); if (s > 0 && s < span.long) finger.push(Math.sqrt(Math.max(0, v.lengthSq() - s * s))); }
    else if (flat) { v.sub(flat.a); const s = v.dot(flat.d) / flat.long; if (s > 0.35 && s < 1) palm.push(Math.abs(v.dot(flat.n))); } // past the heel of her hand: a cuff is not her palm
  }
  const most = (xs: number[]) => xs.length < 8 ? 0 : xs.sort((a, b) => a - b)[Math.floor(0.8 * xs.length)];
  return { finger: most(finger), palm: most(palm) };
}

const known = new WeakMap<SkinnedMesh, ClothFront | null>();
/** The front of the model this mesh is, or stands for (a VRM's standard skeleton). Read once a model, as she loads. null: it cannot be told. `hands`: her hands' bones as they are drawn (`model`: a VRM's own; null: her figure's). */
export function clothFrontOf(mesh: SkinnedMesh, hands: (model: LoadedModel | null) => readonly DrawnHand[]): ClothFront | null {
  let front = known.get(mesh);
  if (front === undefined) {
    front = null;
    try {
      const loaded = softModelOf(mesh), source = loaded ? partSourceFromLoaded(loaded) : partSourceFromMmd(mesh); mesh.updateMatrixWorld(true);
      front = clothFront(source, new Matrix4().copy(mesh.matrixWorld).invert().multiply(source.root.matrixWorld), hands(loaded));
    } catch { /* an unreadable mesh: her hands stay as the motion has them */ }
    known.set(mesh, front);
  }
  return front;
}
