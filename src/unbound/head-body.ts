/**
 * The head's pieces and its body: which pieces bound to the head bone are part of her head, and which hang off it apart from it (a hat or
 * a halo floating above, a tail or a lock below, a long tail behind, a charm floating in front of her face). 2026-12-20, round 3 (docs/claude/2026-12-20-face-skin-anchors.md
 * "第三轮"; DeepSeek c607 #4, Codex T-1784 / T-1787).
 *
 * measureHead (arm-reach-head.ts) reads the head's middle and height from the 2–98 % extents of every point the head bone carries. A tall
 * hat or a long tail bound to the head moves both: the head's middle rose 91 mm under a 240 mm hat and fell 108 mm over a 200 mm tail, so
 * read from there a wig became her face, the tail took her chin (271 mm off) and real eye bones sat "near the edge" of a frame the tail
 * had stretched (c607 #4, 115 mm off). Shares of that frame cannot tell a long tail from misplaced eyes; the pieces can: a piece whose box
 * meets no box of her head's own pieces is not her head.
 *
 *  - Pieces: connected by triangles within one material (headSkin's pieces), of any size: "large" would be read from the very height a
 *    tail stretches (a 60 mm tail end under a 564 mm frame was "small" and stayed in it, c607 #4).
 *  - Her head's body: the pieces whose boxes meet, one after another (a face, the wig over it, the hood around it, a lock lying along
 *    the cheek): of such groups, the largest of those whose boxes hold the head bone (head-local origin, which every rig places in or at the
 *    bottom of the head), else the largest (a face that is only a mask in front of the bone).
 *  - Detached: a piece whose box meets none of the body's. Its points are left out of the head's frame and it is never her skin.
 *  - Round 4 (head-apart.ts): two closed surfaces whose boxes meet but which do not pass into each other are apart too (a tail whose box
 *    overlaps the wig's by 0.1 mm, its surface 24 mm off; a hat resting on the wig at one point).
 *  The bundled models (Gene, Mumi, One) and the CC0 hooded model read bit for bit as before. Not solved: a head bone placed inside a
 *  detached piece makes that piece the body; an open hat or tail (not a closed surface) whose box meets her head's stays in her body.
 *
 * Pure: head-local points and triangle indices into them.
 */
import type { P3 } from './head-face-anchor';

/** Root per point of its piece: points joined by a triangle of one material (each vertex's material: the first triangle's that uses it). */
export function headPieces(n: number, triangles: ArrayLike<number>, materials?: ArrayLike<number> | null): (i: number) => number {
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const root = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const join = (a: number, b: number) => { const ra = root(a), rb = root(b); if (ra !== rb) parent[ra] = rb; };
  const valid = (t: number) => { const a = triangles[t], b = triangles[t + 1], c = triangles[t + 2]; return a >= 0 && b >= 0 && c >= 0 && a < n && b < n && c < n; };
  const count = Math.floor(triangles.length / 3), materialOf = (k: number) => (materials ? Number(materials[k]) : 0);
  // Each vertex's material: the first triangle's that uses it. A triangle joins only its corners of its own material.
  const vertexMaterial = new Float64Array(n).fill(NaN);
  for (let k = 0; k < count; k++) if (valid(3 * k)) for (let j = 0; j < 3; j++) { const v = triangles[3 * k + j]; if (Number.isNaN(vertexMaterial[v])) vertexMaterial[v] = materialOf(k); }
  for (let k = 0; k < count; k++) {
    if (!valid(3 * k)) continue;
    const m = materialOf(k), own = [triangles[3 * k], triangles[3 * k + 1], triangles[3 * k + 2]].filter(v => vertexMaterial[v] === m);
    for (let j = 1; j < own.length; j++) join(own[0], own[j]);
  }
  return root;
}

/** Each piece's box (by root). */
export function pieceBoxes(points: readonly P3[], root: (i: number) => number): Map<number, { min: P3; max: P3 }> {
  const box = new Map<number, { min: P3; max: P3 }>();
  for (let i = 0; i < points.length; i++) {
    const p = points[i], r = root(i), b = box.get(r);
    if (!b) box.set(r, { min: { ...p }, max: { ...p } });
    else { b.min = { x: Math.min(b.min.x, p.x), y: Math.min(b.min.y, p.y), z: Math.min(b.min.z, p.z) }; b.max = { x: Math.max(b.max.x, p.x), y: Math.max(b.max.y, p.y), z: Math.max(b.max.z, p.z) }; }
  }
  return box;
}

type Box = { min: P3; max: P3 };
const meet = (a: Box, b: Box) => a.min.x <= b.max.x && b.min.x <= a.max.x && a.min.y <= b.max.y && b.min.y <= a.max.y && a.min.z <= b.max.z && b.min.z <= a.max.z;
/** How far the head bone (head-local origin) lies from a box (0: inside it). */
const fromBone = (b: Box) => Math.hypot(Math.max(b.min.x, 0, -b.max.x), Math.max(b.min.y, 0, -b.max.y), Math.max(b.min.z, 0, -b.max.z));

/**
 * The roots of the pieces detached from her head's body (see above); empty when every piece belongs to one body. `apart(a, b)`: two pieces
 * whose boxes meet that still do not touch (round 4, head-apart.ts: two closed surfaces neither passing into the other).
 */
export function detachedPieces(box: ReadonlyMap<number, Box>, apart: (a: number, b: number) => boolean = () => false): Set<number> {
  const big = [...box];
  // Groups of pieces whose boxes meet, one after another.
  const group = new Map<number, number>();
  let groups = 0;
  for (const [r] of big) {
    if (group.has(r)) continue;
    const id = groups++, stack = [r];
    group.set(r, id);
    while (stack.length) {
      const at = stack.pop()!, q = box.get(at)!;
      for (const [s, b] of big) if (!group.has(s) && meet(q, b) && !apart(at, s)) { group.set(s, id); stack.push(s); }
    }
  }
  if (groups < 2) return new Set();
  // Her head's body: of the groups whose boxes hold the head bone, the one with the most pieces' extent; when none holds it (a face that is
  // only a mask in front of the bone, a ball behind its mouth nearer the bone: c603), of all of them.
  const holds = new Array<boolean>(groups).fill(false), size = new Array<number>(groups).fill(0);
  for (const [r, b] of big) {
    const g = group.get(r)!;
    if (fromBone(b) === 0) holds[g] = true;
    size[g] += Math.hypot(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z);
  }
  const any = holds.some(Boolean);
  let body = -1;
  for (let g = 0; g < groups; g++) if ((!any || holds[g]) && (body < 0 || size[g] > size[body])) body = g;
  return new Set(big.filter(([r]) => group.get(r) !== body).map(([r]) => r));
}

const holds = (b: Box, p: P3) => p.x >= b.min.x && p.x <= b.max.x && p.y >= b.min.y && p.y <= b.max.y && p.z >= b.min.z && p.z <= b.max.z;
const across = (b: Box) => Math.hypot(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z);

/**
 * Face anchors round 8 (docs/claude/2026-12-20-face-skin-anchors.md "第八轮"; DeepSeek c613 §4, Codex T-1897 before it): the pieces her
 * head's frame is read from when the frame of her whole body lies outside her head, or null when it does not.
 *
 * Her body keeps every piece that touches or passes into her head (a lock she wears there). A long one stretches the frame read from all of
 * them: a 430 mm piece passing into a 99 mm head beside her face pulled its middle 175 mm down, below her head. Read from there, every piece
 * looked like her skin (round 6), and without eye bones there was no other frame to read from: her chin fell to the bottom of her head, her
 * mouth 118 mm below her face, her eye line (the frame's middle when no eye bone or blink gives it) under her chin. Straight below, above or
 * behind her head the middle fell inside the long piece's own box, so "in no piece's box" (round 6) did not see it, with eye bones or without.
 *
 * Where the frame sits is no answer to which pieces are her head. The rig's is: her head hangs from the head bone (head-local origin, which
 * every rig places in or at the bottom of her head; `detachedPieces` asks it too). Her head's own pieces are the large ones whose boxes hold
 * it, and the frame is hers when its middle lies within them. When it does not, it is read again from those and every piece of her body whose
 * box's middle lies within them (her face inside her hair, a mask inside a hood); a piece reaching mostly out of them (the long lock) is left
 * out, however it joins them. No large piece holding the bone (a face that is only a mask in front of it): nothing says where her head is
 * but the pieces, so the frame is kept while its middle lies in any large piece's box (round 6), and otherwise read from the large piece
 * nearest the bone and what lies within it (a ball behind the mask's mouth can be nearer the bone than the mask: c603).
 *
 * A frame within her head reads exactly as before: every model whose frame is there reads bit for bit as it did. `body`: her body's roots
 * (not detached); `large`: the size (box diagonal) from which a piece counts, SKIN_MIN_HEAD of the frame's height.
 */
export function frameCore(box: ReadonlyMap<number, Box>, body: ReadonlySet<number>, middle: P3, large: number): Set<number> | null {
  const big = [...body].filter(r => across(box.get(r)!) >= large);
  if (!big.length) return null;
  let own = big.filter(r => fromBone(box.get(r)!) === 0);
  if (!own.length) {
    if (big.some(r => holds(box.get(r)!, middle))) return null;
    own = [big.reduce((a, b) => (fromBone(box.get(b)!) < fromBone(box.get(a)!) ? b : a))];
  }
  const reach: Box = { min: { x: Infinity, y: Infinity, z: Infinity }, max: { x: -Infinity, y: -Infinity, z: -Infinity } };
  for (const r of own) {
    const b = box.get(r)!;
    reach.min = { x: Math.min(reach.min.x, b.min.x), y: Math.min(reach.min.y, b.min.y), z: Math.min(reach.min.z, b.min.z) };
    reach.max = { x: Math.max(reach.max.x, b.max.x), y: Math.max(reach.max.y, b.max.y), z: Math.max(reach.max.z, b.max.z) };
  }
  if (holds(reach, middle)) return null;
  const mid = (b: Box): P3 => ({ x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2, z: (b.min.z + b.max.z) / 2 });
  return new Set([...body].filter(r => own.includes(r) || holds(reach, mid(box.get(r)!))));
}
